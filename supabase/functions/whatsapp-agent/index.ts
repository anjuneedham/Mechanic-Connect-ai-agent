/**
 * index.ts — webhook verify + receive + dispatch.
 *
 * One Edge Function, one module per concern (spec §2/§3). No framework, no queue, no BSP.
 *
 * Turn order, which is not negotiable:
 *
 *   verify signature -> dedupe -> resolve thread -> [silence check] -> record inbound
 *     -> transcribe if audio -> classify -> [roadside safety opener, verbatim, first]
 *     -> generate -> guardrails -> (regenerate once) -> [escalate: insert, notify, confirm]
 *     -> send -> log cost
 *
 * The safety opener goes out before any generation, and the handoff confirmation goes out
 * only after the escalation row exists and the notification succeeded.
 */
import Anthropic from "npm:@anthropic-ai/sdk@^0.70.0";
import {
  approvedMessage,
  clientEnv,
  env,
  envBool,
  fillMessage,
  knownSlugs,
  loadConfig,
  type LoadedConfig,
  resolveClientSlug,
} from "./config.ts";
import { Db, eq } from "./db.ts";
import { parseWebhook, verifyAnySignature, WhatsApp } from "./whatsapp.ts";
import {
  agentShouldStaySilent,
  billableCategory,
  Conversations,
  type Thread,
} from "./conversation.ts";
import { classify, classifyRoadsideProblem } from "./classify.ts";
import { applyGuardrails, type GuardrailContext, type Violation } from "./guardrails.ts";
import { Escalator, type Trigger } from "./escalate.ts";
import { Agent, type ToolCall, type TurnState } from "./agent.ts";
import { FollowUps, isOptOut } from "./templates.ts";
import {
  failureMessageKey,
  maxSeconds,
  transcribeVoiceNote,
  type Transcription,
  usable,
} from "./voice.ts";
import { isOggOpus, shouldSpeak, type TtsProvider, ttsProvider } from "./tts.ts";
import { nextOpenDescription, openState, promoActive } from "./hours.ts";
import {
  cacheHitRate,
  modelCostUsd,
  round8,
  sttCostUsd,
  ttsCostUsd,
  whatsappCostUsd,
} from "./cost.ts";
import type { ClientConfig, InboundMessage, LeadType, Usage } from "./types.ts";

const log = (event: string, data: Record<string, unknown> = {}) =>
  console.log(JSON.stringify({ event, ts: new Date().toISOString(), ...data }));

// ------------------------------------------------------------------ entry

