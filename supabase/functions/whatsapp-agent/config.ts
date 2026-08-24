/**
 * Runtime configuration.
 *
 * Precedence:  mc_config table  ->  bundled defaults (deploy-time snapshot of /config).
 *
 * The table lookup is what makes spec §9.1 / §15 true: the client edits approved-facts,
 * the escalation matrix, approved message wording or the knowledge base in the Supabase
 * table editor and it is live within TTL_MS, with no redeploy and no YardScale involvement.
 */
import {
  BUNDLED_APPROVED_FACTS,
  BUNDLED_APPROVED_MESSAGES,
  BUNDLED_ESCALATION_MATRIX,
  BUNDLED_KNOWLEDGE_BASE,
  BUNDLED_PENDING,
} from "./bundled-config.ts";
import type { ApprovedFacts, ApprovedMessages, EscalationMatrix } from "./types.ts";

const TTL_MS = 60_000;

export const KB_PLACEHOLDER_SENTINEL = "KB_PLACEHOLDER";

export interface LoadedConfig {
  approvedFacts: ApprovedFacts;
  escalationMatrix: EscalationMatrix;
  approvedMessages: ApprovedMessages;
  pending: { items: PendingItem[] };
  knowledgeBase: string;
  /** True when knowledge-base.md is still the build placeholder. */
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

let cache: LoadedConfig | null = null;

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

function bundled(): LoadedConfig {
  const kb = BUNDLED_KNOWLEDGE_BASE;
  return {
    approvedFacts: BUNDLED_APPROVED_FACTS as unknown as ApprovedFacts,
    escalationMatrix: BUNDLED_ESCALATION_MATRIX as unknown as EscalationMatrix,
    approvedMessages: BUNDLED_APPROVED_MESSAGES as unknown as ApprovedMessages,
    pending: BUNDLED_PENDING as unknown as { items: PendingItem[] },
    knowledgeBase: kb,
    kbIsPlaceholder: kb.includes(KB_PLACEHOLDER_SENTINEL),
    loadedAt: Date.now(),
    from: "bundled",
  };
}

/** Fetch the mc_config overrides. Any failure falls back silently to bundled values. */
async function fromDb(
  fetchRows: () => Promise<Array<{ key: string; value: unknown }>>,
): Promise<LoadedConfig> {
  const base = bundled();
  let rows: Array<{ key: string; value: unknown }> = [];
  try {
    rows = await fetchRows();
  } catch (_e) {
    return base;
  }
  if (!rows.length) return base;

  let touched = 0;
  for (const row of rows) {
    if (row.value === null || row.value === undefined) continue;
    switch (row.key) {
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
  base.from = touched === 5 ? "db" : touched > 0 ? "mixed" : "bundled";
  return base;
}

export async function loadConfig(
  fetchRows?: () => Promise<Array<{ key: string; value: unknown }>>,
): Promise<LoadedConfig> {
  if (cache && Date.now() - cache.loadedAt < TTL_MS) return cache;
  cache = fetchRows ? await fromDb(fetchRows) : bundled();
  cache.loadedAt = Date.now();
  return cache;
}

/** Test seam. */
export function _setConfigCache(c: LoadedConfig | null) {
  cache = c;
}

export function bundledConfig(): LoadedConfig {
  return bundled();
}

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
