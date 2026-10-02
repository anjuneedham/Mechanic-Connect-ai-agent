/**
 * conversation.ts — thread state, window tracking, history assembly.
 *
 * Two independent windows matter (spec §7, hard gate §14.7):
 *
 *  - The 24-hour customer service window. Refreshed by every inbound customer message. While
 *    it is open, free-form text sends are allowed. Once it closes, only an approved template
 *    can reach the customer.
 *  - The 72-hour free entry-point window, opened by a click-to-WhatsApp ad conversation.
 *    Messages inside it are not billed, which is why entry_point is recorded per conversation
 *    and not inferred later.
 *
 * They overlap and are tracked separately: a CTWA conversation can be inside the free window
 * and outside the 24-hour window at the same time.
 */
import { Db, eq } from "./db.ts";
import { refFromText, resolveSource } from "./classify.ts";
import type {
  CampaignTag,
  Contact,
  Conversation,
  InboundMessage,
  LeadStatus,
  LeadType,
} from "./types.ts";

export const SERVICE_WINDOW_MS = 24 * 60 * 60 * 1000;
export const ENTRY_POINT_WINDOW_MS = 72 * 60 * 60 * 1000;

/**
 * How long the agent stays silent after an escalation with no human reply (spec §9.3).
 * A bot talking over a human handling a stranded customer is the worst failure mode this
 * system has, so the default is to stay quiet and let the silence be the failure mode.
 */
export const HUMAN_SILENCE_MS = 24 * 60 * 60 * 1000;

export interface Thread {
  contact: Contact;
  conversation: Conversation;
  isNewConversation: boolean;
}

const iso = (ms: number) => new Date(ms).toISOString();

export function windowOpen(conv: Conversation, now = Date.now()): boolean {
  return !!conv.window_expires_at && Date.parse(conv.window_expires_at) > now;
}

export function entryWindowOpen(conv: Conversation, now = Date.now()): boolean {
  return !!conv.entry_window_expires_at && Date.parse(conv.entry_window_expires_at) > now;
}

/** Which WhatsApp pricing bucket an outbound message falls into. */
export function billableCategory(
  conv: Conversation,
  kind: "free_form" | "template",
  now = Date.now(),
): "service" | "marketing" | "free_entry_point" | "free" {
  if (entryWindowOpen(conv, now)) return "free_entry_point";
  if (kind === "template") return "marketing";
  return windowOpen(conv, now) ? "service" : "free";
}

/**
 * The agent must stay silent when a human holds the thread: after an escalation, until Admin
 * replies (coexistence echo flips human_replied_at) or HUMAN_SILENCE_MS passes.
 */
export function agentShouldStaySilent(conv: Conversation, now = Date.now()): boolean {
  if (conv.status === "closed") return false;
  if (!conv.escalated_at) return false;
  if (conv.human_replied_at) {
    // A human has spoken. They own the thread until it is explicitly closed.
    return conv.status !== "open";
  }
  return now - Date.parse(conv.escalated_at) < HUMAN_SILENCE_MS;
}

export class Conversations {
  /**
   * `slug` scopes every lookup. Without it, the same customer messaging two different
   * clients on this deployment would share one contact row and one conversation history —
   * one client's customer reading another client's thread.
   */
  constructor(private db: Db, private slug: string) {}

