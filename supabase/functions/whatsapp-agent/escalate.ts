/**
 * escalate.ts — the KB's responsibility matrix, as data (spec §9).
 *
 * The routing logic reads config/escalation-matrix.json; the rules are NOT written into code.
 * The client will change that file and should be able to without a redeploy.
 *
 * The ordering rule is the whole point of this module and is enforced structurally:
 *
 *     insert mc_escalations  ->  notify admin  ->  confirm to customer
 *
 * `raise()` returns `customerMessage: null` unless the notification actually succeeded. A
 * caller cannot accidentally reverse the order, because the confirmation string only exists
 * on a successful result. KB §14: "Only claim a handoff has been sent/flagged if the system
 * actually creates a human task or notification."
 */
import { Db, eq } from "./db.ts";
import { approvedMessage, type LoadedConfig } from "./config.ts";
import type { EscalationRule, LeadType, Owner, Priority } from "./types.ts";
import type { WhatsApp } from "./whatsapp.ts";

export type Trigger =
  | "stranded"
  | "cannot_complete_process"
  | "provider_availability_needed"
  | "towing_required"
  | "pricing_confirmation_needed"
  | "availability_confirmation_needed"
  | "delivery_confirmation_needed"
  | "location_unconfirmed"
  | "accident_reported"
  | "customer_dissatisfied"
  | "complaint"
  | "complaint_ohpel"
  | "agent_unsure"
  | "human_requested"
  | "ready_to_book"
  | "ready_to_purchase"
  | "quotation_requested"
  | "inspection_points_requested"
  | "no_slots"
  | "app_malfunction"
  | "login_problem"
  | "booking_not_appearing"
  | "provider_access_issue"
  | "payment_failure"
  | "refund_request"
  | "payment_dispute"
  | "fleet_enquiry"
  | "outside_knowledge_base"
  | "guardrail_double_block"
  | "agent_error"
  | "channel_failure"
  | "transcription_failed";

export interface MatchedRule {
  rule: EscalationRule & { triggers?: string[]; escalates?: boolean; also?: Owner[] };
  priority: Priority;
  owner: Owner;
}

/**
 * Resolve trigger + lead type against the matrix.
 *
 * Preference order: a rule that names the trigger AND the lead type, then a rule that names
 * the trigger, then the roadside P1 block, then the matrix defaults. Highest priority
 * (lowest number) wins among equals — a stranded customer must never be routed as a P3.
 */
export function matchRule(
  cfg: LoadedConfig,
  trigger: Trigger,
  leadType: LeadType | null,
): MatchedRule {
  const matrix = cfg.escalationMatrix as unknown as {
    rules: Array<
      EscalationRule & { triggers?: string[]; escalates?: boolean; also?: Owner[] }
    >;
    defaults: { owner: Owner; priority: Priority };
    roadside_p1_triggers?: { triggers: string[]; priority: Priority; owner: Owner };
  };

  const byTrigger = (matrix.rules ?? []).filter(
    (r) => r.escalates !== false && (r.triggers ?? []).includes(trigger),
  );
  const leadMatches = (r: { lead_types?: string[] }) =>
    !leadType || (r.lead_types ?? []).includes(leadType) || (r.lead_types ?? []).includes("*");

  const candidates = [
    ...byTrigger.filter((r) => leadType && (r.lead_types ?? []).includes(leadType)),
    ...byTrigger.filter(leadMatches),
    ...byTrigger,
  ];

  if (candidates.length) {
    const best = candidates.reduce((a, b) => (b.priority < a.priority ? b : a));
    return { rule: best, priority: best.priority, owner: best.owner };
  }

  // Roadside P1 block (KB §5 escalation list).
  const rp = matrix.roadside_p1_triggers;
  if (rp && rp.triggers.includes(trigger)) {
    return {
      rule: {
        id: "KB§5",
        situation: "Roadside escalation",
        lead_types: ["ROAD_SIDE_LEAD"],
        priority: rp.priority,
        owner: rp.owner,
        required_action:
          "Contact the customer directly and take over the roadside request. Never claim a " +
          "mechanic has been dispatched unless confirmed.",
      },
      priority: rp.priority,
      owner: rp.owner,
    };
  }

  // Standing-ownership rule for the lead type, if the matrix has one that escalates.
  const byLead = (matrix.rules ?? []).find(
    (r) => r.escalates !== false && leadType && (r.lead_types ?? []).includes(leadType),
  );
  if (byLead) return { rule: byLead, priority: byLead.priority, owner: byLead.owner };

  const d = matrix.defaults ?? { owner: "MC_ADMIN" as Owner, priority: 4 as Priority };
  return {
    rule: {
      id: "DEFAULT",
      situation: "Unclassified escalation",
      lead_types: ["*"],
      priority: d.priority,
      owner: d.owner,
      required_action: "Review the conversation and respond to the customer.",
    },
    priority: d.priority,
    owner: d.owner,
  };
}

