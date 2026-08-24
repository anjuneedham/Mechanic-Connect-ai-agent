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
import { approvedMessage, env, envBool, loadConfig, type LoadedConfig } from "./config.ts";
import { Db, eq } from "./db.ts";
import { parseWebhook, verifySignature, WhatsApp } from "./whatsapp.ts";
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
import { transcribeVoiceNote, usable } from "./voice.ts";
import { cacheHitRate, modelCostUsd, round8, whatsappCostUsd } from "./cost.ts";
import type { InboundMessage, LeadType, Usage } from "./types.ts";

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
    return await runFollowUps();
  }

  if (req.method !== "POST") return new Response("method not allowed", { status: 405 });

  // Hard gate §14.10: the signature is verified over the RAW body, and nothing is parsed or
  // processed before it passes.
  const raw = await req.text();
  const ok = await verifySignature(
    raw,
    req.headers.get("x-hub-signature-256"),
    env("WHATSAPP_APP_SECRET"),
  );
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
}

export async function handlePayload(payload: unknown, deps?: Partial<Deps>): Promise<void> {
  const parsed = parseWebhook(payload);
  if (!parsed.messages.length) return;

  const db = deps?.db ?? new Db();
  const cfg = deps?.cfg ?? await loadConfig(() => db.configRows());
  const wa = deps?.wa ?? new WhatsApp();
  const agent = deps?.agent ?? new Agent();
  const adminWaId = deps?.adminWaId !== undefined
    ? deps.adminWaId
    : env("ADMIN_WHATSAPP_NUMBER") || null;
  const convs = new Conversations(db);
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
      else await handleInbound(db, cfg, wa, convs, esc, agent, msg);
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
  msg: InboundMessage,
): Promise<void> {
  const thread = await convs.open(msg);
  const { contact, conversation } = thread;

  await wa.markRead(msg.waMessageId);

  // ---- voice notes (spec §10.1). Transcribe, store, then treat as ordinary text.
  let text = msg.text;
  let transcript: string | null = null;
  let transcriptConfidence: number | null = null;
  let transcriptionFailed = false;

  if (msg.type === "audio" && msg.mediaId) {
    const t = await transcribeVoiceNote(wa, msg.mediaId);
    transcriptConfidence = t.confidence;
    if (usable(t)) {
      transcript = t.text;
      text = t.text;
    } else {
      transcriptionFailed = true;
      log("voice.unusable", {
        provider: t.provider,
        confidence: t.confidence,
        error: t.error,
      });
    }
  }

  if (msg.location) {
    const loc = `shared location: ${msg.location.latitude},${msg.location.longitude}` +
      (msg.location.name ? ` (${msg.location.name})` : "") +
      (msg.location.address ? ` — ${msg.location.address}` : "");
    text = text ? `${text}\n${loc}` : loc;
  }

  await db.insert("mc_messages", {
    conversation_id: conversation.id,
    direction: "inbound",
    wa_message_id: msg.waMessageId,
    msg_type: msg.type,
    body: msg.text,
    media_id: msg.mediaId,
    transcript,
    transcript_confidence: transcriptConfidence,
    billable_category: "free",
    cost_usd: 0,
  });

  // ---- opt-out, before anything else can send.
  if (isOptOut(text)) {
    const followUps = new FollowUps(db, wa, cfg);
    const reply = await followUps.optOut(contact.id);
    if (reply) await sendAndLog(db, wa, thread, reply, "opt_out");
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
      await sendAndLog(db, wa, thread, opener, "roadside_safety_opener");
      log("roadside.opener_sent", { conversation_id: conversation.id });
    }
    if (cls.emergency) {
      await escalateAndConfirm(db, wa, esc, thread, {
        trigger: "accident_reported",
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

  // ---- transcription failure: ask for text rather than guessing (spec §10.1).
  if (transcriptionFailed) {
    const key = env("STT_PROVIDER", "none") === "none"
      ? "voice_unavailable"
      : "transcription_failed";
    const reply = approvedMessage(cfg, key);
    if (reply) await sendAndLog(db, wa, thread, reply, key);
    return;
  }
  if (!text || !text.trim()) {
    log("turn.no_text", { wa_message_id: msg.waMessageId, type: msg.type });
    return;
  }

  // ---- immediate escalations that do not need the model at all.
  if (cls.humanRequested || cls.complaint) {
    await escalateAndConfirm(db, wa, esc, thread, {
      trigger: cls.complaint ? "complaint" : "human_requested",
      reason: cls.complaint
        ? "Customer is complaining or dissatisfied."
        : "Customer explicitly asked for a human.",
      summary: await summarise(db, conversation.id, text),
      leadType,
    });
    return;
  }

  // ---- generate, filter, send.
  await runAgentTurn(db, cfg, wa, convs, esc, agent, thread, text, leadType, cls.roadside);
}

// ------------------------------------------------------------------ the agent turn

async function runAgentTurn(
  db: Db,
  cfg: LoadedConfig,
  wa: WhatsApp,
  convs: Conversations,
  esc: Escalator,
  agent: Agent,
  thread: Thread,
  text: string,
  leadType: LeadType,
  roadside: boolean,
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

  const state: TurnState = {
    leadType,
    leadStatus: conversation.lead_status,
    captured: lead?.fields ?? {},
    vehicle: vehicle ? `${vehicle.year ?? ""} ${vehicle.make} ${vehicle.model}`.trim() : null,
    customerName: contact.name,
    parish: contact.parish,
    roadsideOpenerSent: roadside,
    windowOpen: true,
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
    const raised = await escalateAndConfirm(db, wa, esc, thread, {
      trigger: (input.trigger as Trigger) ?? "agent_unsure",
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

  // Hard gate §14.4: a failed admin notification means the customer is told nothing about a
  // handoff. Silence is the correct outcome — a false "someone is coming" is not.
  if (!res.customerMessage) return null;
  if (args.send === false) return res.customerMessage;

  await sendAndLog(db, wa, thread, res.customerMessage, "handoff");
  return res.customerMessage;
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
}

/** Every outbound message is logged with its cost. mc_messages.cost_usd is not optional. */
async function sendAndLog(
  db: Db,
  wa: WhatsApp,
  thread: Thread,
  body: string,
  kind: string,
  meta: SendMeta = {},
): Promise<void> {
  const waId = await wa.sendText(thread.contact.wa_id, body);
  const category = billableCategory(thread.conversation, "free_form");
  const u = meta.usage;
  const cost = whatsappCostUsd(category) + (u ? modelCostUsd(u) : 0);

  await db.insert("mc_messages", {
    conversation_id: thread.conversation.id,
    direction: "outbound",
    wa_message_id: waId,
    msg_type: kind,
    body,
    tokens_in: u?.input_tokens ?? 0,
    tokens_out: u?.output_tokens ?? 0,
    cached_tokens: u?.cache_read_input_tokens ?? 0,
    cache_write_tokens: u?.cache_creation_input_tokens ?? 0,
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
  const cfg = deps?.cfg ?? await loadConfig(() => db.configRows());
  const wa = deps?.wa ?? new WhatsApp();
  const followUps = new FollowUps(db, wa, cfg);

  const candidates = await followUps.candidates();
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
