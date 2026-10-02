/**
 * Runtime configuration, per client.
 *
 * Precedence:  mc_config row for the client  ->  bundled defaults (deploy-time snapshot).
 *
 * The table lookup is what makes "edit without a redeploy" true: a client edits their
 * approved facts, escalation matrix, approved wording, client settings or knowledge base in
 * the Supabase table editor and it is live within TTL_MS.
 *
 * Multi-tenant: every row in mc_config is scoped by client_slug, and the cache is keyed the
 * same way, so two clients never see each other's config.
 */
import { BUNDLED_CLIENT_SLUGS, BUNDLED_CLIENTS } from "./bundled-config.ts";
import type { ApprovedFacts, ApprovedMessages, ClientConfig, EscalationMatrix } from "./types.ts";

const TTL_MS = 60_000;

export const KB_PLACEHOLDER_SENTINEL = "KB_PLACEHOLDER";

export interface LoadedConfig {
  slug: string;
  client: ClientConfig;
  approvedFacts: ApprovedFacts;
  escalationMatrix: EscalationMatrix;
  approvedMessages: ApprovedMessages;
  pending: { items: PendingItem[] };
  knowledgeBase: string;
  /** True when the knowledge base is still a build placeholder. */
  kbIsPlaceholder: boolean;
  loadedAt: number;
  from: "db" | "bundled" | "mixed";
}

export interface PendingItem {
  id: string;
  label: string;
  value: unknown;
  severity: string;
  owner?: string;
  target?: string;
  blocks?: string[];
  notes?: string;
}

export interface ConfigRow {
  client_slug: string;
  key: string;
  value: unknown;
}

const cache = new Map<string, LoadedConfig>();

// ---------------------------------------------------------------- env

export function env(name: string, fallback = ""): string {
  return Deno.env.get(name) ?? fallback;
}

export function envBool(name: string, fallback: boolean): boolean {
  const v = Deno.env.get(name);
  if (v === undefined || v === "") return fallback;
  return v === "1" || v.toLowerCase() === "true";
}

export function requireEnv(name: string): string {
  const v = Deno.env.get(name);
  if (!v) throw new Error(`Missing required environment variable: ${name}`);
  return v;
}

/** SLUG -> ENV_SUFFIX: "mechanic-connect" -> "MECHANIC_CONNECT". */
export function envSuffix(slug: string): string {
  return slug.toUpperCase().replace(/[^A-Z0-9]+/g, "_");
}

/**
 * Per-client env with a shared fallback: WHATSAPP_ACCESS_TOKEN_MECHANIC_CONNECT, then
 * WHATSAPP_ACCESS_TOKEN. One deployment can serve several clients, each with their own
 * WhatsApp credentials under their own Business Manager, without a code change.
 */
export function clientEnv(slug: string | null, name: string, fallback = ""): string {
  if (slug) {
    const scoped = Deno.env.get(`${name}_${envSuffix(slug)}`);
    if (scoped) return scoped;
  }
  return Deno.env.get(name) ?? fallback;
}

export function clientEnvBool(slug: string | null, name: string, fallback: boolean): boolean {
  const v = clientEnv(slug, name, "");
  if (v === "") return fallback;
  return v === "1" || v.toLowerCase() === "true";
}

// ---------------------------------------------------------------- registry

export function knownSlugs(): string[] {
  return [...BUNDLED_CLIENT_SLUGS];
}

/**
 * Which client an inbound webhook belongs to.
 *
 * Order: the phone_number_id declared in a client.json, then DEFAULT_CLIENT_SLUG, then — only
 * when exactly one client is configured — that client. With several clients and no match, the
 * answer is null and the payload is not processed, because guessing would answer one client's
 * customer out of another client's knowledge base.
 */
export function resolveClientSlug(phoneNumberId: string | null): string | null {
  if (phoneNumberId) {
    for (const slug of BUNDLED_CLIENT_SLUGS) {
      const c = BUNDLED_CLIENTS[slug].client as ClientConfig;
      if (c?.whatsapp?.phone_number_id && c.whatsapp.phone_number_id === phoneNumberId) {
        return slug;
      }
    }
    // A client may carry its phone number id in env instead of in version control.
    for (const slug of BUNDLED_CLIENT_SLUGS) {
      if (clientEnv(slug, "WHATSAPP_PHONE_NUMBER_ID") === phoneNumberId) return slug;
    }
  }
  const fallback = env("DEFAULT_CLIENT_SLUG");
  if (fallback && BUNDLED_CLIENTS[fallback]) return fallback;
  return BUNDLED_CLIENT_SLUGS.length === 1 ? BUNDLED_CLIENT_SLUGS[0] : null;
}

