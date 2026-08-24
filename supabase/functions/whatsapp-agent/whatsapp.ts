/**
 * Meta WhatsApp Cloud API, direct (spec §2 — no BSP, no markup).
 *
 * Also holds webhook signature verification. Hard gate §14.10: no unverified payload is
 * processed, ever.
 */
import { env, requireEnv } from "./config.ts";
import type { InboundMessage } from "./types.ts";

const GRAPH = () => `https://graph.facebook.com/${env("GRAPH_API_VERSION", "v21.0")}`;

export interface WaOptions {
  phoneNumberId?: string;
  token?: string;
  fetchImpl?: typeof fetch;
}

export class WhatsApp {
  readonly #id: string;
  readonly #token: string;
  readonly #fetch: typeof fetch;

  constructor(opts: WaOptions = {}) {
    this.#id = opts.phoneNumberId ?? requireEnv("WHATSAPP_PHONE_NUMBER_ID");
    this.#token = opts.token ?? requireEnv("WHATSAPP_ACCESS_TOKEN");
    this.#fetch = opts.fetchImpl ?? fetch;
  }

  async #post(path: string, body: unknown): Promise<Record<string, unknown>> {
    const res = await this.#fetch(`${GRAPH()}${path}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.#token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`whatsapp POST ${path} -> ${res.status}: ${text}`);
    return text ? JSON.parse(text) : {};
  }

  /**
   * One text message. Keep replies to a single message where possible (spec §7) — from
   * 1 October 2026 each outbound message is separately billable.
   */
  async sendText(to: string, body: string): Promise<string | null> {
    const out = await this.#post(`/${this.#id}/messages`, {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type: "text",
      text: { preview_url: false, body },
    });
    const msgs = out.messages as Array<{ id?: string }> | undefined;
    return msgs?.[0]?.id ?? null;
  }

  /** Approved template send, for out-of-window follow-ups (spec §12). */
  async sendTemplate(
    to: string,
    name: string,
    language: string,
    bodyParams: string[],
  ): Promise<string | null> {
    const out = await this.#post(`/${this.#id}/messages`, {
      messaging_product: "whatsapp",
      to,
      type: "template",
      template: {
        name,
        language: { code: language },
        components: bodyParams.length
          ? [{ type: "body", parameters: bodyParams.map((t) => ({ type: "text", text: t })) }]
          : [],
      },
    });
    const msgs = out.messages as Array<{ id?: string }> | undefined;
    return msgs?.[0]?.id ?? null;
  }

  async markRead(waMessageId: string): Promise<void> {
    try {
      await this.#post(`/${this.#id}/messages`, {
        messaging_product: "whatsapp",
        status: "read",
        message_id: waMessageId,
      });
    } catch (_e) {
      // Read receipts are cosmetic. Never fail a turn over one.
    }
  }

  /** Resolve a media id to a short-lived download URL. */
  async mediaUrl(mediaId: string): Promise<{ url: string; mimeType: string } | null> {
    const res = await this.#fetch(`${GRAPH()}/${mediaId}`, {
      headers: { Authorization: `Bearer ${this.#token}` },
    });
    if (!res.ok) return null;
    const j = await res.json() as { url?: string; mime_type?: string };
    return j.url ? { url: j.url, mimeType: j.mime_type ?? "application/octet-stream" } : null;
  }

  /** Media downloads need the bearer token even on the returned CDN URL. */
  async downloadMedia(url: string): Promise<Uint8Array<ArrayBuffer> | null> {
    const res = await this.#fetch(url, { headers: { Authorization: `Bearer ${this.#token}` } });
    if (!res.ok) return null;
    return new Uint8Array(await res.arrayBuffer());
  }
}

// ------------------------------------------------------------------ signature

/** Constant-time comparison. A length-leaking early return is still fine; content is not. */
function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

function hexToBytes(hex: string): Uint8Array | null {
  if (hex.length % 2 !== 0 || /[^0-9a-fA-F]/.test(hex)) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
}

/**
 * Verify Meta's X-Hub-Signature-256 over the RAW request body.
 *
 * Must be computed on the exact bytes received — re-serialising the JSON changes the digest
 * and every request fails. index.ts reads the body as text once and passes it here.
 */
