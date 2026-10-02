/**
 * Minimal PostgREST client. No SDK, no framework (spec §2) — one small module so the
 * function has zero third-party dependencies and the whole data layer is testable with a
 * stubbed fetch.
 *
 * Uses the service-role key, which bypasses RLS. Nothing else may read these tables.
 */
import { requireEnv } from "./config.ts";

export interface DbOptions {
  url?: string;
  serviceKey?: string;
  fetchImpl?: typeof fetch;
}

export class Db {
  readonly #base: string;
  readonly #key: string;
  readonly #fetch: typeof fetch;

  constructor(opts: DbOptions = {}) {
    this.#base = (opts.url ?? requireEnv("SUPABASE_URL")).replace(/\/+$/, "") + "/rest/v1";
    this.#key = opts.serviceKey ?? requireEnv("SUPABASE_SERVICE_ROLE_KEY");
    this.#fetch = opts.fetchImpl ?? fetch;
  }

  #headers(extra: Record<string, string> = {}): Headers {
    return new Headers({
      apikey: this.#key,
      Authorization: `Bearer ${this.#key}`,
      "Content-Type": "application/json",
      ...extra,
    });
  }

  async #req<T>(path: string, init: RequestInit): Promise<T> {
    const res = await this.#fetch(`${this.#base}${path}`, init);
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`postgrest ${init.method ?? "GET"} ${path} -> ${res.status}: ${text}`);
    }
    return (text ? JSON.parse(text) : null) as T;
  }

  select<T>(table: string, query: string): Promise<T[]> {
    return this.#req<T[]>(`/${table}?${query}`, { method: "GET", headers: this.#headers() });
  }

  async selectOne<T>(table: string, query: string): Promise<T | null> {
    const rows = await this.select<T>(table, `${query}&limit=1`);
    return rows[0] ?? null;
  }

  async insert<T>(table: string, row: Record<string, unknown>): Promise<T> {
    const rows = await this.#req<T[]>(`/${table}`, {
      method: "POST",
      headers: this.#headers({ Prefer: "return=representation" }),
      body: JSON.stringify([row]),
    });
    return rows[0];
  }

  /**
   * Insert, ignoring a unique-constraint collision. Returns true when the row was new.
   * This is the webhook dedupe primitive — Meta retries deliveries and without it a retry
   * replays the whole turn.
   */
  async insertIfAbsent(table: string, row: Record<string, unknown>): Promise<boolean> {
    const res = await this.#fetch(`${this.#base}/${table}`, {
      method: "POST",
      headers: this.#headers({ Prefer: "return=minimal,resolution=ignore-duplicates" }),
      body: JSON.stringify([row]),
    });
    if (res.status === 409) return false;
    if (!res.ok) throw new Error(`postgrest insertIfAbsent ${table} -> ${res.status}`);
    // resolution=ignore-duplicates returns 201 either way; a 0-row insert means it existed.
    return res.headers.get("content-range")?.startsWith("0-0") ?? true;
  }

  async update<T>(table: string, query: string, patch: Record<string, unknown>): Promise<T[]> {
    return await this.#req<T[]>(`/${table}?${query}`, {
      method: "PATCH",
      headers: this.#headers({ Prefer: "return=representation" }),
      body: JSON.stringify(patch),
    });
  }

  async upsert<T>(
    table: string,
    row: Record<string, unknown>,
    onConflict: string,
  ): Promise<T> {
    const rows = await this.#req<T[]>(`/${table}?on_conflict=${onConflict}`, {
      method: "POST",
      headers: this.#headers({ Prefer: "return=representation,resolution=merge-duplicates" }),
      body: JSON.stringify([row]),
    });
    return rows[0];
  }

  /** Loader for config.ts, scoped to one client. */
  configRows(clientSlug: string): Promise<
    Array<{ client_slug: string; key: string; value: unknown }>
  > {
    return this.select<{ client_slug: string; key: string; value: unknown }>(
      "mc_config",
      `select=client_slug,key,value&${eq("client_slug", clientSlug)}`,
    );
  }
}

export function eq(col: string, value: string | number | boolean): string {
  return `${col}=eq.${encodeURIComponent(String(value))}`;
}
