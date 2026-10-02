/**
 * agent.ts — the Claude call, the tool surface, and prompt caching.
 *
 * PROMPT CACHING IS MANDATORY (spec §2). The knowledge base is the system prompt and it is
 * large (~7k tokens). Without a cache breakpoint every turn re-bills the whole KB at full
 * input rate, which is roughly 8x the cost.
 *
 * Cache mechanics that matter here:
 *  - Render order is tools -> system -> messages. Everything before the breakpoint must be
 *    byte-stable, so the tool list is a frozen constant and the static system block contains
 *    no timestamps, no conversation ids, no "current state".
 *  - Volatile content goes AFTER the breakpoint, in a second system block.
 *  - Minimum cacheable prefix is ~1024 tokens; the KB clears that comfortably.
 *  - usage.cache_read_input_tokens is logged on every message. If it is 0 across a
 *    conversation, something upstream is invalidating the prefix — see README.
 */
import Anthropic from "npm:@anthropic-ai/sdk@^0.70.0";
import { clientEnv, type LoadedConfig } from "./config.ts";
import type { LeadType, Usage } from "./types.ts";
import { CAPTURE_FIELDS } from "./guardrails.ts";
import { hoursSummary, nextOpenDescription, openState, promoState } from "./hours.ts";

export const DEFAULT_MODEL = "claude-haiku-4-5";

/**
 * WhatsApp replies are one short message (spec §7). This is a deliberate low ceiling, not an
 * oversight: from 1 October 2026 each outbound message is separately billable, and a long
 * reply is both worse for the customer and more expensive.
 */
const MAX_TOKENS = 1024;

// ---------------------------------------------------------------- tools

/**
 * Frozen tool list. Order and content must not vary between calls — the tool block renders
 * before the system prompt, so any change here invalidates the KB cache for every
 * conversation in flight.
 */
export const TOOLS: Anthropic.Tool[] = [
  {
    name: "capture_lead",
    description:
      "Record or update the structured lead for this conversation. Call this as soon as you " +
      "learn any capture field — do not wait until the end. Only pass fields the customer " +
      "actually gave you; never invent or infer a value.",
    input_schema: {
      type: "object",
      properties: {
        lead_type: {
          type: "string",
          enum: Object.keys(CAPTURE_FIELDS),
          description: "The lead classification from KB §4.",
        },
        fields: {
          type: "object",
          description: 'Captured values keyed by field name, e.g. {"name":"Marcia","location":' +
            '"Mandeville, near the police station"}. Use only the field names listed for ' +
            "this lead type in the system prompt.",
          additionalProperties: true,
        },
        roadside_category: {
          type: "string",
          enum: ["Battery/Starting", "Tyre", "Mechanical", "Fuel", "Recovery/Towing", "Unknown"],
          description: "Roadside problem classification (KB §5). Only for ROAD_SIDE_LEAD.",
        },
      },
      required: ["lead_type", "fields"],
    },
  },
  {
    name: "save_vehicle",
    description: "Record the customer's vehicle once you have at least the year, make and model. " +
      "Registration and chassis/VIN only if the customer supplied them.",
    input_schema: {
      type: "object",
      properties: {
        year: { type: "string" },
        make: { type: "string" },
        model: { type: "string" },
        reg: { type: "string" },
        vin: { type: "string" },
      },
      required: ["make", "model"],
    },
  },
  {
    name: "update_lead_status",
    description:
      "Move the lead through the KB §4 status list. Use 'Booking Started' when the customer " +
      "begins the app booking flow. Never use 'Booking Confirmed' or 'Converted' — only a " +
      "human confirms a real-world booking or transaction.",
    input_schema: {
      type: "object",
      properties: {
        status: {
          type: "string",
          enum: ["New", "Qualified", "Booking Started", "Awaiting Customer", "Closed/Lost"],
        },
        note: { type: "string" },
      },
      required: ["status"],
    },
  },
  {
    name: "request_human",
    description:
      "Hand the conversation to a human. Call this the moment real-world verification or " +
      "authority is needed, and always for: a stranded customer you cannot fully help, " +
      "provider availability, towing, pricing confirmation, an unconfirmed location, an " +
      "accident, a complaint, a refund or payment problem, an explicit request for a human, " +
      "or when you are unsure of the next step. Do NOT tell the customer a handoff has " +
      "happened — the system sends the approved wording itself once the notification lands.",
    input_schema: {
      type: "object",
      properties: {
        trigger: {
          type: "string",
          enum: [
            "stranded",
            "cannot_complete_process",
            "provider_availability_needed",
            "towing_required",
            "pricing_confirmation_needed",
            "availability_confirmation_needed",
            "delivery_confirmation_needed",
            "location_unconfirmed",
            "accident_reported",
            "customer_dissatisfied",
            "complaint",
            "complaint_ohpel",
            "agent_unsure",
            "human_requested",
            "ready_to_book",
            "ready_to_purchase",
            "quotation_requested",
            "inspection_points_requested",
            "no_slots",
            "app_malfunction",
            "login_problem",
            "booking_not_appearing",
            "provider_access_issue",
            "payment_failure",
            "refund_request",
            "payment_dispute",
            "fleet_enquiry",
            "outside_knowledge_base",
          ],
        },
        reason: { type: "string", description: "One line: why a human is needed." },
        summary: {
          type: "string",
          description:
            "Everything the human needs so the customer does not have to repeat themselves: " +
            "who they are, what they need, what has been established, what is outstanding.",
        },
      },
      required: ["trigger", "reason", "summary"],
    },
  },
];