export interface RaiseInput {
  conversationId: string;
  contactWaId: string;
  contactName: string | null;
  trigger: Trigger;
  leadType: LeadType | null;
  reason: string;
  summary: string;
  /** Extra lines for the admin notification — location, vehicle, problem. */
  facts?: Array<[string, string]>;
}

export interface RaiseResult {
  escalationId: string;
  priority: Priority;
  owner: Owner;
  ruleId: string;
  notified: boolean;
  notifyError: string | null;
  /**
   * The approved handoff wording — present ONLY when the escalation row was written AND the
   * admin notification succeeded. Null means: say nothing about a handoff.
   */
  customerMessage: string | null;
}

export class Escalator {
  constructor(
    private db: Db,
    private wa: WhatsApp,
    private cfg: LoadedConfig,
    private adminWaId: string | null,
  ) {}

  /** insert -> notify -> confirm. Never the reverse. */
  async raise(input: RaiseInput): Promise<RaiseResult> {
    const m = matchRule(this.cfg, input.trigger, input.leadType);

    // 1. INSERT — the durable record comes first. If this throws, nothing else happens and
    //    the customer is told nothing, which is the correct failure mode.
    const row = await this.db.insert<{ id: string }>("mc_escalations", {
      conversation_id: input.conversationId,
      rule_id: m.rule.id,
      priority: m.priority,
      owner: m.owner,
      reason: input.reason,
      required_action: m.rule.required_action,
      summary: input.summary,
    });

    await this.db.update("mc_conversations", eq("id", input.conversationId), {
      status: "escalated",
      assigned_owner: m.owner,
      lead_status: "Human Follow-Up Required",
      escalated_at: new Date().toISOString(),
    });

    // 2. NOTIFY.
    let notified = false;
    let notifyError: string | null = null;
    if (!this.adminWaId) {
      notifyError = "ADMIN_WHATSAPP_NUMBER is not set (pending.json -> escalation_contacts)";
    } else {
      try {
        await this.wa.sendText(this.adminWaId, this.notification(input, m));
        notified = true;
      } catch (e) {
        notifyError = e instanceof Error ? e.message : String(e);
      }
    }

    await this.db.update("mc_escalations", eq("id", row.id), {
      notified_at: notified ? new Date().toISOString() : null,
      notify_error: notifyError,
    });

    // 3. CONFIRM — only now, and only if the notification actually landed.
    const customerMessage = notified ? approvedMessage(this.cfg, "handoff_confirmation") : null;

    return {
      escalationId: row.id,
      priority: m.priority,
      owner: m.owner,
      ruleId: m.rule.id,
      notified,
      notifyError,
      customerMessage,
    };
  }

  /**
   * The admin notification. Everything Admin needs to take over without reading the thread —
   * KB §14 requires the customer not to have to start over.
   *
   * No timeframe is quoted anywhere: escalation hours and expected human response time are
   * unsupplied (pending.json), so every priority notifies immediately.
   */
  private notification(input: RaiseInput, m: MatchedRule): string {
    const prio = (this.cfg.escalationMatrix as unknown as {
      priorities?: Record<string, { label?: string }>;
    }).priorities?.[String(m.priority)]?.label ?? `P${m.priority}`;

    const lines = [
      `MECHANIC CONNECT — PRIORITY ${m.priority} (${prio})`,
      `Owner: ${m.owner}   Rule: ${m.rule.id}`,
      "",
      `Customer: ${input.contactName ?? "unknown"} (+${input.contactWaId})`,
      `Lead type: ${input.leadType ?? "unclassified"}`,
      `Situation: ${m.rule.situation}`,
      `Reason: ${input.reason}`,
    ];
    for (const [k, v] of input.facts ?? []) if (v) lines.push(`${k}: ${v}`);
    lines.push("", "Summary:", input.summary, "", `Required action: ${m.rule.required_action}`);
    lines.push(
      "",
      "Reply to the customer from the Business App on this number. Your first reply " +
        "automatically closes this escalation and keeps the AI silent on that thread.",
    );
    return lines.join("\n");
  }

  /**
   * Coexistence resolution (spec §9.3): Admin's own reply from the Business App arrives as a
   * Messaging Echo, and that is the resolution signal. No manual status button, no inbox tool.
   */
  async resolveFromHumanReply(conversationId: string, at = new Date()): Promise<number> {
    const rows = await this.db.update<{ id: string }>(
      "mc_escalations",
      `${eq("conversation_id", conversationId)}&resolved_at=is.null`,
      { resolved_at: at.toISOString(), resolved_by: "admin_business_app_echo" },
    );
    await this.db.update("mc_conversations", eq("id", conversationId), {
      status: "human_handling",
      human_replied_at: at.toISOString(),
    });
    return rows.length;
  }
}
