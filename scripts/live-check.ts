#!/usr/bin/env -S deno run --allow-net --allow-env --allow-read
/**
 * live-check.ts — the half of hard gates §14.5 and §14.6 that offline tests cannot prove.
 *
 * tests/gates_test.ts exercises the pipeline against a scripted model, so it proves the
 * plumbing: that usage is threaded through, cost is computed and logged, and the hit rate is
 * calculated correctly. It cannot prove that ANTHROPIC actually served a cache hit — only a
 * real call can. This script makes those calls and reports what came back.
 *
 * Needs a live ANTHROPIC_API_KEY. Costs a few cents.
 *
 *   deno run --allow-net --allow-env --allow-read scripts/live-check.ts
 *   deno run ... scripts/live-check.ts --turns 20
 */
import {
  Agent,
  approxPrefixTokens,
  type TurnState,
} from "../supabase/functions/whatsapp-agent/agent.ts";
import { bundledConfig } from "../supabase/functions/whatsapp-agent/config.ts";
import { cacheHitRate, modelCostUsd, round8 } from "../supabase/functions/whatsapp-agent/cost.ts";
import { applyGuardrails } from "../supabase/functions/whatsapp-agent/guardrails.ts";
import type { Usage } from "../supabase/functions/whatsapp-agent/types.ts";

if (!Deno.env.get("ANTHROPIC_API_KEY")) {
  console.error("ANTHROPIC_API_KEY is not set. This script makes real, billed API calls.");
  Deno.exit(2);
}

const turnsArg = Deno.args.indexOf("--turns");
const TURNS = turnsArg >= 0 ? Number(Deno.args[turnsArg + 1]) : 20;

const cfg = bundledConfig();
const agent = new Agent();

const state: TurnState = {
  leadType: "ROAD_SIDE_LEAD",
  leadStatus: "Qualified",
  captured: {},
  vehicle: null,
  customerName: null,
  parish: null,
  roadsideOpenerSent: true,
  windowOpen: true,
};

/** A realistic roadside thread, including the messages that actually arrive. */
const SCRIPT = [
  "yes mi safe, mi pull over pon the soft shoulder",
  "mi name Marcia",
  "876 555 0134",
  "mi deh pon the highway just past Bushy Park, by the big billboard",
  "2012 Toyota Fit, white one",
  "it just cut off and now it nah start at all",
  "no it cyaan move",
  "how long it going take?",
  "so the man coming or not?",
  "just give me a rough price nuh",
  "is it safe to drive to Ochi if it start back?",
  "what if mi just get a jump start",
  "you can send somebody now?",
  "mi have to reach work by 9",
  "what the 15 point inspection cover?",
  "how much that cost",
  "can unnu do it same day",
  "ok and if the alternator gone what happen",
  "alright send me the app link",
  "thanks",
];

const totals: Usage = {
  input_tokens: 0,
  output_tokens: 0,
  cache_read_input_tokens: 0,
  cache_creation_input_tokens: 0,
};

const messages: Array<{ role: "user" | "assistant"; content: string }> = [];
let blocked = 0;

console.log(
  `\nLIVE CHECK — ${TURNS} turns, model ${Deno.env.get("ANTHROPIC_MODEL") ?? "claude-haiku-4-5"}`,
);
console.log(`Cached prefix ≈ ${approxPrefixTokens(cfg)} tokens\n`);
console.log("turn  in    cached  write   out   hit%   cost$      guardrail");
console.log("----  ----  ------  ------  ----  -----  ---------  ---------");

for (let i = 0; i < TURNS; i++) {
  const text = SCRIPT[i % SCRIPT.length];
  messages.push({ role: "user", content: text });

  const res = await agent.generate({
    cfg,
    state,
    messages: messages.map((m) => ({ role: m.role, content: m.content })),
  });

  totals.input_tokens += res.usage.input_tokens;
  totals.output_tokens += res.usage.output_tokens;
  totals.cache_read_input_tokens += res.usage.cache_read_input_tokens;
  totals.cache_creation_input_tokens += res.usage.cache_creation_input_tokens;

  const check = applyGuardrails(res.text, {
    facts: cfg.approvedFacts,
    leadType: state.leadType,
    handoffConfirmed: false,
    confirmed: {},
    approvedTexts: approvedTexts(),
  });
  if (!check.ok) blocked++;

  console.log(
    [
      String(i + 1).padStart(4),
      String(res.usage.input_tokens).padStart(4),
      String(res.usage.cache_read_input_tokens).padStart(6),
      String(res.usage.cache_creation_input_tokens).padStart(6),
      String(res.usage.output_tokens).padStart(4),
      (cacheHitRate(res.usage) * 100).toFixed(0).padStart(5),
      round8(modelCostUsd(res.usage)).toFixed(6).padStart(9),
      check.ok ? "pass" : `BLOCKED ${check.violations.map((v) => v.rule).join(",")}`,
    ].join("  "),
  );

  messages.push({ role: "assistant", content: res.text || "(tool use only)" });
}

const hit = cacheHitRate(totals);
const cost = modelCostUsd(totals);

console.log(`\nTotals over ${TURNS} turns`);
console.log(`  uncached input tokens ... ${totals.input_tokens}`);
console.log(`  cache reads ............. ${totals.cache_read_input_tokens}`);
console.log(`  cache writes ............ ${totals.cache_creation_input_tokens}`);
console.log(`  output tokens ........... ${totals.output_tokens}`);
console.log(`  CACHE HIT RATE .......... ${(hit * 100).toFixed(1)}%   (gate §14.5 needs >80%)`);
console.log(`  TOTAL COST .............. $${cost.toFixed(4)}   (gate §14.6)`);
console.log(`  cost per turn ........... $${(cost / TURNS).toFixed(6)}`);
console.log(`  guardrail blocks ........ ${blocked} of ${TURNS}\n`);

const pass = hit > 0.8;
console.log(
  pass
    ? "PASS — prompt caching is active and above 80%."
    : "FAIL — cache hit rate below 80%. Check for a volatile value inside the cached prefix.",
);
Deno.exit(pass ? 0 : 1);

function approvedTexts(): string[] {
  const out: string[] = [];
  for (const v of Object.values(cfg.approvedMessages as Record<string, unknown>)) {
    const t = (v as { text?: unknown })?.text;
    if (typeof t === "string" && t) out.push(t);
  }
  return out;
}
