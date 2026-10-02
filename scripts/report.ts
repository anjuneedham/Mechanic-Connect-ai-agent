#!/usr/bin/env -S deno run --allow-net --allow-env --allow-read
/**
 * report.ts — the KB §20 metric set for any date range (spec §13).
 *
 *   deno task report                          # last 30 days
 *   deno task report -- --from 2026-09-01 --to 2026-09-30
 *   deno task report -- --json
 *
 * Booking and revenue figures are populated ONLY from client-confirmed data. The agent never
 * infers a completed transaction, so 'Booking Confirmed' and 'Converted' can only have been
 * set by a human — that is enforced in index.ts (applyTool refuses both statuses).
 *
 * Three lines the KB does not ask for but the campaign owner needs: cost per conversation,
 * billable messages sent, and guardrail blocks by rule. The first two defend the budget line;
 * the third proves the safety layer is working.
 */
import { Db } from "../supabase/functions/whatsapp-agent/db.ts";

const flag = (name: string): string | null => {
  const i = Deno.args.indexOf(`--${name}`);
  return i >= 0 ? Deno.args[i + 1] ?? null : null;
};
const has = (name: string) => Deno.args.includes(`--${name}`);

const to = flag("to") ?? new Date().toISOString().slice(0, 10);
const from = flag("from") ??
  new Date(Date.parse(to) - 29 * 86400_000).toISOString().slice(0, 10);

// Stored UTC; business time is America/Jamaica (UTC-05:00, no DST). Convert at the edge.
const JA_OFFSET = "-05:00";
const fromTs = `${from}T00:00:00${JA_OFFSET}`;
const toTs = `${to}T23:59:59${JA_OFFSET}`;

const client = flag("client");
const db = new Db();
const range = (col: string) => `${col}=gte.${fromTs}&${col}=lte.${toTs}`;
/** Conversations are per client; everything else inherits scope through them. */
const clientFilter = client ? `&client_slug=eq.${encodeURIComponent(client)}` : "";

const conversations = await db.select<{
  id: string;
  lead_type: string | null;
  lead_status: string;
  campaign_tag: string | null;
  source: string;
  entry_point: string;
  escalated_at: string | null;
  last_inbound_at: string | null;
  last_outbound_at: string | null;
  follow_ups_sent: number;
}>(
  "mc_conversations",
  `select=id,lead_type,lead_status,campaign_tag,source,entry_point,escalated_at,` +
    `last_inbound_at,last_outbound_at,follow_ups_sent&${range("created_at")}${clientFilter}`,
);

const ids = new Set(conversations.map((c) => c.id));

const allMessages = await db.select<{
  conversation_id: string;
  direction: string;
  body: string | null;
  transcript: string | null;
  billable_category: string | null;
  cost_usd: string | number;
  tokens_in: number;
  tokens_out: number;
  cached_tokens: number;
  msg_type: string | null;
  audio_seconds: number | null;
  stt_cost_usd: string | number | null;
  tts_characters: number | null;
  tts_cost_usd: string | number | null;
}>(
  "mc_messages",
  `select=conversation_id,direction,body,transcript,billable_category,cost_usd,tokens_in,` +
    `tokens_out,cached_tokens,msg_type,audio_seconds,stt_cost_usd,tts_characters,tts_cost_usd` +
    `&${range("created_at")}`,
);

const allEscalations = await db.select<{
  conversation_id: string;
  priority: number;
  owner: string;
  resolved_at: string | null;
  notified_at: string | null;
}>(
  "mc_escalations",
  `select=conversation_id,priority,owner,resolved_at,notified_at&${range("created_at")}`,
);

const allGuardrails = await db.select<
  { rule_id: string; action_taken: string; conversation_id: string }
>(
  "mc_guardrail_events",
  `select=rule_id,action_taken,conversation_id&${range("created_at")}`,
);

const allLeads = await db.select<
  { conversation_id: string; lead_type: string; completeness: number }
>(
  "mc_leads",
  `select=conversation_id,lead_type,completeness&${range("created_at")}`,
);

// Messages, escalations, guardrail events and leads carry no client_slug of their own — they
// are scoped by the conversation they belong to, which is already filtered above.
const mine = <T extends { conversation_id: string }>(rows: T[]): T[] =>
  client ? rows.filter((r) => ids.has(r.conversation_id)) : rows;

const messages = mine(allMessages);
const escalations = mine(allEscalations);
const guardrails = mine(allGuardrails);
const leads = mine(allLeads);

// ---------------------------------------------------------------- aggregate

const num = (v: string | number) => (typeof v === "number" ? v : Number(v) || 0);
const count = <T>(rows: T[], key: (r: T) => string | null) => {
  const out: Record<string, number> = {};
  for (const r of rows) {
    const k = key(r);
    if (k === null) continue;
    out[k] = (out[k] ?? 0) + 1;
  }
  return out;
};

const QUALIFIED = new Set([
  "Qualified",
  "Booking Started",
  "Booking Confirmed",
  "Awaiting Customer",
  "Human Follow-Up Required",
  "Converted",
]);

