#!/usr/bin/env -S deno run --allow-read --allow-env
/**
 * readiness.ts — prints the outstanding go-live blockers (spec §11).
 *
 * This is the artefact that gets sent to the client to unblock launch. It reads the live
 * config, so it tells the truth about the deployment rather than about the repo.
 *
 *   deno task readiness              # human-readable checklist
 *   deno task readiness --json       # machine-readable, for CI
 *   deno task readiness --markdown   # paste straight into an email
 */
import {
  bundledConfig,
  isOutstanding,
  knownSlugs,
  type PendingItem,
} from "../supabase/functions/whatsapp-agent/config.ts";
import { hoursKnown, promoState } from "../supabase/functions/whatsapp-agent/hours.ts";

const args = new Set(Deno.args);
const slugArg = Deno.args.indexOf("--client");
const slug = slugArg >= 0 ? Deno.args[slugArg + 1] : knownSlugs()[0];
const cfg = bundledConfig(slug);

const outstanding = cfg.pending.items.filter(isOutstanding);
const done = cfg.pending.items.filter((i) => !isOutstanding(i));

// Nulls in approved-facts are the same blockers seen from the other side; report the drift
// so a value supplied in one place but not the other cannot hide.
const factNulls = Object.entries(cfg.approvedFacts)
  .filter(([k, v]) => !k.startsWith("$") && (v === null || (Array.isArray(v) && !v.length)))
  .map(([k]) => k);

const unapprovedWording = Object.entries(
  cfg.approvedMessages as Record<string, { approved?: boolean; text?: unknown }>,
)
  .filter(([k, v]) => !k.startsWith("$") && v && typeof v === "object" && v.approved === false)
  .map(([k]) => k);

const templates = (cfg.approvedMessages as Record<string, unknown>).templates as
  | Record<string, { name?: string | null; approved?: boolean }>
  | undefined;
const templatesMissingNames = Object.entries(templates ?? {})
  .filter(([k, v]) => !k.startsWith("$") && v && typeof v === "object" && !v.name)
  .map(([k]) => k);

const env = (n: string) => Deno.env.get(n) ?? "";
const suffix = slug.toUpperCase().replace(/[^A-Z0-9]+/g, "_");
/** A per-client variable satisfies the shared one. */
const envSet = (n: string) => !!(env(n) || env(`${n}_${suffix}`));

const envBlockers = [
  ["ANTHROPIC_API_KEY", "Anthropic API key, billed to the client"],
  ["SUPABASE_URL", "Supabase project URL"],
  ["SUPABASE_SERVICE_ROLE_KEY", "Supabase service-role key"],
  ["WHATSAPP_PHONE_NUMBER_ID", "Cloud API phone number id for this client's number"],
  ["WHATSAPP_ACCESS_TOKEN", "Cloud API access token"],
  ["WHATSAPP_APP_SECRET", "Meta app secret — without it every webhook is rejected"],
  ["WHATSAPP_VERIFY_TOKEN", "Webhook verify token"],
].filter(([n]) => !envSet(n as string)).map(([n, d]) => `${n} — ${d}`);

// Handoff destination may come from client.json instead of env.
if (!cfg.client.handoff?.whatsapp && !envSet("ADMIN_WHATSAPP_NUMBER")) {
  envBlockers.push(
    "handoff.whatsapp — set it in client.json (or ADMIN_WHATSAPP_NUMBER). Until it is set, " +
      "every handoff notification fails and the customer is told nothing about a handoff.",
  );
}

// Voice is optional, so these are notices rather than blockers.
const voiceNotes: string[] = [];
if (!envSet("STT_API_KEY") && !envSet("OPENAI_API_KEY")) {
  voiceNotes.push(
    "STT_API_KEY / OPENAI_API_KEY is not set — inbound voice notes get the approved " +
      '"please type it" reply instead of being transcribed.',
  );
}
if (cfg.client.voice?.reply_with_voice) {
  if (!cfg.client.voice.voice_id && !envSet("ELEVENLABS_VOICE_ID")) {
    voiceNotes.push("voice.reply_with_voice is ON but no voice_id is set — replies stay text.");
  }
  if (!envSet("ELEVENLABS_API_KEY")) {
    voiceNotes.push("voice.reply_with_voice is ON but ELEVENLABS_API_KEY is not set.");
  }
} else {
  voiceNotes.push("Outbound voice replies are OFF for this client (the default).");
}
if (!hoursKnown(cfg.client)) {
  voiceNotes.push(
    "business_hours is empty — the agent will not state hours, will not say whether the team " +
      "is open, and will give no response timeframe.",
  );
}
if (promoState(cfg.client) === "expired") {
  voiceNotes.push("The inspection promotion has ENDED — guardrail G1 now blocks J$1,500.");
} else if (promoState(cfg.client) === "no_end_date") {
  voiceNotes.push("No promo end date set — J$1,500 will be quoted indefinitely.");
}