  /** Get or create the contact and the open conversation for an inbound message. */
  async open(msg: InboundMessage): Promise<Thread> {
    const now = Date.now();

    let contact = await this.db.selectOne<Contact>(
      "mc_contacts",
      `select=id,client_slug,wa_id,name,phone,parish,opted_out&${eq("wa_id", msg.waId)}` +
        `&${eq("client_slug", this.slug)}`,
    );
    if (!contact) {
      contact = await this.db.insert<Contact>("mc_contacts", {
        client_slug: this.slug,
        wa_id: msg.waId,
        name: msg.profileName,
        phone: msg.waId,
        first_seen: iso(now),
        last_seen: iso(now),
      });
    } else {
      const patch: Record<string, unknown> = { last_seen: iso(now) };
      if (!contact.name && msg.profileName) patch.name = msg.profileName;
      await this.db.update("mc_contacts", eq("id", contact.id), patch);
      if (patch.name) contact.name = msg.profileName;
    }

    let conv = await this.db.selectOne<Conversation>(
      "mc_conversations",
      `select=*&${eq("contact_id", contact.id)}&status=neq.closed&order=created_at.desc`,
    );

    let isNew = false;
    if (!conv) {
      isNew = true;
      const src = resolveSource(msg.referral, refFromText(msg.text));
      conv = await this.db.insert<Conversation>("mc_conversations", {
        client_slug: this.slug,
        contact_id: contact.id,
        status: "open",
        entry_point: src.entryPoint,
        entry_window_expires_at: src.entryPoint === "ctwa"
          ? iso(now + ENTRY_POINT_WINDOW_MS)
          : null,
        ctwa_clid: src.ctwaClid,
        source: src.source,
        source_detail: src.detail,
        campaign_tag: src.campaignTag,
        window_expires_at: iso(now + SERVICE_WINDOW_MS),
        last_inbound_at: iso(now),
      });
    } else {
      // A returning customer clicking a fresh ad re-opens the free entry-point window.
      const patch: Record<string, unknown> = {
        window_expires_at: iso(now + SERVICE_WINDOW_MS),
        last_inbound_at: iso(now),
      };
      if (msg.referral && Object.keys(msg.referral).length > 0) {
        const src = resolveSource(msg.referral, null);
        patch.entry_point = "ctwa";
        patch.entry_window_expires_at = iso(now + ENTRY_POINT_WINDOW_MS);
        patch.ctwa_clid = src.ctwaClid;
        if (src.campaignTag) patch.campaign_tag = src.campaignTag;
        patch.source = src.source;
        patch.source_detail = src.detail;
      }
      const [updated] = await this.db.update<Conversation>(
        "mc_conversations",
        eq("id", conv.id),
        patch,
      );
      conv = updated ?? { ...conv, ...patch } as Conversation;
    }

    return { contact, conversation: conv, isNewConversation: isNew };
  }

  /** Find the open conversation for a wa_id without creating one (echo handling). */
  async find(waId: string): Promise<Thread | null> {
    const contact = await this.db.selectOne<Contact>(
      "mc_contacts",
      `select=id,client_slug,wa_id,name,phone,parish,opted_out&${eq("wa_id", waId)}` +
        `&${eq("client_slug", this.slug)}`,
    );
    if (!contact) return null;
    const conv = await this.db.selectOne<Conversation>(
      "mc_conversations",
      `select=*&${eq("contact_id", contact.id)}&status=neq.closed&order=created_at.desc`,
    );
    return conv ? { contact, conversation: conv, isNewConversation: false } : null;
  }

  async patch(conversationId: string, patch: Record<string, unknown>): Promise<void> {
    await this.db.update("mc_conversations", eq("id", conversationId), patch);
  }

  async setLead(
    conversationId: string,
    leadType: LeadType | null,
    leadStatus?: LeadStatus,
    campaignTag?: CampaignTag | null,
  ): Promise<void> {
    const patch: Record<string, unknown> = {};
    if (leadType) patch.lead_type = leadType;
    if (leadStatus) patch.lead_status = leadStatus;
    if (campaignTag) patch.campaign_tag = campaignTag;
    if (Object.keys(patch).length) await this.patch(conversationId, patch);
  }

  /**
   * Message history for the model, oldest first.
   *
   * Capped: prompt caching makes the KB cheap but history is not cached, and a 200-turn
   * roadside thread would blow the budget for no benefit. Voice notes contribute their
   * transcript, so the model never sees "[audio]".
   */
  async history(
    conversationId: string,
    limit = 30,
  ): Promise<Array<{ role: "user" | "assistant"; content: string }>> {
    const rows = await this.db.select<{
      direction: "inbound" | "outbound" | "echo";
      body: string | null;
      transcript: string | null;
      msg_type: string | null;
    }>(
      "mc_messages",
      `select=direction,body,transcript,msg_type&${eq("conversation_id", conversationId)}` +
        `&order=created_at.desc&limit=${limit}`,
    );

    const out: Array<{ role: "user" | "assistant"; content: string }> = [];
    for (const r of rows.reverse()) {
      const text = r.transcript ?? r.body;
      if (!text || !text.trim()) continue;
      // An echo is a human agent's message on this thread. It is part of the record the model
      // must not contradict, so it reads as an assistant turn.
      out.push({ role: r.direction === "inbound" ? "user" : "assistant", content: text });
    }
    return collapse(out);
  }
}

/** The Messages API rejects consecutive turns with the same role. */
export function collapse(
  msgs: Array<{ role: "user" | "assistant"; content: string }>,
): Array<{ role: "user" | "assistant"; content: string }> {
  const out: Array<{ role: "user" | "assistant"; content: string }> = [];
  for (const m of msgs) {
    const last = out[out.length - 1];
    if (last && last.role === m.role) last.content += `\n${m.content}`;
    else out.push({ ...m });
  }
  // A conversation must open on a user turn.
  while (out.length && out[0].role === "assistant") out.shift();
  return out;
}