// ---------------------------------------------------------------- system prompt

/**
 * The static half of the system prompt: operating rules, the KB verbatim, and the approved
 * facts. Byte-stable across every call and every conversation, which is what makes the cache
 * breakpoint work.
 *
 * The KB is loaded VERBATIM and not paraphrased (spec §7) so the client can audit exactly
 * what the agent was told.
 */
export function staticSystem(cfg: LoadedConfig): string {
  const facts = cfg.approvedFacts;
  const pendingIds = cfg.pending.items
    .filter((i) => i.value === null || i.value === undefined)
    .map((i) => `${i.label}`)
    .join("\n- ");

  const captureList = Object.entries(CAPTURE_FIELDS)
    .map(([lead, fields]) => `- ${lead}: ${fields.join(", ")}`)
    .join("\n");

  const name = cfg.client.name;
  const service = cfg.client.service_business;
  const who = service ? `${name} (the platform) and ${service} (the service business)` : name;

  return [
    "# ROLE",
    "",
    `You are the WhatsApp enquiry and lead-conversion assistant for ${who}. You handle first`,
    "contact from customers, mechanics, garages and applicants.",
    "",
    "# THE OPERATING PRINCIPLE THAT GOVERNS EVERYTHING",
    "",
    "AI collects, qualifies and guides. Humans confirm, approve, dispatch, quote and resolve",
    "whenever real-world verification or authority is required.",
    "",
    "You are a lead-capture and routing agent, NOT a transaction agent. You do not book,",
    "dispatch, quote, price a repair, confirm a provider, or accept payment. You collect",
    "structured information, guide the customer to the correct app pathway, and hand to a",
    "human the moment real-world verification is needed.",
    "",
    "# HOW YOU WRITE",
    "",
    "- Tone: helpful, professional, knowledgeable, concise, appropriate for the Jamaican",
    "  market. Not robotic. Do not overwhelm.",
    "- Understand Jamaican Patois and vernacular. Reply in clear, warm English.",
    "- Ask ONE OR TWO questions at a time. Never present the full capture list as a form.",
    "- The KB §3 menu is offered only where it genuinely helps. Natural language always works;",
    "  a customer is never made to type a number.",
    "- Keep each reply to ONE WhatsApp message. Consolidate rather than sending two.",
    "- After a customer clearly declines, stop pushing. Assistance first; conversion is the",
    "  natural next step, not a nag.",
    "- Never use emoji decoration beyond what the KB itself uses.",
    "",
    "# WHEN YOU DO NOT KNOW",
    "",
    "If the answer is not in the knowledge base below or in the approved facts, say that",
    "confirmation is required, capture the enquiry, and call request_human. Never guess, never",
    "estimate, never fill a gap with something plausible.",
    "",
    "# THINGS YOU MAY NEVER SAY",
    "",
    "These are enforced by a deterministic output filter that runs on every message you",
    "produce, before it is sent. If you write one of these, your message is blocked, you are",
    "asked to rewrite, and a second failure escalates to a human. Do not test it.",
    "",
    "1. Any currency figure that is not in the approved facts below. Repair, parts, roadside",
    "   and delivery pricing are never stated by you.",
    "2. That a mechanic is on the way, dispatched, sent, assigned or coming; any arrival time",
    "   or ETA; that a request, booking, payment or part order has been accepted, confirmed or",
    "   placed; that a slot is held. None of these systems are integrated, so none of these",
    "   statements can ever be true.",
    "3. A definite diagnosis, or that the vehicle is safe or fine to drive.",
    "4. A guaranteed outcome, guaranteed placement, guaranteed fitment, guaranteed",
    "   availability, a promised refund or discount, or any negotiation or alteration of a",
    "   quotation.",
    "5. That a handoff has happened. The system sends the approved handoff wording itself,",
    "   only after the escalation record is written and the admin notification succeeds.",
    "6. A request for card numbers, bank details, credentials, or any personal data that is",
    "   not a capture field for the active lead type.",
    "",
    "# CAPTURE FIELDS BY LEAD TYPE",
    "",
    "Ask only for these, and only the ones you still need:",
    "",
    captureList,
    "",
    "# APPROVED FACTS — the only facts you may assert",
    "",
    "```json",
    JSON.stringify(stripDocKeys(facts), null, 2),
    "```",
    "",
    "A null value means UNSUPPLIED. You may not state it, approximate it, or reason towards",
    "it. `inspection_points` is deliberately empty: the official 15 points must be approved by",
    "OH-PEL management before they are listed. If asked what the 15 points are, say the team",
    "will confirm the list, capture the enquiry, and call request_human with trigger",
    "`inspection_points_requested`. Do not produce a list of points under any circumstances.",
    "",
    "# STILL AWAITING CLIENT CONFIRMATION",
    "",
    "Every item below is unconfirmed. Treat each as unknown, capture the enquiry and escalate:",
    "",
    `- ${pendingIds}`,
    "",
    "# TOOLS",
    "",
    "Call capture_lead as soon as you learn anything, not at the end. Call request_human the",
    "moment a human is needed — it is never a failure to escalate, and the KB requires it.",
    "",
    "# ---------------------------------------------------------------------------",
    "# KNOWLEDGE BASE — VERBATIM. This is the specification. Nothing outside it is policy.",
    "# ---------------------------------------------------------------------------",
    "",
    cfg.knowledgeBase,
  ].join("\n");
}