if (args.has("--json")) {
  console.log(JSON.stringify(
    {
      ready: outstanding.length === 0 && envBlockers.length === 0,
      kb_version: kbVersion(cfg.knowledgeBase),
      kb_is_placeholder: cfg.kbIsPlaceholder,
      outstanding: outstanding.map(brief),
      supplied: done.map((i) => i.id),
      approved_facts_null: factNulls,
      unapproved_wording: unapprovedWording,
      templates_missing_meta_names: templatesMissingNames,
      env_missing: envBlockers,
      voice_notes: voiceNotes,
      client: cfg.client.name,
    },
    null,
    2,
  ));
  Deno.exit(outstanding.length === 0 && envBlockers.length === 0 ? 0 : 1);
}

const bullet = args.has("--markdown") ? "- [ ]" : "  ☐";
const tick = args.has("--markdown") ? "- [x]" : "  ☑";
const h = (
  s: string,
) => (args.has("--markdown") ? `\n## ${s}\n` : `\n${s}\n${"-".repeat(s.length)}`);

console.log(
  args.has("--markdown")
    ? `# ${cfg.client.name} — AI agent launch readiness`
    : `${cfg.client.name.toUpperCase()} — AI AGENT LAUNCH READINESS`,
);
console.log(
  `\nGenerated ${new Date().toISOString()}   ·   client ${slug}   ·   ` +
    `KB version ${kbVersion(cfg.knowledgeBase)}`,
);
if (cfg.kbIsPlaceholder) {
  console.log(
    "\n*** config/knowledge-base.md is still the build placeholder. The agent will refuse to " +
      "generate. ***",
  );
}

console.log(h(`Outstanding — ${outstanding.length} of ${cfg.pending.items.length}`));
if (!outstanding.length) console.log("  Nothing outstanding.");
for (const i of outstanding) {
  console.log(`${bullet} ${i.label}`);
  if (i.owner) console.log(`      owner: ${i.owner}`);
  if (i.target) console.log(`      goes in: ${i.target}`);
  for (const b of i.blocks ?? []) console.log(`      blocks: ${b}`);
  if (i.notes) console.log(`      note: ${i.notes}`);
  console.log("");
}

if (done.length) {
  console.log(h(`Supplied — ${done.length}`));
  for (const i of done) console.log(`${tick} ${i.label}`);
}

if (envBlockers.length) {
  console.log(h("Environment variables not set in this shell"));
  console.log("  (Checked locally. Set on the deployed function via `supabase secrets set`.)\n");
  for (const e of envBlockers) console.log(`${bullet} ${e}`);
}

if (unapprovedWording.length) {
  console.log(h("Customer-facing wording not lifted from the KB — needs a read-through"));
  for (const k of unapprovedWording) console.log(`${bullet} approved-messages.${k}`);
}

if (templatesMissingNames.length) {
  console.log(h("Meta template names still unset — out-of-window follow-ups cannot send"));
  for (const k of templatesMissingNames) {
    console.log(`${bullet} templates.${k} — submit to Meta, then set .name to the approved name`);
  }
}

if (voiceNotes.length) {
  console.log(h("Voice and scheduling notices (not launch blockers)"));
  for (const n of voiceNotes) console.log(`  · ${n}`);
}

console.log(
  `\n${outstanding.length === 0 && envBlockers.length === 0 ? "READY" : "NOT READY"} — ` +
    `${outstanding.length} config blocker(s), ${envBlockers.length} environment blocker(s).\n`,
);

Deno.exit(outstanding.length === 0 && envBlockers.length === 0 ? 0 : 1);

function brief(i: PendingItem) {
  return { id: i.id, label: i.label, target: i.target, blocks: i.blocks };
}

function kbVersion(kb: string): string {
  return kb.match(/kb-version:\s*([0-9a-zA-Z.\-]+)/)?.[1] ?? "unknown";
}