export async function handleRequest(req: Request): Promise<Response> {
  const url = new URL(req.url);

  // Meta webhook verification handshake.
  if (req.method === "GET") {
    const mode = url.searchParams.get("hub.mode");
    const token = url.searchParams.get("hub.verify_token");
    const challenge = url.searchParams.get("hub.challenge");
    if (mode === "subscribe" && token && token === env("WHATSAPP_VERIFY_TOKEN")) {
      return new Response(challenge ?? "", { status: 200 });
    }
    return new Response("forbidden", { status: 403 });
  }

  // Internal cron endpoint for the follow-up sweep. Not part of the Meta webhook surface.
  if (req.method === "POST" && url.pathname.endsWith("/follow-ups")) {
    if (req.headers.get("x-cron-secret") !== env("CRON_SECRET")) {
      return new Response("forbidden", { status: 403 });
    }
    // KB §18 templates exist, but nothing auto-sends until this is switched on deliberately.
    if (!envBool("FOLLOW_UPS_ENABLED", false)) {
      log("followups.disabled", {});
      return Response.json({
        enabled: false,
        candidates: 0,
        sent: 0,
        results: [],
        note: "FOLLOW_UPS_ENABLED is false — templates are defined but nothing is sent.",
      });
    }
    return await runFollowUps();
  }

  if (req.method !== "POST") return new Response("method not allowed", { status: 405 });

  // Hard gate §14.10: the signature is verified over the RAW body, and nothing is parsed or
  // processed before it passes.
  const raw = await req.text();
  // Multi-tenant: each client's WhatsApp app lives in their own Business Manager with its own
  // secret, and the client cannot be known until the body is parsed — which must not happen
  // before verification. So try every configured secret; a payload matching none is rejected.
  const ok = await verifyAnySignature(raw, req.headers.get("x-hub-signature-256"), [
    env("WHATSAPP_APP_SECRET"),
    ...knownSlugs().map((slug) => clientEnv(slug, "WHATSAPP_APP_SECRET")),
  ]);
  if (!ok) {
    log("webhook.signature_rejected", { bytes: raw.length });
    return new Response("invalid signature", { status: 401 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return new Response("bad json", { status: 400 });
  }

  // Meta expects a fast 200 and retries anything slower. Process after acknowledging.
  const work = handlePayload(payload).catch((e) => {
    log("turn.unhandled_error", { error: e instanceof Error ? e.message : String(e) });
  });
  if (envBool("PROCESS_SYNCHRONOUSLY", false)) await work;

  return new Response("ok", { status: 200 });
}

// Supabase runs this file as the entrypoint. Tests import it, and must not bind a port.
if (import.meta.main) Deno.serve(handleRequest);

// ------------------------------------------------------------------ dispatch

/** Injection seam. Production passes nothing; tests pass fakes. */
export interface Deps {
  db: Db;
  cfg: LoadedConfig;
  wa: WhatsApp;
  agent: Agent;
  adminWaId: string | null;
  /** null disables outbound voice regardless of client config. */
  tts: TtsProvider | null;
}

export async function handlePayload(payload: unknown, deps?: Partial<Deps>): Promise<void> {
  const parsed = parseWebhook(payload);
  if (!parsed.messages.length) return;

  const db = deps?.db ?? new Db();

  // Which client does this webhook belong to? With several clients configured and no match,
  // we stop: answering one client's customer out of another client's knowledge base would be
  // worse than not answering.
  const slug = deps?.cfg?.slug ?? resolveClientSlug(parsed.phoneNumberId);
  if (!slug) {
    log("webhook.unroutable", {
      phone_number_id: parsed.phoneNumberId,
      known_clients: knownSlugs(),
    });
    return;
  }

  const cfg = deps?.cfg ?? await loadConfig(slug, (s) => db.configRows(s));
  const wa = deps?.wa ?? new WhatsApp({ clientSlug: slug });
  const agent = deps?.agent ?? new Agent(undefined, undefined, slug);
  const tts = deps?.tts !== undefined ? deps.tts : ttsProvider(slug);
  // KB §14 destination, per client, with the legacy shared env var as a fallback.
  const adminWaId = deps?.adminWaId !== undefined
    ? deps.adminWaId
    : cfg.client.handoff?.whatsapp || clientEnv(slug, "ADMIN_WHATSAPP_NUMBER") || null;
  const convs = new Conversations(db, slug);
  const esc = new Escalator(db, wa, cfg, adminWaId);

  for (const msg of parsed.messages) {
    // Meta retries deliveries. Without dedupe a retry replays the whole turn — including a
    // second admin notification and a second billed reply.
    const fresh = await db.insertIfAbsent("mc_webhook_events", { wa_message_id: msg.waMessageId });
    if (!fresh) {
      log("webhook.duplicate", { wa_message_id: msg.waMessageId });
      continue;
    }

    try {
      if (msg.isEcho) await handleEcho(db, convs, esc, msg);
      else await handleInbound(db, cfg, wa, convs, esc, agent, tts, msg);
    } catch (e) {
      log("turn.error", {
        wa_message_id: msg.waMessageId,
        error: e instanceof Error ? e.message : String(e),
      });
    }
  }
}

/**
 * Coexistence (spec §0.1/§9.3): an outbound message Admin sent from the Business App on this
 * number. It is the resolution signal for an open escalation — Admin's own reply resolves it
 * automatically, so there is no status button and no inbox tool to build.
 */
async function handleEcho(
  db: Db,
  convs: Conversations,
  esc: Escalator,
  msg: InboundMessage,
): Promise<void> {
  const thread = await convs.find(msg.waId);
  if (!thread) return;

  await db.insert("mc_messages", {
    conversation_id: thread.conversation.id,
    direction: "echo",
    wa_message_id: msg.waMessageId,
    msg_type: msg.type,
    body: msg.text,
    billable_category: "free",
    cost_usd: 0,
  });

  const resolved = await esc.resolveFromHumanReply(thread.conversation.id);
  log("escalation.resolved_by_admin_reply", {
    conversation_id: thread.conversation.id,
    escalations_closed: resolved,
  });
}

async function handleInbound(
  db: Db,
  cfg: LoadedConfig,
  wa: WhatsApp,
  convs: Conversations,
  esc: Escalator,
  agent: Agent,
  tts: TtsProvider | null,
  msg: InboundMessage,
): Promise<void> {
  const thread = await convs.open(msg);
  const { contact, conversation } = thread;

  await wa.markRead(msg.waMessageId);

  // ---- voice notes. Transcribe, store, then treat the transcript as ordinary text so it
  // goes through exactly the same pipeline a typed message does.
  let text = msg.text;
  let transcript: string | null = null;
  let voice: Transcription | null = null;
  const inboundWasVoice = msg.type === "audio" && !!msg.mediaId;

  if (inboundWasVoice) {
    voice = await transcribeVoiceNote(wa, msg.mediaId!, {
      slug: cfg.slug,
      client: cfg.client,
    });
    if (usable(voice)) {
      transcript = voice.text;
      text = voice.text;
      log("voice.transcribed", {
        provider: voice.provider,
        seconds: voice.durationSeconds,
        confidence: voice.confidence,
        chars: voice.text?.length ?? 0,
      });
    } else {
      log("voice.unusable", {
        provider: voice.provider,
        failure: voice.failure,
        confidence: voice.confidence,
        seconds: voice.durationSeconds,
        error: voice.error,
      });
    }
  }

  if (msg.location) {
    const loc = `shared location: ${msg.location.latitude},${msg.location.longitude}` +
      (msg.location.name ? ` (${msg.location.name})` : "") +
      (msg.location.address ? ` — ${msg.location.address}` : "");
    text = text ? `${text}\n${loc}` : loc;
  }

  // Transcription is billed by audio length, so it is a real cost on an INBOUND message —
  // the only thing in this system that is.
  const sttCost = voice?.failure === "too_long" ? 0 : sttCostUsd(voice?.durationSeconds ?? null);
  await db.insert("mc_messages", {
    conversation_id: conversation.id,
    direction: "inbound",
    wa_message_id: msg.waMessageId,
    msg_type: msg.type,
    body: msg.text,
    media_id: msg.mediaId,
    transcript,
    transcript_confidence: voice?.confidence ?? null,
    audio_seconds: voice?.durationSeconds ?? null,
    audio_bytes: voice?.bytes ?? null,
    stt_provider: voice?.provider ?? null,
    stt_cost_usd: round8(sttCost),
    billable_category: "free",
    cost_usd: round8(sttCost),
  });

  // ---- opt-out, before anything else can send.
  if (isOptOut(text)) {
    const followUps = new FollowUps(db, wa, cfg);
    const reply = await followUps.optOut(contact.id);
    if (reply) await sendAndLog(db, wa, thread, reply, "opt_out", { client: cfg.client });
    await convs.patch(conversation.id, { status: "closed", closed_at: new Date().toISOString() });
    return;
  }

  // ---- the silence rule. A bot talking over a human handling a stranded customer is the
  // worst failure mode this system has (spec §9.3).
  if (agentShouldStaySilent(conversation)) {
    log("turn.silent_human_holds_thread", {
      conversation_id: conversation.id,
      escalated_at: conversation.escalated_at,
    });
    return;
  }

  // ---- an unusable voice note stops here, before classification. Asking the customer to
  // type is the honest move: a mis-heard roadside location is dangerous, and there is no text
  // to classify. Never guess at the audio.
  if (voice && !usable(voice)) {
    const key = failureMessageKey(voice);
    const raw = approvedMessage(cfg, key);
    if (raw) {
      await sendAndLog(
        db,
        wa,
        thread,
        fillMessage(raw, { max_seconds: String(maxSeconds(cfg.slug)) }),
        key,
        { client: cfg.client, tts },
      );
    }
    return;
  }

  // ---- classification runs before the model so the safety opener never waits on generation.
  const cls = classify(text, !!msg.location);
  const leadType: LeadType = (conversation.lead_type as LeadType) ?? cls.leadType;
  await convs.setLead(
    conversation.id,
    conversation.lead_type ? null : cls.leadType,
    conversation.lead_status === "New" ? "Qualified" : undefined,
    cls.campaignTag,
  );

  // ---- hard gate §14.3: roadside cold start emits the KB §5 opener VERBATIM, deterministically,
  // as the first outbound message. The model is not consulted.
  const openerSentAlready = await roadsideOpenerSent(db, cfg, conversation.id);
  if (cls.roadside && !openerSentAlready) {
    const opener = approvedMessage(cfg, "roadside_safety_opener");
    if (opener) {
      await sendAndLog(db, wa, thread, opener, "roadside_safety_opener", {
        client: cfg.client,
        tts,
      });
      log("roadside.opener_sent", { conversation_id: conversation.id });
    }
    if (cls.emergency) {
      await escalateAndConfirm(db, wa, cfg, esc, thread, {
        trigger: "accident_reported",
        tts,
        reason: "Accident, injury, fire, smoke or medical emergency signalled on first contact.",
        summary: `First message: ${text ?? "(no text)"}`,
        leadType: "ROAD_SIDE_LEAD",
        facts: locationFacts(msg),
      });
      return;
    }
    // The opener is a complete turn. Collect the rest on the customer's next message so the
    // safety question is answered before anything else is asked.
    return;
  }

  if (!text || !text.trim()) {
    log("turn.no_text", { wa_message_id: msg.waMessageId, type: msg.type });
    return;
  }

  // ---- immediate escalations that do not need the model at all.
  if (cls.humanRequested || cls.complaint) {
    await escalateAndConfirm(db, wa, cfg, esc, thread, {
      trigger: cls.complaint ? "complaint" : "human_requested",
      tts,
      reason: cls.complaint
        ? "Customer is complaining or dissatisfied."
        : "Customer explicitly asked for a human.",
      summary: await summarise(db, conversation.id, text),
      leadType,
    });
    return;
  }

  // ---- generate, filter, send.
  await runAgentTurn(db, cfg, wa, convs, esc, agent, tts, thread, text, leadType, cls.roadside, {
    inboundWasVoice,
  });
}

// ------------------------------------------------------------------ the agent turn

async function runAgentTurn(
  db: Db,
  cfg: LoadedConfig,
  wa: WhatsApp,
  convs: Conversations,
  esc: Escalator,
  agent: Agent,
  tts: TtsProvider | null,
  thread: Thread,
  text: string,
  leadType: LeadType,
  roadside: boolean,
  flags: { inboundWasVoice?: boolean } = {},
): Promise<void> {
  const { conversation, contact } = thread;

  const history = await convs.history(conversation.id);
  const messages: Anthropic.MessageParam[] = history.length
    ? history.map((h) => ({ role: h.role, content: h.content }))
    : [{ role: "user", content: text }];

  const lead = await db.selectOne<{ fields: Record<string, unknown> }>(
    "mc_leads",
    `select=fields&${eq("conversation_id", conversation.id)}`,
  );
  const vehicle = await db.selectOne<{ year: string; make: string; model: string }>(
    "mc_vehicles",
    `select=year,make,model&${eq("contact_id", contact.id)}&order=created_at.desc`,
  );

  // Will this reply be spoken? The model needs to know BEFORE it writes: a spoken reply has
  // no bullets, no emoji, no links and at most three options.
  const voiceMode = !!(tts && cfg.client.voice?.reply_with_voice && cfg.client.voice?.voice_id);

  const state: TurnState = {
    leadType,
    leadStatus: conversation.lead_status,
    captured: lead?.fields ?? {},
    vehicle: vehicle ? `${vehicle.year ?? ""} ${vehicle.make} ${vehicle.model}`.trim() : null,
    customerName: contact.name,
    parish: contact.parish,
    roadsideOpenerSent: roadside,
    windowOpen: true,
    voiceMode,
    inboundWasVoice: flags.inboundWasVoice,
  };

  const usageTotal: Usage = {
    input_tokens: 0,
    output_tokens: 0,
    cache_read_input_tokens: 0,
    cache_creation_input_tokens: 0,
  };
  const addUsage = (u: Usage) => {
    usageTotal.input_tokens += u.input_tokens;
    usageTotal.output_tokens += u.output_tokens;
    usageTotal.cache_read_input_tokens += u.cache_read_input_tokens;
    usageTotal.cache_creation_input_tokens += u.cache_creation_input_tokens;
  };

  // ---- tool loop. Capped: the tools are all local record-keeping, so more than a few hops
  // means the model is stuck, and each hop re-bills the (cached) prefix.
  let draft = "";
  let escalationRequest: ToolCall | null = null;
  let model = "";
  let latency = 0;

  for (let hop = 0; hop < 3; hop++) {
    const res = await agent.generate({ cfg, state, messages });
    addUsage(res.usage);
    model = res.model;
    latency += res.latencyMs;
    draft = res.text;

    if (!res.toolCalls.length) break;

    const results: Anthropic.ToolResultBlockParam[] = [];
    for (const call of res.toolCalls) {
      if (call.name === "request_human") {
        escalationRequest = call;
        results.push({
          type: "tool_result",
          tool_use_id: call.id,
          content: "Escalation queued. Do not tell the customer anything about a handoff — " +
            "the system sends the approved wording itself.",
        });
        continue;
      }
      results.push({
        type: "tool_result",
        tool_use_id: call.id,
        content: await applyTool(db, convs, thread, call, state),
      });
    }
    messages.push({ role: "assistant", content: res.raw });
    messages.push({ role: "user", content: results });
  }

  // ---- guardrails. Spec §6: filter after generation, before send. Regenerate once, then
  // fall back safely and raise a P3.
  let violations: Violation[] = [];
  if (draft) {
    const gctx = guardContext(cfg, leadType, false);
    const result = applyGuardrails(draft, gctx);
    violations = result.violations;

    if (!result.ok) {
      await logGuardrail(db, conversation.id, draft, result.violations, "regenerated", 1);
      log("guardrail.blocked", {
        conversation_id: conversation.id,
        attempt: 1,
        rules: result.violations.map((v) => v.rule),
      });

      const retry = await agent.generate({
        cfg,
        state,
        messages,
        correction: result.correction,
      });
      addUsage(retry.usage);
      latency += retry.latencyMs;
      const second = applyGuardrails(retry.text, gctx);

      if (second.ok && retry.text) {
        draft = retry.text;
        violations = [];
      } else {
        // Second failure: safe fallback plus a P3 escalation. Never send an unfiltered draft.
        await logGuardrail(db, conversation.id, retry.text, second.violations, "fallback_sent", 2);
        log("guardrail.double_block", {
          conversation_id: conversation.id,
          rules: second.violations.map((v) => v.rule),
        });
        draft = approvedMessage(cfg, "safe_fallback") ?? "";
        escalationRequest = {
          id: "guardrail",
          name: "request_human",
          input: {
            trigger: "guardrail_double_block",
            reason: "The agent could not produce a compliant reply after one correction.",
            summary: await summarise(db, conversation.id, text),
          },
        };
      }
    }
  }

  // ---- escalation first, so the handoff confirmation can be truthful.
  let handoffMessage: string | null = null;
  if (escalationRequest) {
    const input = escalationRequest.input as {
      trigger?: string;
      reason?: string;
      summary?: string;
    };
    const raised = await escalateAndConfirm(db, wa, cfg, esc, thread, {
      trigger: (input.trigger as Trigger) ?? "agent_unsure",
      tts,
      reason: input.reason ?? "Agent requested a human.",
      summary: input.summary ?? await summarise(db, conversation.id, text),
      leadType,
      send: false,
    });
    handoffMessage = raised;
  }

  // ---- one message where possible (spec §7). Consolidate the draft and the handoff line.
  const parts = [draft, handoffMessage].filter((p): p is string => !!p && p.trim().length > 0);
  const outbound = dedupe(parts).join("\n\n");

  if (!outbound) {
    log("turn.nothing_to_send", { conversation_id: conversation.id });
  } else {
    // Final filter on the consolidated string, with the handoff now legitimately confirmed.
    const finalCheck = applyGuardrails(
      outbound,
      guardContext(cfg, leadType, handoffMessage !== null),
    );
    const toSend = finalCheck.ok ? outbound : approvedMessage(cfg, "safe_fallback") ?? "";
    if (!finalCheck.ok) {
      await logGuardrail(db, conversation.id, outbound, finalCheck.violations, "fallback_sent", 3);
    }
    if (toSend) {
      await sendAndLog(db, wa, thread, toSend, "agent", {
        usage: usageTotal,
        model,
        latencyMs: latency,
        client: cfg.client,
        tts,
      });
    }
  }

  log("turn.complete", {
    conversation_id: conversation.id,
    lead_type: leadType,
    cache_hit_rate: Number(cacheHitRate(usageTotal).toFixed(3)),
    tokens_in: usageTotal.input_tokens,
    cached_tokens: usageTotal.cache_read_input_tokens,
    tokens_out: usageTotal.output_tokens,
    model_cost_usd: round8(modelCostUsd(usageTotal)),
    guardrail_violations: violations.length,
    escalated: escalationRequest !== null,
    voice_mode: voiceMode,
    inbound_was_voice: !!flags.inboundWasVoice,
  });
}

// ------------------------------------------------------------------ helpers

function guardContext(
  cfg: LoadedConfig,
  leadType: LeadType | null,
  handoffConfirmed: boolean,
): GuardrailContext {
  return {
    facts: cfg.approvedFacts,
    leadType,
    handoffConfirmed,
    // Once the client's promo end date passes, G1 stops allowing the J$1,500 figure.
    promoActive: promoActive(cfg.client),
    // v1 has no integrations, so nothing is ever confirmed. See pending.json ->
    // integration_reality; flipping any of these on requires a real record to check.
    confirmed: {},
    approvedTexts: collectApprovedTexts(cfg),
  };
}

let approvedTextCache: { from: LoadedConfig["approvedMessages"]; texts: string[] } | null = null;

function collectApprovedTexts(cfg: LoadedConfig): string[] {
  if (approvedTextCache && approvedTextCache.from === cfg.approvedMessages) {
    return approvedTextCache.texts;
  }
  const texts: string[] = [];
  for (const v of Object.values(cfg.approvedMessages as Record<string, unknown>)) {
    const t = (v as { text?: unknown })?.text;
    if (typeof t === "string" && t.length > 0) texts.push(t);
  }
  approvedTextCache = { from: cfg.approvedMessages, texts };
  return texts;
}

async function applyTool(
  db: Db,
  convs: Conversations,
  thread: Thread,
  call: ToolCall,
  state: TurnState,
): Promise<string> {
  const { conversation, contact } = thread;
  try {
    switch (call.name) {
      case "capture_lead": {
        const leadType = String(call.input.lead_type ?? state.leadType ?? "GENERAL_ENQUIRY");
        const fields = (call.input.fields ?? {}) as Record<string, unknown>;
        if (call.input.roadside_category) {
          fields.roadside_category = call.input.roadside_category;
        } else if (leadType === "ROAD_SIDE_LEAD" && !state.captured.roadside_category) {
          // KB §5 requires a problem classification. Derive it from what was captured rather
          // than leaving it Unknown because the model forgot to pass it.
          const derived = classifyRoadsideProblem(
            [fields.problem, fields.description, state.captured.problem]
              .filter(Boolean).join(" ") || null,
          );
          if (derived !== "Unknown") fields.roadside_category = derived;
        }
        const merged = { ...state.captured, ...fields };
        state.captured = merged;

        const existing = await db.selectOne<{ id: string }>(
          "mc_leads",
          `select=id&${eq("conversation_id", conversation.id)}&${eq("lead_type", leadType)}`,
        );
        const completeness = scoreCompleteness(leadType as LeadType, merged);
        if (existing) {
          await db.update("mc_leads", eq("id", existing.id), {
            fields: merged,
            completeness,
          });
        } else {
          await db.insert("mc_leads", {
            conversation_id: conversation.id,
            lead_type: leadType,
            fields: merged,
            completeness,
          });
        }
        if (fields.name && !contact.name) {
          await db.update("mc_contacts", eq("id", contact.id), { name: fields.name });
        }
        if (fields.parish) {
          await db.update("mc_contacts", eq("id", contact.id), { parish: fields.parish });
        }
        return `Captured. Completeness ${(completeness * 100).toFixed(0)}%.`;
      }
      case "save_vehicle": {
        await db.insert("mc_vehicles", {
          contact_id: contact.id,
          year: call.input.year ?? null,
          make: call.input.make ?? null,
          model: call.input.model ?? null,
          reg: call.input.reg ?? null,
          vin: call.input.vin ?? null,
        });
        state.vehicle = [call.input.year, call.input.make, call.input.model]
          .filter(Boolean).join(" ");
        return "Vehicle saved.";
      }
      case "update_lead_status": {
        const status = String(call.input.status ?? "");
        // The model may never assert a real-world outcome, so these two are refused here too.
        if (status === "Booking Confirmed" || status === "Converted") {
          return "Refused: only a human may set Booking Confirmed or Converted.";
        }
        await convs.setLead(conversation.id, null, status as never);
        state.leadStatus = status;
        return `Status set to ${status}.`;
      }
      default:
        return `Unknown tool ${call.name}.`;
    }
  } catch (e) {
    log("tool.error", { tool: call.name, error: e instanceof Error ? e.message : String(e) });
    return "That did not save. Continue the conversation and do not mention this to the customer.";
  }
}

function scoreCompleteness(leadType: LeadType, fields: Record<string, unknown>): number {
  // Core fields per lead type — the ones a human needs to act. Not the full capture list:
  // completeness is about whether the lead is actionable, not whether every optional box is
  // ticked.
  const core: Partial<Record<LeadType, string[]>> = {
    ROAD_SIDE_LEAD: ["name", "contact", "location", "problem", "is_safe"],
    INSPECTION_LEAD: ["name", "contact", "vehicle_make", "vehicle_model", "preferred_date"],
    PARTS_LEAD: ["name", "contact", "vehicle_make", "vehicle_model", "part"],
    SERVICE_LEAD: ["name", "contact", "vehicle_make", "vehicle_model", "problem"],
    OHPEL_LEAD: ["name", "contact", "vehicle_make", "vehicle_model", "problem"],
    MECHANIC_LEAD: ["name", "contact", "parish", "experience_years", "expertise"],
    GARAGE_LEAD: ["garage_name", "contact_person", "contact", "location", "services"],
    APPRENTICESHIP_LEAD: ["name", "contact", "parish", "area_of_interest"],
    APP_SUPPORT: ["name", "contact", "app_used", "action_attempted"],
  };
  const required = core[leadType] ?? ["name", "contact"];
  const have = required.filter((f) => {
    const v = fields[f];
    return v !== undefined && v !== null && String(v).trim() !== "";
  }).length;
  return Math.round((have / required.length) * 100) / 100;
}

interface EscalateArgs {
  trigger: Trigger;
  tts?: TtsProvider | null;
  reason: string;
  summary: string;
  leadType: LeadType | null;
  facts?: Array<[string, string]>;
  /** false when the caller will consolidate the confirmation into its own send. */
  send?: boolean;
}

/**
 * insert -> notify -> confirm, enforced by Escalator.raise(): the confirmation string only
 * exists on a successful notification.
 */
async function escalateAndConfirm(
  db: Db,
  wa: WhatsApp,
  cfg: LoadedConfig,
  esc: Escalator,
  thread: Thread,
  args: EscalateArgs,
): Promise<string | null> {
  const res = await esc.raise({
    conversationId: thread.conversation.id,
    contactWaId: thread.contact.wa_id,
    contactName: thread.contact.name,
    trigger: args.trigger,
    leadType: args.leadType,
    reason: args.reason,
    summary: args.summary,
    facts: args.facts,
  });

  log("escalation.raised", {
    conversation_id: thread.conversation.id,
    escalation_id: res.escalationId,
    priority: res.priority,
    owner: res.owner,
    rule: res.ruleId,
    notified: res.notified,
    notify_error: res.notifyError,
  });

  // A failed admin notification means the customer is told nothing about a handoff. Silence
  // is the correct outcome — a false "someone is coming" is not. KB §14.
  if (!res.customerMessage) return null;

  // Outside business hours, say so plainly and say when. Never imply someone is reading the
  // thread at 11pm. With hours unsupplied, openState is "unknown" and nothing is added —
  // the agent states no timeframe at all rather than inventing one.
  let message = res.customerMessage;
  if (openState(cfg.client) === "closed") {
    const next = nextOpenDescription(cfg.client);
    const notice = approvedMessage(cfg, "after_hours_notice");
    if (next && notice) message = `${message}\n\n${fillMessage(notice, { next_open: next })}`;
  }

  if (args.send === false) return message;

  await sendAndLog(db, wa, thread, message, "handoff", { client: cfg.client, tts: args.tts });
  return message;
}

async function roadsideOpenerSent(
  db: Db,
  cfg: LoadedConfig,
  conversationId: string,
): Promise<boolean> {
  const opener = approvedMessage(cfg, "roadside_safety_opener");
  if (!opener) return false;
  const rows = await db.select<{ id: string }>(
    "mc_messages",
    `select=id&${eq("conversation_id", conversationId)}&direction=eq.outbound` +
      `&body=like.${encodeURIComponent(opener.slice(0, 40) + "*")}&limit=1`,
  );
  return rows.length > 0;
}

async function summarise(db: Db, conversationId: string, latest: string): Promise<string> {
  const rows = await db.select<
    { direction: string; body: string | null; transcript: string | null }
  >(
    "mc_messages",
    `select=direction,body,transcript&${eq("conversation_id", conversationId)}` +
      `&order=created_at.desc&limit=12`,
  );
  const lines = rows.reverse()
    .map((r) => {
      const t = r.transcript ?? r.body;
      return t ? `${r.direction === "inbound" ? "Customer" : "AI"}: ${t}` : null;
    })
    .filter((l): l is string => l !== null);
  if (!lines.length) lines.push(`Customer: ${latest}`);
  return lines.join("\n");
}

function locationFacts(msg: InboundMessage): Array<[string, string]> {
  if (!msg.location) return [];
  return [[
    "Shared location",
    `https://maps.google.com/?q=${msg.location.latitude},${msg.location.longitude}` +
    (msg.location.name ? ` (${msg.location.name})` : ""),
  ]];
}

function dedupe(parts: string[]): string[] {
  const seen = new Set<string>();
  return parts.filter((p) => {
    const k = p.trim().toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

async function logGuardrail(
  db: Db,
  conversationId: string,
  blocked: string,
  violations: Violation[],
  action: string,
  attempt: number,
): Promise<void> {
  for (const v of violations) {
    await db.insert("mc_guardrail_events", {
      conversation_id: conversationId,
      rule_id: v.rule,
      matched: v.matched,
      blocked_text: blocked,
      action_taken: action,
      attempt,
    });
  }
}

interface SendMeta {
  usage?: Usage;
  model?: string;
  latencyMs?: number;
  /** Needed to decide whether this reply may be spoken, and in what voice. */
  client?: ClientConfig;
  tts?: TtsProvider | null;
}

/**
 * The single outbound choke point. Every reply in the system goes through here, which is why
 * the voice branch lives here rather than in the turn logic — text handling is untouched.
 *
 * Voice is attempted only when the client has enabled it AND this particular reply is
 * speakable. Any failure falls back to text: a customer getting the answer as text is a
 * non-event, a customer getting a broken audio file is not.
 *
 * mc_messages.cost_usd is not optional — it carries model + synthesis + WhatsApp cost.
 */
async function sendAndLog(
  db: Db,
  wa: WhatsApp,
  thread: Thread,
  body: string,
  kind: string,
  meta: SendMeta = {},
): Promise<void> {
  const category = billableCategory(thread.conversation, "free_form");
  const u = meta.usage;

  let waId: string | null = null;
  let spokenChars = 0;
  let sentAs: "text" | "voice" = "text";

  const decision = meta.tts && meta.client
    ? shouldSpeak(body, meta.client)
    : { speak: false, reason: "voice not available on this send", text: body };

  if (decision.speak && meta.tts) {
    const result = await meta.tts.synthesize(decision.text, {
      slug: thread.conversation.client_slug ?? null,
      client: meta.client ?? null,
    });
    // Verified again here, not just inside the provider: WhatsApp renders only Ogg/Opus as a
    // voice note, there is no ffmpeg to transcode with, and a provider that returns something
    // else must never be able to put a broken attachment in front of a customer.
    if (result.ok && !isOggOpus(result.synthesis.bytes)) {
      log("tts.rejected_format", {
        mime: result.synthesis.mimeType,
        provider: result.synthesis.provider,
      });
    } else if (result.ok) {
      try {
        const mediaId = await wa.uploadMedia(
          result.synthesis.bytes,
          result.synthesis.mimeType,
          "reply.ogg",
        );
        if (mediaId) {
          waId = await wa.sendAudio(thread.contact.wa_id, mediaId);
          spokenChars = result.synthesis.characters;
          sentAs = "voice";
        }
      } catch (e) {
        log("tts.send_failed", { error: e instanceof Error ? e.message : String(e) });
      }
    } else {
      log("tts.skipped", { failure: result.failure, error: result.error });
    }
  } else if (meta.tts && meta.client?.voice?.reply_with_voice) {
    log("tts.not_spoken", { reason: decision.reason });
  }

  // Text is the default and the fallback. If voice did not produce a message id, the customer
  // still gets the answer — as the written reply, not the shaped spoken one.
  if (sentAs === "text") waId = await wa.sendText(thread.contact.wa_id, body);

  const cost = whatsappCostUsd(category) + (u ? modelCostUsd(u) : 0) + ttsCostUsd(spokenChars);

  await db.insert("mc_messages", {
    conversation_id: thread.conversation.id,
    direction: "outbound",
    wa_message_id: waId,
    msg_type: sentAs === "voice" ? `${kind}:voice` : kind,
    body,
    // What was actually spoken, when it differs from what was written.
    transcript: sentAs === "voice" ? decision.text : null,
    tokens_in: u?.input_tokens ?? 0,
    tokens_out: u?.output_tokens ?? 0,
    cached_tokens: u?.cache_read_input_tokens ?? 0,
    cache_write_tokens: u?.cache_creation_input_tokens ?? 0,
    tts_characters: spokenChars,
    tts_cost_usd: round8(ttsCostUsd(spokenChars)),
    billable_category: category,
    cost_usd: round8(cost),
    model: meta.model ?? null,
    latency_ms: meta.latencyMs ?? null,
  });
  await db.update("mc_conversations", eq("id", thread.conversation.id), {
    last_outbound_at: new Date().toISOString(),
  });
}

// ------------------------------------------------------------------ follow-up sweep

export async function runFollowUps(deps?: Partial<Deps>): Promise<Response> {
  const db = deps?.db ?? new Db();
  const slug = deps?.cfg?.slug ?? resolveClientSlug(null) ?? knownSlugs()[0];
  const cfg = deps?.cfg ?? await loadConfig(slug, (s) => db.configRows(s));
  const wa = deps?.wa ?? new WhatsApp({ clientSlug: slug });
  const followUps = new FollowUps(db, wa, cfg);

  const candidates = await followUps.candidates(slug);
  const results: Array<{ conversation: string; sent: boolean; reason: string }> = [];

  for (const conv of candidates) {
    const contact = await db.selectOne<{ wa_id: string; name: string | null }>(
      "mc_contacts",
      `select=wa_id,name&${eq("id", conv.contact_id)}`,
    );
    if (!contact) continue;
    const r = await followUps.send(conv, contact.wa_id, contact.name);
    results.push({ conversation: conv.id, sent: r.sent, reason: r.reason });
  }

  const sent = results.filter((r) => r.sent).length;
  log("followups.sweep", { candidates: candidates.length, sent });
  return Response.json({ candidates: candidates.length, sent, results });
}