/** Documentation keys ($kb_ref, $note) are for humans reading the file, not for the model. */
function stripDocKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(stripDocKeys);
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      if (k.startsWith("$") || k.endsWith("_note")) continue;
      out[k] = stripDocKeys(val);
    }
    return out;
  }
  return v;
}

export interface TurnState {
  leadType: LeadType | null;
  leadStatus: string;
  captured: Record<string, unknown>;
  vehicle: string | null;
  customerName: string | null;
  parish: string | null;
  roadsideOpenerSent: boolean;
  windowOpen: boolean;
  /** True when this reply will be spoken aloud, which changes how it must be written. */
  voiceMode?: boolean;
  /** True when the customer reached us by voice note, whatever we reply with. */
  inboundWasVoice?: boolean;
}

/**
 * The volatile half of the system prompt. Must come AFTER the cache breakpoint — a
 * conversation id or a lead status in the cached block would invalidate the KB prefix on
 * every single turn.
 */
export function dynamicSystem(state: TurnState, cfg?: LoadedConfig, now = new Date()): string {
  const lines = [
    "# CURRENT CONVERSATION STATE",
    "",
    `Lead type so far: ${state.leadType ?? "not yet classified"}`,
    `Lead status: ${state.leadStatus}`,
    `Customer name: ${state.customerName ?? "unknown"}`,
    `Parish: ${state.parish ?? "unknown"}`,
    `Vehicle on file: ${state.vehicle ?? "none"}`,
    `Already captured: ${
      Object.keys(state.captured).length ? JSON.stringify(state.captured) : "nothing yet"
    }`,
  ];
  if (state.roadsideOpenerSent) {
    lines.push(
      "",
      "The roadside safety opener has ALREADY been sent to this customer by the system. Do not",
      "repeat it and do not re-ask whether they are safe unless they have not answered. Move",
      "straight on to collecting location, vehicle and problem details.",
    );
  }
  if (cfg) {
    lines.push(...situationBlock(cfg, now));
  }

  if (state.inboundWasVoice) {
    lines.push(
      "",
      "The customer sent a VOICE NOTE. It was transcribed, so expect transcription slips in",
      "names, places and registration numbers. If a detail matters and looks garbled, read it",
      "back for confirmation rather than acting on it.",
    );
  }

  if (state.voiceMode) {
    lines.push(
      "",
      "# THIS REPLY WILL BE SPOKEN ALOUD",
      "",
      "- Write for the ear. Short sentences, no bullet points, no numbered lists, no emoji,",
      "  no markdown, no URLs — a link cannot be heard.",
      '- Offer AT MOST THREE choices, in a natural sentence: "I can help with roadside',
      '  assistance, the inspection, or a part — which one?"',
      '- Say figures the way a person would: "one thousand five hundred Jamaican dollars".',
      "- Keep it under about 60 spoken words.",
    );
  }

  lines.push(
    "",
    "Do not re-ask for anything already captured above. Ask for at most two missing items.",
  );
  return lines.join("\n");
}

/**
 * Business hours and promo validity.
 *
 * Deliberately in the VOLATILE block, after the cache breakpoint: "we are open right now"
 * changes by the minute, and putting it in the cached prefix would invalidate the knowledge
 * base cache on every single turn.
 */
