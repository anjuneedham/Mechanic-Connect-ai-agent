#!/usr/bin/env -S deno run --allow-net --allow-env --allow-read
/**
 * sync-config.ts — push every client folder into the mc_config table.
 *
 * This is what makes "edit without a redeploy" true. After this runs, a client edits their
 * own approved facts, escalation matrix, approved wording, settings or knowledge base in the
 * Supabase table editor and the function picks it up within its 60-second TTL.
 *
 *   deno task sync-config                      # every client
 *   deno task sync-config -- --client mechanic-connect
 *   deno task sync-config -- --dry             # show what would be pushed
 */
import { Db } from "../supabase/functions/whatsapp-agent/db.ts";

const ROOT = new URL("../", import.meta.url);
const CLIENTS = new URL("config/clients/", ROOT);

const arg = (n: string): string | null => {
  const i = Deno.args.indexOf(`--${n}`);
  return i >= 0 ? Deno.args[i + 1] ?? null : null;
};
const dry = Deno.args.includes("--dry");
const only = arg("client");

const FILES: Array<[string, string]> = [
  ["client", "client.json"],
  ["approved_facts", "approved-facts.json"],
  ["escalation_matrix", "escalation-matrix.json"],
  ["approved_messages", "approved-messages.json"],
  ["pending", "pending.json"],
];

const slugs: string[] = [];
for await (const e of Deno.readDir(CLIENTS)) {
  if (e.isDirectory && (!only || e.name === only)) slugs.push(e.name);
}
slugs.sort();
if (!slugs.length) {
  console.error(only ? `no such client folder: ${only}` : "no client folders found");
  Deno.exit(2);
}

const db = dry ? null : new Db();

for (const slug of slugs) {
  const dir = new URL(`${slug}/`, CLIENTS);
  const rows: Array<{ key: string; value: unknown }> = [];
  for (const [key, file] of FILES) {
    rows.push({ key, value: JSON.parse(await Deno.readTextFile(new URL(file, dir))) });
  }
  rows.push({
    key: "knowledge_base",
    value: { markdown: await Deno.readTextFile(new URL("knowledge-base.md", dir)) },
  });

  for (const r of rows) {
    const bytes = JSON.stringify(r.value).length;
    if (dry) {
      console.log(`${slug.padEnd(20)} ${r.key.padEnd(20)} ${bytes} bytes`);
      continue;
    }
    await db!.upsert("mc_config", {
      client_slug: slug,
      key: r.key,
      value: r.value,
      version: new Date().toISOString(),
      updated_by: "scripts/sync-config.ts",
    }, "client_slug,key");
    console.log(`pushed ${slug}/${r.key} (${bytes} bytes)`);
  }
}

if (!dry) console.log("\nLive within 60s (config.ts TTL). No redeploy needed.");