const totalConversations = conversations.length;
const qualified = conversations.filter((c) => QUALIFIED.has(c.lead_status));
const handoffs = conversations.filter((c) => c.escalated_at !== null);
// Client-confirmed only. A human sets these; the agent cannot.
const bookingsConfirmed = conversations.filter((c) => c.lead_status === "Booking Confirmed");
const converted = conversations.filter((c) => c.lead_status === "Converted");

/**
 * Abandoned: the customer's last action was inbound and nothing came back, or the agent
 * spoke last and the customer never returned, with no qualified outcome.
 */
const abandoned = conversations.filter((c) =>
  !QUALIFIED.has(c.lead_status) && c.lead_status !== "Closed/Lost" && !c.escalated_at
);

const modelCost = messages.reduce((s, m) => s + num(m.cost_usd), 0);
const billableMessages = messages.filter(
  (m) =>
    m.direction === "outbound" &&
    m.billable_category !== null &&
    m.billable_category !== "free" &&
    m.billable_category !== "free_entry_point",
).length;
const outboundMessages = messages.filter((m) => m.direction === "outbound").length;
const tokensIn = messages.reduce((s, m) => s + (m.tokens_in ?? 0), 0);
const cachedTokens = messages.reduce((s, m) => s + (m.cached_tokens ?? 0), 0);
const cacheHit = tokensIn + cachedTokens > 0 ? cachedTokens / (tokensIn + cachedTokens) : 0;

/** Most common questions — first inbound line per conversation, normalised and grouped. */
const firstInbound = new Map<string, string>();
for (const m of messages) {
  if (m.direction !== "inbound" || !ids.has(m.conversation_id)) continue;
  if (firstInbound.has(m.conversation_id)) continue;
  const t = (m.transcript ?? m.body ?? "").trim();
  if (t) firstInbound.set(m.conversation_id, t);
}
const themes = count([...firstInbound.values()], theme);

const report = {
  range: { from, to, timezone: "America/Jamaica" },
  kb_20_metrics: {
    total_conversations: totalConversations,
    qualified_leads: qualified.length,
    qualified_leads_by_type: count(qualified, (c) => c.lead_type),
    leads_by_campaign_tag: count(conversations, (c) => c.campaign_tag),
    leads_by_source: count(conversations, (c) => c.source),
    human_handoffs: handoffs.length,
    handoffs_by_priority: count(escalations, (e) => `P${e.priority}`),
    handoffs_by_owner: count(escalations, (e) => e.owner),
    bookings_confirmed_client_confirmed: bookingsConfirmed.length,
    completed_transactions_client_confirmed: converted.length,
    lead_to_booking_conversion: pct(bookingsConfirmed.length, qualified.length),
    ai_to_human_conversion: pct(handoffs.length, totalConversations),
    most_common_questions: top(themes, 10),
    abandoned_conversations: abandoned.length,
    attributable_revenue_usd: null,
    attributable_revenue_note:
      "Populated only from client-confirmed revenue. The agent never infers a completed " +
      "transaction, so this stays null until the client supplies confirmed figures.",
  },
  operational: {
    cost_per_conversation_usd: totalConversations ? round(modelCost / totalConversations, 6) : 0,
    total_cost_usd: round(modelCost, 4),
    billable_messages_sent: billableMessages,
    outbound_messages_total: outboundMessages,
    prompt_cache_hit_rate: round(cacheHit, 3),
    guardrail_blocks_by_rule: count(guardrails, (g) => g.rule_id),
    guardrail_actions: count(guardrails, (g) => g.action_taken),
    escalations_notified: escalations.filter((e) => e.notified_at).length,
    escalations_notification_failed: escalations.filter((e) => !e.notified_at).length,
    escalations_unresolved: escalations.filter((e) => !e.resolved_at).length,
    follow_ups_sent: conversations.reduce((s, c) => s + (c.follow_ups_sent ?? 0), 0),
    voice_notes_received: messages.filter(
      (m) => m.direction === "inbound" && m.transcript !== null,
    ).length,
    voice_replies_sent: messages.filter((m) => (m.msg_type ?? "").endsWith(":voice")).length,
    audio_minutes_transcribed: round(
      messages.reduce((s, m) => s + (m.audio_seconds ?? 0), 0) / 60,
      2,
    ),
    transcription_cost_usd: round(messages.reduce((s, m) => s + num(m.stt_cost_usd ?? 0), 0), 4),
    tts_characters: messages.reduce((s, m) => s + (m.tts_characters ?? 0), 0),
    tts_cost_usd: round(messages.reduce((s, m) => s + num(m.tts_cost_usd ?? 0), 0), 4),
    lead_completeness_avg: leads.length
      ? round(leads.reduce((s, l) => s + (l.completeness ?? 0), 0) / leads.length, 2)
      : 0,
  },
};

if (has("json")) {
  console.log(JSON.stringify(report, null, 2));
  Deno.exit(0);
}

// ---------------------------------------------------------------- print

