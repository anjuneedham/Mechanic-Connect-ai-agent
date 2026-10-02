/**
 * templates.ts — the three KB §18 follow-up sequences (spec §12).
 *
 * Outside the 24-hour customer service window a free-form message cannot reach the customer;
 * only a Meta-approved template can, and it is billed per message. So this module is mostly
 * eligibility logic — deciding NOT to send is the valuable part.
 *
 * Rules, all enforced here:
 *  - at most TWO follow-ups per conversation, ever. Never a third.
 *  - never to a conversation with an open P1 escalation.
 *  - never to a contact who has opted out.
 *  - never to a conversation already converted or closed.
 *  - never while a human holds the thread.
 *  - the approved wording is used verbatim; the template NAME must match Meta's approval.
 */
import { Db, eq } from "./db.ts";
import { approvedMessage, type LoadedConfig } from "./config.ts";
import { windowOpen } from "./conversation.ts";
import { billableCategory } from "./conversation.ts";
import { whatsappCostUsd } from "./cost.ts";
import type { Conversation, LeadType } from "./types.ts";
import type { WhatsApp } from "./whatsapp.ts";

export const MAX_FOLLOW_UPS = 2;

export type SequenceId = "inspection_no_booking" | "parts_incomplete" | "mechanic_incomplete";

interface Sequence {
  id: SequenceId;
  leadType: LeadType;
  /** Statuses that still warrant a nudge. Anything else means the lead moved on. */
  statuses: string[];
  delayHours: number;
}

/** KB §18: inspection lead that did not book, incomplete parts lead, incomplete mechanic lead. */
export const SEQUENCES: Sequence[] = [
  {
    id: "inspection_no_booking",
    leadType: "INSPECTION_LEAD",
    statuses: ["New", "Qualified", "Booking Started", "Awaiting Customer"],
    delayHours: 24,
  },
  {
    id: "parts_incomplete",
    leadType: "PARTS_LEAD",
    statuses: ["New", "Qualified", "Awaiting Customer"],
    delayHours: 24,
  },
  {
    id: "mechanic_incomplete",
    leadType: "MECHANIC_LEAD",
    statuses: ["New", "Qualified", "Awaiting Customer"],
    delayHours: 48,
  },
];

export interface Eligibility {
  eligible: boolean;
  reason: string;
  sequence: SequenceId | null;
}

export interface EligibilityInput {
  conversation: Conversation;
  optedOut: boolean;
  openP1Count: number;
  now?: number;
}

/**
 * Decide whether one conversation should receive a follow-up.
 *
 * Deliberately conservative: every "no" here is a message the client does not pay for and a
 * customer who is not nagged. KB §16: do not repeatedly push after a customer has declined.
 */
export function checkEligibility(input: EligibilityInput): Eligibility {
  const { conversation: c, optedOut, openP1Count } = input;
  const now = input.now ?? Date.now();
  const no = (reason: string): Eligibility => ({ eligible: false, reason, sequence: null });

  if (optedOut) return no("contact has opted out");
  if (c.closed_at) return no("conversation is closed");
  if (c.lead_status === "Converted") return no("lead already converted");
  if (c.lead_status === "Closed/Lost") return no("lead is closed/lost");
  if (c.lead_status === "Booking Confirmed") return no("booking already confirmed by a human");
  if (c.follow_ups_sent >= MAX_FOLLOW_UPS) {
    return no(`follow-up cap reached (${c.follow_ups_sent}/${MAX_FOLLOW_UPS})`);
  }
  if (openP1Count > 0) return no("conversation has an open Priority 1 escalation");
  if (c.status === "human_handling") return no("a human holds this thread");
  if (c.status === "escalated" && !c.human_replied_at) return no("escalation is unresolved");

  const seq = SEQUENCES.find((s) => s.leadType === c.lead_type);
  if (!seq) return no(`no follow-up sequence for lead type ${c.lead_type ?? "none"}`);
  if (!seq.statuses.includes(c.lead_status)) {
    return no(`lead status ${c.lead_status} is outside the sequence`);
  }

  const last = c.last_inbound_at ? Date.parse(c.last_inbound_at) : null;
  if (last === null) return no("no inbound message on record");
  const dueAt = last + seq.delayHours * 3600_000;
  if (now < dueAt) {
    const hours = Math.ceil((dueAt - now) / 3600_000);
    return no(`not due for another ${hours}h`);
  }

  // A follow-up inside the 24h window would be free-form and free; that is a different
  // decision (the agent would simply reply) and is not what this module is for.
  if (windowOpen(c, now)) return no("service window still open — reply normally instead");

  return { eligible: true, reason: "due", sequence: seq.id };
}

