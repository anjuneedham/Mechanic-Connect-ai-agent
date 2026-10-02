#!/usr/bin/env -S deno run --allow-read --allow-write
/**
 * Embeds every client folder under /config/clients into the Edge Function bundle.
 *
 * Supabase deploys the *module graph*, not the repo, so files under /config are not readable
 * at runtime. This generates a TypeScript module the function imports, giving it a known-good
 * baseline for every client. At runtime the function still prefers the mc_config table, so a
 * client can edit their own config without a redeploy — this is the deploy-time fallback and
 * the seed for scripts/sync-config.ts.
 *
 * Onboarding a client: add config/clients/<slug>/ with client.json, knowledge-base.md and the
 * four JSON files, then run this. No code change.
 *
 * Run before every deploy:  deno task bundle-config
 */
const ROOT = new URL("../", import.meta.url);
const CLIENTS = new URL("config/clients/", ROOT);
const OUT = new URL("supabase/functions/whatsapp-agent/bundled-config.ts", ROOT);

const REQUIRED_JSON = [
  ["client", "client.json"],
  ["approvedFacts", "approved-facts.json"],
  ["escalationMatrix", "escalation-matrix.json"],
  ["approvedMessages", "approved-messages.json"],
  ["pending", "pending.json"],
] as const;

interface Bundled {
  slug: string;
  client: unknown;
  approvedFacts: unknown;
  escalationMatrix: unknown;
  approvedMessages: unknown;
  pending: unknown;
  knowledgeBase: string;
}

const slugs: string[] = [];
for await (const entry of Deno.readDir(CLIENTS)) {
  if (entry.isDirectory) slugs.push(entry.name);
}
slugs.sort();
if (!slugs.length) throw new Error("no client folders found under config/clients/");

const bundles: Bundled[] = [];
for (const slug of slugs) {
  const dir = new URL(`${slug}/`, CLIENTS);
  const out: Record<string, unknown> = { slug };
  for (const [key, file] of REQUIRED_JSON) {
    const path = new URL(file, dir);
    try {
      out[key] = JSON.parse(await Deno.readTextFile(path));
    } catch (e) {
      throw new Error(`client "${slug}": ${file} — ${e instanceof Error ? e.message : e}`);
    }
  }
  out.knowledgeBase = await Deno.readTextFile(new URL("knowledge-base.md", dir));

  const declared = (out.client as { slug?: string }).slug;
  if (declared && declared !== slug) {
    throw new Error(`client "${slug}": client.json declares slug "${declared}" — they must match`);
  }
  bundles.push(out as unknown as Bundled);
}

const entries = bundles.map((b) =>
  `  ${JSON.stringify(b.slug)}: {
    slug: ${JSON.stringify(b.slug)},
    client: ${JSON.stringify(b.client, null, 4)},
    approvedFacts: ${JSON.stringify(b.approvedFacts, null, 4)},
    escalationMatrix: ${JSON.stringify(b.escalationMatrix, null, 4)},
    approvedMessages: ${JSON.stringify(b.approvedMessages, null, 4)},
    pending: ${JSON.stringify(b.pending, null, 4)},
    knowledgeBase: ${JSON.stringify(b.knowledgeBase)},
  },`
).join("\n");

const body = `// GENERATED FILE - do not edit by hand.
// Source: /config/clients/<slug>/. Regenerate with: deno task bundle-config
// Deploy-time fallbacks only. The runtime prefers the mc_config table (see config.ts).

export interface BundledClient {
  slug: string;
  client: unknown;
  approvedFacts: unknown;
  escalationMatrix: unknown;
  approvedMessages: unknown;
  pending: unknown;
  knowledgeBase: string;
}

export const BUNDLED_CLIENTS: Record<string, BundledClient> = {
${entries}
};

export const BUNDLED_CLIENT_SLUGS = ${JSON.stringify(slugs)};
`;

await Deno.writeTextFile(OUT, body);
console.log(
  `wrote ${OUT.pathname} — ${slugs.length} client(s): ${slugs.join(", ")} (${body.length} bytes)`,
);
