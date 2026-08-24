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
  type PendingItem,
} from "../supabase/functions/whatsapp-agent/config.ts";

const args = new Set(Deno.args);
const cfg = bundledConfig();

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
const envBlockers = [
  ["ANTHROPIC_API_KEY", "Anthropic API key, billed to the client (spec §0.2)"],
  ["SUPABASE_URL", "Supabase project URL"],
  ["SUPABASE_SERVICE_ROLE_KEY", "Supabase service-role key"],
  ["WHATSAPP_PHONE_NUMBER_ID", "Cloud API phone number id for the new dedicated number"],
  ["WHATSAPP_ACCESS_TOKEN", "Cloud API access token"],
  ["WHATSAPP_APP_SECRET", "Meta app secret — without it every webhook is rejected"],
  ["WHATSAPP_VERIFY_TOKEN", "Webhook verify token"],
  ["ADMIN_WHATSAPP_NUMBER", "Admin's WhatsApp number for escalation notifications"],
].filter(([n]) => !env(n as string)).map(([n, d]) => `${n} — ${d}`);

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
    ? "# Mechanic Connect AI agent — launch readiness"
    : "MECHANIC CONNECT AI AGENT — LAUNCH READINESS",
);
console.log(
  `\nGenerated ${new Date().toISOString()}   ·   KB version ${kbVersion(cfg.knowledgeBase)}`,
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