const line = (label: string, value: unknown) =>
  console.log(`  ${label.padEnd(46, ".")} ${fmt(value)}`);

console.log(`\nMECHANIC CONNECT — AI PERFORMANCE REPORT`);
console.log(`${from} to ${to}  (America/Jamaica)${client ? `  ·  client ${client}` : ""}\n`);

console.log("KB §20 SUCCESS METRICS");
line("Total AI conversations", report.kb_20_metrics.total_conversations);
line("Qualified leads", report.kb_20_metrics.qualified_leads);
for (const [k, v] of Object.entries(report.kb_20_metrics.qualified_leads_by_type)) {
  line(`  ${k}`, v);
}
line("Human handoffs", report.kb_20_metrics.human_handoffs);
for (const [k, v] of Object.entries(report.kb_20_metrics.handoffs_by_priority)) line(`  ${k}`, v);
line(
  "Bookings confirmed (client-confirmed)",
  report.kb_20_metrics.bookings_confirmed_client_confirmed,
);
line(
  "Completed transactions (client-confirmed)",
  report.kb_20_metrics.completed_transactions_client_confirmed,
);
line("Lead-to-booking conversion", report.kb_20_metrics.lead_to_booking_conversion);
line("AI-to-human conversion", report.kb_20_metrics.ai_to_human_conversion);
line("Abandoned conversations", report.kb_20_metrics.abandoned_conversations);
line("Attributable revenue", "client-confirmed data only — none supplied");

console.log("\nLEADS BY SOURCE");
for (const [k, v] of Object.entries(report.kb_20_metrics.leads_by_source)) line(k, v);

console.log("\nLEADS BY CAMPAIGN TAG");
const tags = Object.entries(report.kb_20_metrics.leads_by_campaign_tag);
if (!tags.length) console.log("  (none tagged)");
for (const [k, v] of tags) line(k, v);

console.log("\nMOST COMMON OPENING QUESTIONS");
if (!report.kb_20_metrics.most_common_questions.length) console.log("  (none)");
for (const [k, v] of report.kb_20_metrics.most_common_questions) line(k, v);

console.log("\nOPERATIONAL");
line("Cost per conversation (USD)", report.operational.cost_per_conversation_usd);
line("Total cost (USD)", report.operational.total_cost_usd);
line("Billable messages sent", report.operational.billable_messages_sent);
line("Outbound messages total", report.operational.outbound_messages_total);
line("Prompt cache hit rate", report.operational.prompt_cache_hit_rate);
line("Follow-ups sent", report.operational.follow_ups_sent);
line("Voice notes received", report.operational.voice_notes_received);
line("Voice replies sent", report.operational.voice_replies_sent);
line("Audio minutes transcribed", report.operational.audio_minutes_transcribed);
line("Transcription cost (USD)", report.operational.transcription_cost_usd);
line("TTS characters", report.operational.tts_characters);
line("TTS cost (USD, estimated)", report.operational.tts_cost_usd);
line("Avg lead completeness", report.operational.lead_completeness_avg);
line("Escalations notified", report.operational.escalations_notified);
line("Escalations where notification FAILED", report.operational.escalations_notification_failed);
line("Escalations unresolved", report.operational.escalations_unresolved);

console.log("\nGUARDRAIL BLOCKS BY RULE");
const g = Object.entries(report.operational.guardrail_blocks_by_rule);
if (!g.length) console.log("  (none — no draft was blocked in this period)");
for (const [k, v] of g.sort()) line(k, v);
console.log("");

// ---------------------------------------------------------------- helpers

function pct(n: number, d: number): string {
  return d === 0 ? "n/a" : `${((n / d) * 100).toFixed(1)}%`;
}
function round(n: number, dp: number): number {
  const f = 10 ** dp;
  return Math.round(n * f) / f;
}
function top(o: Record<string, number>, n: number): Array<[string, number]> {
  return Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n);
}
function fmt(v: unknown): string {
  return typeof v === "number" ? String(v) : String(v);
}

/** Coarse grouping of opening messages, so the list is readable rather than 400 uniques. */
function theme(text: string): string {
  const t = text.toLowerCase();
  const buckets: Array<[RegExp, string]> = [
    [/strand|broke\s?down|won'?t start|dead|flat|tow|stuck|roadside/, "Roadside / stranded"],
    [/inspect|15[\s-]?point/, "15-point inspection"],
    [/part|spare/, "Parts request"],
    [/price|cost|how much|quote/, "Pricing question"],
    [/mechanic|agent|join|apply|work/, "Provider recruitment"],
    [/garage|workshop|commission/, "Garage partnership"],
    [/apprentice|learn|train/, "Apprenticeship"],
    [/app|login|log in|password|download|error/, "App support"],
    [/oh[\s-]?pel/, "OH-PEL enquiry"],
    [/service|repair|fix|diagnos/, "Service / repair"],
    [/hours|open|location|address|where/, "Hours / location"],
  ];
  for (const [re, label] of buckets) if (re.test(t)) return label;
  return "Other / general";
}