// ---------------------------------------------------------------- loading

function bundled(slug: string): LoadedConfig {
  const b = BUNDLED_CLIENTS[slug];
  if (!b) throw new Error(`unknown client slug "${slug}"`);
  return {
    slug,
    client: b.client as ClientConfig,
    approvedFacts: b.approvedFacts as ApprovedFacts,
    escalationMatrix: b.escalationMatrix as EscalationMatrix,
    approvedMessages: b.approvedMessages as ApprovedMessages,
    pending: b.pending as { items: PendingItem[] },
    knowledgeBase: b.knowledgeBase,
    kbIsPlaceholder: b.knowledgeBase.includes(KB_PLACEHOLDER_SENTINEL),
    loadedAt: Date.now(),
    from: "bundled",
  };
}

/** Apply mc_config overrides. Any failure falls back silently to the bundled values. */
async function fromDb(
  slug: string,
  fetchRows: (slug: string) => Promise<ConfigRow[]>,
): Promise<LoadedConfig> {
  const base = bundled(slug);
  let rows: ConfigRow[] = [];
  try {
    rows = await fetchRows(slug);
  } catch (_e) {
    return base;
  }
  if (!rows.length) return base;

  let touched = 0;
  for (const row of rows) {
    if (row.value === null || row.value === undefined) continue;
    if (row.client_slug && row.client_slug !== slug) continue;
    switch (row.key) {
      case "client":
        base.client = row.value as ClientConfig;
        touched++;
        break;
      case "approved_facts":
        base.approvedFacts = row.value as ApprovedFacts;
        touched++;
        break;
      case "escalation_matrix":
        base.escalationMatrix = row.value as EscalationMatrix;
        touched++;
        break;
      case "approved_messages":
        base.approvedMessages = row.value as ApprovedMessages;
        touched++;
        break;
      case "pending":
        base.pending = row.value as { items: PendingItem[] };
        touched++;
        break;
      case "knowledge_base": {
        // stored as { "markdown": "..." } so it fits a jsonb column
        const v = row.value as { markdown?: string };
        if (typeof v?.markdown === "string" && v.markdown.length > 0) {
          base.knowledgeBase = v.markdown;
          base.kbIsPlaceholder = v.markdown.includes(KB_PLACEHOLDER_SENTINEL);
          touched++;
        }
        break;
      }
    }
  }
  base.from = touched >= 6 ? "db" : touched > 0 ? "mixed" : "bundled";
  return base;
}

export async function loadConfig(
  slug: string,
  fetchRows?: (slug: string) => Promise<ConfigRow[]>,
): Promise<LoadedConfig> {
  const hit = cache.get(slug);
  if (hit && Date.now() - hit.loadedAt < TTL_MS) return hit;
  const loaded = fetchRows ? await fromDb(slug, fetchRows) : bundled(slug);
  loaded.loadedAt = Date.now();
  cache.set(slug, loaded);
  return loaded;
}

/** Test seam. */
export function _clearConfigCache() {
  cache.clear();
}

export function bundledConfig(slug = BUNDLED_CLIENT_SLUGS[0]): LoadedConfig {
  return bundled(slug);
}

// ---------------------------------------------------------------- helpers

/** A pending item is outstanding while its value is null/empty. */
export function isOutstanding(item: PendingItem): boolean {
  if (item.value === null || item.value === undefined) return true;
  if (typeof item.value === "string") return item.value.trim() === "";
  if (Array.isArray(item.value)) return item.value.length === 0;
  return false;
}

/** Approved message text, or null when unset. Never falls back to generated wording. */
export function approvedMessage(cfg: LoadedConfig, key: string): string | null {
  const entry = (cfg.approvedMessages as Record<string, { text?: string | null }>)[key];
  const t = entry?.text;
  return typeof t === "string" && t.trim() !== "" ? t : null;
}

/** Fill {placeholders} in an approved string. Unknown placeholders are left untouched. */
export function fillMessage(text: string, vars: Record<string, string>): string {
  return text.replace(/\{(\w+)\}/g, (whole, k) => vars[k] ?? whole);
}
