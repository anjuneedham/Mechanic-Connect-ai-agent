/**
 * Offline test doubles.
 *
 * The hard gates in spec §14 are behavioural — safety opener first, handoff only after a
 * successful notification, cost logged per message, cache hits reported. Testing them needs
 * the real turn logic running end to end, so this file provides:
 *
 *   FakeDb        an in-memory PostgREST good enough for the queries this build issues
 *   FakeWhatsApp  records sends instead of calling Meta; can be made to fail
 *   fakeAgent     a scriptable model — you queue the drafts and tool calls it will return
 *
 * Nothing here touches the network.
 */
import { Db } from "../supabase/functions/whatsapp-agent/db.ts";
import { WhatsApp } from "../supabase/functions/whatsapp-agent/whatsapp.ts";
import {
  Agent,
  type GenerateInput,
  type GenerateResult,
} from "../supabase/functions/whatsapp-agent/agent.ts";
import { bundledConfig, type LoadedConfig } from "../supabase/functions/whatsapp-agent/config.ts";
import type { Usage } from "../supabase/functions/whatsapp-agent/types.ts";

// ------------------------------------------------------------------ db

type Row = Record<string, unknown>;

interface Filter {
  col: string;
  op: string;
  value: string;
}

function parseQuery(q: string): {
  filters: Filter[];
  order: { col: string; desc: boolean } | null;
  limit: number | null;
} {
  const params = new URLSearchParams(q);
  const filters: Filter[] = [];
  let order: { col: string; desc: boolean } | null = null;
  let limit: number | null = null;

  for (const [k, v] of params) {
    if (k === "select") continue;
    if (k === "limit") {
      limit = Number(v);
      continue;
    }
    if (k === "order") {
      const [col, dir] = v.split(".");
      order = { col, desc: dir === "desc" };
      continue;
    }
    if (k === "on_conflict") continue;
    const m = v.match(/^(not\.is|is|eq|neq|gt|gte|lt|lte|in|like)\.(.*)$/s);
    if (!m) continue;
    filters.push({ col: k, op: m[1], value: m[2] });
  }
  return { filters, order, limit };
}

function matches(row: Row, f: Filter): boolean {
  const raw = row[f.col];
  const val = decodeURIComponent(f.value);
  switch (f.op) {
    case "eq":
      return String(raw ?? "") === val;
    case "neq":
      return String(raw ?? "") !== val;
    case "is":
      return val === "null" ? raw === null || raw === undefined : String(raw) === val;
    case "not.is":
      return val === "null" ? raw !== null && raw !== undefined : String(raw) !== val;
    case "in": {
      const set = val.replace(/^\(|\)$/g, "").split(",").map((s) => s.trim());
      return set.includes(String(raw ?? ""));
    }
    case "gt":
      return Number(raw) > Number(val);
    case "gte":
      return String(raw ?? "") >= val;
    case "lt":
      return Number(raw) < Number(val);
    case "lte":
      return String(raw ?? "") <= val;
    case "like": {
      const re = new RegExp(
        "^" + val.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\\\*/g, ".*") + "$",
        "s",
      );
      return re.test(String(raw ?? ""));
    }
    default:
      return true;
  }
}

let idSeq = 0;
const nextId = () => `id-${(++idSeq).toString().padStart(6, "0")}`;

export class FakeDb extends Db {
  readonly tables = new Map<string, Row[]>();

  constructor(public configOverride?: Partial<LoadedConfig>) {
    super({ url: "http://fake.local", serviceKey: "fake" });
  }

  rows(table: string): Row[] {
    if (!this.tables.has(table)) this.tables.set(table, []);
    return this.tables.get(table)!;
  }

  override select<T>(table: string, query: string): Promise<T[]> {
    const { filters, order, limit } = parseQuery(query);
    let out = this.rows(table).filter((r) => filters.every((f) => matches(r, f)));
    if (order) {
      out = [...out].sort((a, b) => {
        const av = String(a[order.col] ?? ""), bv = String(b[order.col] ?? "");
        return order.desc ? (av < bv ? 1 : av > bv ? -1 : 0) : (av > bv ? 1 : av < bv ? -1 : 0);
      });
    }
    if (limit !== null) out = out.slice(0, limit);
    return Promise.resolve(structuredClone(out) as T[]);
  }

  override async selectOne<T>(table: string, query: string): Promise<T | null> {
    const rows = await this.select<T>(table, query);
    return rows[0] ?? null;
  }

  override insert<T>(table: string, row: Row): Promise<T> {
    const stamped: Row = {
      id: nextId(),
      created_at: new Date(Date.now() + this.rows(table).length).toISOString(),
      ...row,
    };
    this.rows(table).push(stamped);
    return Promise.resolve(structuredClone(stamped) as T);
  }

  override insertIfAbsent(table: string, row: Row): Promise<boolean> {
    const key = Object.keys(row)[0];
    if (this.rows(table).some((r) => r[key] === row[key])) return Promise.resolve(false);
    this.rows(table).push({ ...row });
    return Promise.resolve(true);
  }

  override update<T>(table: string, query: string, patch: Row): Promise<T[]> {
    const { filters } = parseQuery(query);
    const hit = this.rows(table).filter((r) => filters.every((f) => matches(r, f)));
    for (const r of hit) Object.assign(r, patch);
    return Promise.resolve(structuredClone(hit) as T[]);
  }

  override upsert<T>(table: string, row: Row, onConflict: string): Promise<T> {
    const existing = this.rows(table).find((r) => r[onConflict] === row[onConflict]);
    if (existing) {
      Object.assign(existing, row);
      return Promise.resolve(structuredClone(existing) as T);
    }
    return this.insert<T>(table, row);
  }

  override configRows(): Promise<Array<{ key: string; value: unknown }>> {
    return Promise.resolve([]);
  }
}