export async function verifySignature(
  rawBody: string,
  headerValue: string | null,
  appSecret: string,
): Promise<boolean> {
  if (!headerValue || !appSecret) return false;
  const prefix = "sha256=";
  if (!headerValue.startsWith(prefix)) return false;
  const expected = hexToBytes(headerValue.slice(prefix.length));
  if (!expected) return false;

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(appSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody)),
  );
  return timingSafeEqual(mac, expected);
}

// ------------------------------------------------------------------ parsing

interface RawMessage {
  id: string;
  from?: string;
  to?: string;
  timestamp?: string;
  type?: string;
  text?: { body?: string };
  button?: { text?: string };
  interactive?: {
    button_reply?: { title?: string };
    list_reply?: { title?: string; description?: string };
  };
  image?: { id?: string; mime_type?: string; caption?: string };
  audio?: { id?: string; mime_type?: string; voice?: boolean };
  video?: { id?: string; mime_type?: string; caption?: string };
  document?: { id?: string; mime_type?: string; filename?: string; caption?: string };
  location?: { latitude?: number; longitude?: number; name?: string; address?: string };
  referral?: Record<string, string>;
  context?: { forwarded?: boolean };
  errors?: Array<{ title?: string }>;
}

function textOf(m: RawMessage): string | null {
  return (
    m.text?.body ??
      m.interactive?.button_reply?.title ??
      m.interactive?.list_reply?.title ??
      m.button?.text ??
      m.image?.caption ??
      m.video?.caption ??
      m.document?.caption ??
      null
  );
}

function mediaOf(m: RawMessage): { id: string | null; mime: string | null } {
  const src = m.audio ?? m.image ?? m.video ?? m.document;
  return { id: src?.id ?? null, mime: src?.mime_type ?? null };
}

export interface ParsedWebhook {
  messages: InboundMessage[];
  statuses: Array<{ waMessageId: string; status: string; recipientId: string }>;
  phoneNumberId: string | null;
  displayPhoneNumber: string | null;
}

/**
 * Normalise a webhook payload.
 *
 * Handles `messages` (inbound from the customer) and `message_echoes` (coexistence: an
 * outbound message Admin sent from the Business App on the same number — spec §0.1/§9.3).
 * The echo is what automatically resolves an escalation, so it must not be dropped.
 */
export function parseWebhook(payload: unknown): ParsedWebhook {
  const out: ParsedWebhook = {
    messages: [],
    statuses: [],
    phoneNumberId: null,
    displayPhoneNumber: null,
  };
  const body = payload as {
    entry?: Array<{ changes?: Array<{ field?: string; value?: Record<string, unknown> }> }>;
  };

  for (const entry of body?.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const v = change.value ?? {};
      const meta = v.metadata as
        | { phone_number_id?: string; display_phone_number?: string }
        | undefined;
      if (meta?.phone_number_id) out.phoneNumberId = meta.phone_number_id;
      if (meta?.display_phone_number) out.displayPhoneNumber = meta.display_phone_number;

      const contacts = (v.contacts ?? []) as Array<
        { wa_id?: string; profile?: { name?: string } }
      >;
      const profileFor = (waId: string) =>
        contacts.find((c) => c.wa_id === waId)?.profile?.name ?? null;

      for (const [key, isEcho] of [["messages", false], ["message_echoes", true]] as const) {
        for (const raw of (v[key] ?? []) as RawMessage[]) {
          if (!raw?.id) continue;
          // On an echo, `to` is the customer; on an inbound, `from` is.
          const waId = (isEcho ? raw.to ?? raw.from : raw.from) ?? "";
          if (!waId) continue;
          const media = mediaOf(raw);
          out.messages.push({
            waMessageId: raw.id,
            waId,
            profileName: profileFor(waId),
            type: raw.type ?? "unknown",
            text: textOf(raw),
            mediaId: media.id,
            mimeType: media.mime,
            location: raw.location?.latitude !== undefined && raw.location?.longitude !== undefined
              ? {
                latitude: raw.location.latitude,
                longitude: raw.location.longitude,
                name: raw.location.name,
                address: raw.location.address,
              }
              : null,
            referral: raw.referral ?? null,
            timestamp: Number(raw.timestamp ?? "0") * 1000 || Date.now(),
            isEcho,
          });
        }
      }

      for (
        const s of (v.statuses ?? []) as Array<
          { id?: string; status?: string; recipient_id?: string }
        >
      ) {
        if (s.id && s.status) {
          out.statuses.push({
            waMessageId: s.id,
            status: s.status,
            recipientId: s.recipient_id ?? "",
          });
        }
      }
    }
  }
  return out;
}
