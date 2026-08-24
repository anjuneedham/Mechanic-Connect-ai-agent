#!/usr/bin/env -S deno run --allow-read --allow-write
/**
 * Embeds /config/* into the Edge Function bundle.
 *
 * Supabase deploys the *module graph*, not the repo, so files under /config are not readable
 * at runtime. This generates a TypeScript module the function imports, giving it a known-good
 * baseline. At runtime the function still prefers the mc_config table, so the client can edit
 * config without a redeploy — this is only the deploy-time fallback and the seed for
 * scripts/sync-config.ts.
 *
 * Run before every deploy:  deno task bundle-config
 */
const ROOT = new URL("../", import.meta.url);
const OUT = new URL("supabase/functions/whatsapp-agent/bundled-config.ts", ROOT);

const read = async (p: string) => await Deno.readTextFile(new URL(`config/${p}`, ROOT));
const json = async (p: string) => JSON.parse(await read(p));

const approvedFacts = await json("approved-facts.json");
const escalationMatrix = await json("escalation-matrix.json");
const approvedMessages = await json("approved-messages.json");
const pending = await json("pending.json");
const knowledgeBase = await read("knowledge-base.md");

const body = `// GENERATED FILE - do not edit by hand.
// Source: /config/*. Regenerate with: deno task bundle-config
// Deploy-time fallbacks only. The runtime prefers the mc_config table (see config.ts).

export const BUNDLED_APPROVED_FACTS = ${JSON.stringify(approvedFacts, null, 2)};

export const BUNDLED_ESCALATION_MATRIX = ${JSON.stringify(escalationMatrix, null, 2)};

export const BUNDLED_APPROVED_MESSAGES = ${JSON.stringify(approvedMessages, null, 2)};

export const BUNDLED_PENDING = ${JSON.stringify(pending, null, 2)};

export const BUNDLED_KNOWLEDGE_BASE = ${JSON.stringify(knowledgeBase)};
`;

await Deno.writeTextFile(OUT, body);
console.log(`wrote ${OUT.pathname} (${body.length} bytes)`);
