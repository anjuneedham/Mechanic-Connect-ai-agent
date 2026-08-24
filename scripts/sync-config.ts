#!/usr/bin/env -S deno run --allow-net --allow-env --allow-read
/**
 * sync-config.ts — push /config into the mc_config table.
 *
 * This is what makes "edit without a redeploy" true (spec §9.1, §15). After this runs, the
 * client edits approved-facts, the escalation matrix, approved wording, the pending list or
 * the knowledge base in the Supabase table editor, and the function picks it up within its
 * 60-second TTL.
 *
 *   deno task sync-config            # push all five keys
 *   deno task sync-config -- --dry   # show what would be pushed
 */
import { Db } from "../supabase/functions/whatsapp-agent/db.ts";

const ROOT = new URL("../", import.meta.url);
const read = (p: string) => Deno.readTextFile(new URL(`config/${p}`, ROOT));
const json = async (p: string) => JSON.parse(await read(p));

const rows: Array<{ key: string; value: unknown }> = [
  { key: "approved_facts", value: await json("approved-facts.json") },
  { key: "escalation_matrix", value: await json("escalation-matrix.json") },
  { key: "approved_messages", value: await json("approved-messages.json") },
  { key: "pending", value: await json("pending.json") },
  { key: "knowledge_base", value: { markdown: await read("knowledge-base.md") } },
];

if (Deno.args.includes("--dry")) {
  for (const r of rows) {
    console.log(`${r.key.padEnd(20)} ${JSON.stringify(r.value).length} bytes`);
  }
  Deno.exit(0);
}

const db = new Db();
for (const r of rows) {
  await db.upsert("mc_config", {
    key: r.key,
    value: r.value,
    version: new Date().toISOString(),
    updated_by: "scripts/sync-config.ts",
  }, "key");
  console.log(`pushed ${r.key} (${JSON.stringify(r.value).length} bytes)`);
}
console.log("\nLive within 60s (config.ts TTL). No redeploy needed.");