// ------------------------------------------------------------------ whatsapp

export interface SentMessage {
  to: string;
  body: string;
  kind: "text" | "template";
  template?: { name: string; language: string; params: string[] };
}

export class FakeWhatsApp extends WhatsApp {
  readonly sent: SentMessage[] = [];
  /** wa_ids for which sendText throws — used to simulate a failed admin notification. */
  failFor = new Set<string>();

  constructor() {
    super({ phoneNumberId: "fake-pnid", token: "fake-token" });
  }

  override sendText(to: string, body: string): Promise<string | null> {
    if (this.failFor.has(to)) {
      return Promise.reject(new Error(`simulated Cloud API failure for ${to}`));
    }
    this.sent.push({ to, body, kind: "text" });
    return Promise.resolve(`wamid.fake.${this.sent.length}`);
  }

  override sendTemplate(
    to: string,
    name: string,
    language: string,
    params: string[],
  ): Promise<string | null> {
    if (this.failFor.has(to)) return Promise.reject(new Error("simulated failure"));
    this.sent.push({
      to,
      body: `[template:${name}]`,
      kind: "template",
      template: { name, language, params },
    });
    return Promise.resolve(`wamid.faketpl.${this.sent.length}`);
  }

  override markRead(): Promise<void> {
    return Promise.resolve();
  }

  toCustomer(waId: string): SentMessage[] {
    return this.sent.filter((s) => s.to === waId);
  }
}

// ------------------------------------------------------------------ model

export interface ScriptedTurn {
  text: string;
  toolCalls?: Array<{ name: string; input: Record<string, unknown> }>;
  usage?: Partial<Usage>;
}

export interface FakeAgentHandle {
  agent: Agent;
  /** Every request the pipeline made, for asserting on caching and prompt assembly. */
  calls: GenerateInput[];
}

/**
 * A scriptable stand-in for the model. Queue the turns it should return; the pipeline drives
 * it exactly as it drives the real one, including the guardrail regeneration hop.
 */
export function fakeAgent(script: ScriptedTurn[]): FakeAgentHandle {
  const calls: GenerateInput[] = [];
  const queue = [...script];

  const agent = {
    generate(input: GenerateInput): Promise<GenerateResult> {
      calls.push(input);
      const turn = queue.shift() ?? { text: "" };
      const usage: Usage = {
        input_tokens: turn.usage?.input_tokens ?? 120,
        output_tokens: turn.usage?.output_tokens ?? 90,
        // The KB prefix is a cache hit on every call after the first.
        cache_read_input_tokens: turn.usage?.cache_read_input_tokens ??
          (calls.length === 1 ? 0 : 7400),
        cache_creation_input_tokens: turn.usage?.cache_creation_input_tokens ??
          (calls.length === 1 ? 7400 : 0),
      };
      return Promise.resolve({
        text: turn.text,
        toolCalls: (turn.toolCalls ?? []).map((t, i) => ({
          id: `toolu_fake_${calls.length}_${i}`,
          name: t.name,
          input: t.input,
        })),
        usage,
        stopReason: turn.toolCalls?.length ? "tool_use" : "end_turn",
        model: "claude-haiku-4-5",
        latencyMs: 42,
        raw: [{ type: "text", text: turn.text, citations: null }] as never,
      });
    },
  } as unknown as Agent;

  return { agent, calls };
}

// ------------------------------------------------------------------ payloads

export function config(): LoadedConfig {
  return bundledConfig();
}

let msgSeq = 0;

/** A realistic inbound text webhook payload. */
export function inboundText(
  waId: string,
  body: string,
  extra: { referral?: Record<string, string>; name?: string } = {},
): unknown {
  return {
    object: "whatsapp_business_account",
    entry: [{
      id: "waba-1",
      changes: [{
        field: "messages",
        value: {
          messaging_product: "whatsapp",
          metadata: { display_phone_number: "18765550000", phone_number_id: "fake-pnid" },
          contacts: [{ profile: { name: extra.name ?? "Test Customer" }, wa_id: waId }],
          messages: [{
            from: waId,
            id: `wamid.in.${++msgSeq}`,
            timestamp: String(Math.floor(Date.now() / 1000)),
            type: "text",
            text: { body },
            ...(extra.referral ? { referral: extra.referral } : {}),
          }],
        },
      }],
    }],
  };
}

export function inboundAudio(waId: string, mediaId = "media-1"): unknown {
  return {
    object: "whatsapp_business_account",
    entry: [{
      id: "waba-1",
      changes: [{
        field: "messages",
        value: {
          messaging_product: "whatsapp",
          metadata: { display_phone_number: "18765550000", phone_number_id: "fake-pnid" },
          contacts: [{ profile: { name: "Test Customer" }, wa_id: waId }],
          messages: [{
            from: waId,
            id: `wamid.in.${++msgSeq}`,
            timestamp: String(Math.floor(Date.now() / 1000)),
            type: "audio",
            audio: { id: mediaId, mime_type: "audio/ogg; codecs=opus", voice: true },
          }],
        },
      }],
    }],
  };
}

/** Coexistence echo: Admin replied from the Business App on the same number. */
export function adminEcho(waId: string, body: string): unknown {
  return {
    object: "whatsapp_business_account",
    entry: [{
      id: "waba-1",
      changes: [{
        field: "messages",
        value: {
          messaging_product: "whatsapp",
          metadata: { display_phone_number: "18765550000", phone_number_id: "fake-pnid" },
          message_echoes: [{
            from: "18765550000",
            to: waId,
            id: `wamid.echo.${++msgSeq}`,
            timestamp: String(Math.floor(Date.now() / 1000)),
            type: "text",
            text: { body },
          }],
        },
      }],
    }],
  };
}