export interface SendResult {
  sent: boolean;
  reason: string;
  waMessageId: string | null;
}

export class FollowUps {
  constructor(
    private db: Db,
    private wa: WhatsApp,
    private cfg: LoadedConfig,
  ) {}

  /** Conversations that might be due. Eligibility is decided per conversation, not in SQL. */
  async candidates(clientSlug: string, limit = 200): Promise<Conversation[]> {
    return await this.db.select<Conversation>(
      "mc_conversations",
      `select=*&${eq("client_slug", clientSlug)}` +
        `&closed_at=is.null&follow_ups_sent=lt.${MAX_FOLLOW_UPS}` +
        `&lead_type=in.(INSPECTION_LEAD,PARTS_LEAD,MECHANIC_LEAD)` +
        `&order=last_inbound_at.asc&limit=${limit}`,
    );
  }

  async openP1Count(conversationId: string): Promise<number> {
    const rows = await this.db.select<{ id: string }>(
      "mc_escalations",
      `select=id&${eq("conversation_id", conversationId)}&priority=eq.1&resolved_at=is.null`,
    );
    return rows.length;
  }

  /**
   * Send one follow-up. Returns sent:false with a reason rather than throwing — a skipped
   * follow-up is a normal outcome, not an error.
   */
  async send(conv: Conversation, waId: string, name: string | null): Promise<SendResult> {
    const optedOutRows = await this.db.select<{ opted_out: boolean }>(
      "mc_contacts",
      `select=opted_out&${eq("id", conv.contact_id)}`,
    );
    const optedOut = optedOutRows[0]?.opted_out ?? false;

    const el = checkEligibility({
      conversation: conv,
      optedOut,
      openP1Count: await this.openP1Count(conv.id),
    });
    if (!el.eligible || !el.sequence) return { sent: false, reason: el.reason, waMessageId: null };

    const tpl = this.template(el.sequence);
    if (!tpl?.name) {
      return {
        sent: false,
        reason: `template "${el.sequence}" has no approved Meta template name ` +
          `(pending.json -> message_templates_approved)`,
        waMessageId: null,
      };
    }

    const params = (tpl.variables ?? ["name"]).map(() => name ?? "there");
    const id = await this.wa.sendTemplate(waId, tpl.name, tpl.language ?? "en", params);

    const category = billableCategory(conv, "template");
    await this.db.insert("mc_messages", {
      conversation_id: conv.id,
      direction: "outbound",
      wa_message_id: id,
      msg_type: "template",
      body: tpl.body ?? `[template:${tpl.name}]`,
      billable_category: category,
      cost_usd: whatsappCostUsd(category),
    });
    await this.db.update("mc_conversations", eq("id", conv.id), {
      follow_ups_sent: conv.follow_ups_sent + 1,
      lead_status: "Awaiting Customer",
    });

    return { sent: true, reason: `sent ${el.sequence}`, waMessageId: id };
  }

  private template(id: SequenceId): {
    name?: string | null;
    language?: string;
    body?: string | null;
    variables?: string[];
  } | null {
    const templates = (this.cfg.approvedMessages as Record<string, unknown>)
      .templates as Record<string, unknown> | undefined;
    return (templates?.[id] as {
      name?: string | null;
      language?: string;
      body?: string | null;
      variables?: string[];
    }) ?? null;
  }

  /** Opt-out is honoured immediately and permanently. */
  async optOut(contactId: string): Promise<string | null> {
    await this.db.update("mc_contacts", eq("id", contactId), {
      opted_out: true,
      opted_out_at: new Date().toISOString(),
    });
    return approvedMessage(this.cfg, "opt_out_confirmation");
  }
}

/** STOP handling. WhatsApp users type these; honouring them is not optional. */
export function isOptOut(text: string | null): boolean {
  if (!text) return false;
  return /^\s*(?:stop|unsubscribe|opt\s?out|no more messages?|remove me|don'?t message me)\b/i
    .test(text);
}