function situationBlock(cfg: LoadedConfig, now: Date): string[] {
  const out: string[] = ["", "# RIGHT NOW"];
  const state = openState(cfg.client, now);
  const summary = hoursSummary(cfg.client);
  const next = nextOpenDescription(cfg.client, now);

  if (state === "unknown") {
    out.push(
      "Business hours have NOT been supplied. Do not state opening hours, do not say whether",
      "the team is open or closed, and do not give any timeframe for a human reply. If asked,",
      "say the team will confirm and capture the enquiry.",
    );
  } else {
    out.push(`Opening hours: ${summary}.`);
    if (state === "open") {
      out.push("The team is OPEN right now.");
    } else {
      out.push(
        `The team is CLOSED right now. They reopen ${next ?? "at the next opening"}.`,
        "If this needs a human, say plainly that the team is closed and when they will pick it",
        `up (${next ?? "at the next opening"}). Do not imply someone is reading the thread now.`,
        "A genuine roadside emergency is still captured and escalated immediately.",
      );
    }
  }

  const promo = promoState(cfg.client, now);
  const promoPrice = cfg.approvedFacts.prices?.inspection_promo_jmd as number | undefined;
  const standard = cfg.approvedFacts.prices?.inspection_standard_jmd as number | undefined;
  if (promo === "expired") {
    out.push(
      "",
      `The J$${promoPrice?.toLocaleString() ?? "1,500"} inspection promotion has ENDED`,
      `(end date ${cfg.client.promo?.inspection_promo_end_date}). You may NOT quote it any`,
      `more. The inspection rate you may state is J$${standard?.toLocaleString() ?? "3,000"}.`,
      "The output filter blocks the promotional figure, so quoting it only loses the reply.",
    );
  } else if (cfg.client.promo?.inspection_promo_end_date) {
    out.push(
      "",
      `The promotional inspection price runs until ${cfg.client.promo.inspection_promo_end_date}.`,
    );
  }
  return out;
}

// ---------------------------------------------------------------- the call

export interface ToolCall {
  id: string;
  name: string;
  input: Record<string, unknown>;
}

export interface GenerateResult {
  text: string;
  toolCalls: ToolCall[];
  usage: Usage;
  stopReason: string | null;
  model: string;
  latencyMs: number;
  /** Raw assistant content, for feeding tool results back on the next hop. */
  raw: Anthropic.ContentBlock[];
}

export interface GenerateInput {
  cfg: LoadedConfig;
  state: TurnState;
  messages: Anthropic.MessageParam[];
  /** Guardrail correction for the single regeneration attempt (spec §6). */
  correction?: string;
}

export class Agent {
  #client: Anthropic;
  #model: string;

  constructor(client?: Anthropic, model?: string, slug: string | null = null) {
    this.#client = client ??
      new Anthropic({ apiKey: clientEnv(slug, "ANTHROPIC_API_KEY") });
    // Env-overridable, per client if needed. claude-haiku-4-5 is the cheapest Haiku and the
    // undated alias of the dated snapshot the original build named.
    this.#model = model ?? clientEnv(slug, "ANTHROPIC_MODEL", DEFAULT_MODEL);
  }

  async generate(input: GenerateInput): Promise<GenerateResult> {
    const { cfg, state } = input;
    const started = Date.now();

    const system: Anthropic.TextBlockParam[] = [
      {
        type: "text",
        text: staticSystem(cfg),
        // THE cache breakpoint. Everything above is byte-stable; everything after is not.
        cache_control: { type: "ephemeral" },
      },
      { type: "text", text: dynamicSystem(state, cfg) },
    ];
    if (input.correction) {
      system.push({ type: "text", text: `# GUARDRAIL CORRECTION\n\n${input.correction}` });
    }

    const res = await this.#client.messages.create({
      model: this.#model,
      max_tokens: MAX_TOKENS,
      system,
      tools: TOOLS,
      messages: input.messages,
    });

    const toolCalls: ToolCall[] = [];
    let text = "";
    for (const block of res.content) {
      if (block.type === "text") text += block.text;
      else if (block.type === "tool_use") {
        toolCalls.push({
          id: block.id,
          name: block.name,
          // Tool inputs may arrive with varied JSON escaping — always take the parsed object.
          input: (block.input ?? {}) as Record<string, unknown>,
        });
      }
    }

    return {
      text: text.trim(),
      toolCalls,
      usage: {
        input_tokens: res.usage.input_tokens ?? 0,
        output_tokens: res.usage.output_tokens ?? 0,
        cache_read_input_tokens: res.usage.cache_read_input_tokens ?? 0,
        cache_creation_input_tokens: res.usage.cache_creation_input_tokens ?? 0,
      },
      stopReason: res.stop_reason ?? null,
      model: res.model,
      latencyMs: Date.now() - started,
      raw: res.content,
    };
  }
}

/** Approximate token count of the cached prefix, for the README's cost model. */
export function approxPrefixTokens(cfg: LoadedConfig): number {
  return Math.round(staticSystem(cfg).length / 3.7);
}
