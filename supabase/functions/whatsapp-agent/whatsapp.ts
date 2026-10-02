/**
 * Meta WhatsApp Cloud API, direct (spec §2 — no BSP, no markup).
 *
 * Also holds webhook signature verification. Hard gate §14.10: no unverified payload is
 * processed, ever.
 */
import { clientEnv, env } from "./config.ts";
import type { InboundMessage } from "./types.ts";

const GRAPH = () => `https://graph.facebook.com/${env("GRAPH_API_VERSION", "v21.0")}`;

export interface WaOptions {
  phoneNumberId?: string;
  token?: string;
  fetchImpl?: typeof fetch;
  /** Resolves credentials per client: WHATSAPP_ACCESS_TOKEN_<SLUG>, then the shared var. */
  clientSlug?: string | null;
}

export class WhatsApp {
  readonly #id: string;
  readonly #token: string;
  readonly #fetch: typeof fetch;

  constructor(opts: WaOptions = {}) {
    const slug = opts.clientSlug ?? null;
    this.#id = opts.phoneNumberId ?? clientEnv(slug, "WHATSAPP_PHONE_NUMBER_ID");
    this.#token = opts.token ?? clientEnv(slug, "WHATSAPP_ACCESS_TOKEN");
    this.#fetch = opts.fetchImpl ?? fetch;
    if (!this.#id || !this.#token) {
      throw new Error(
        `Missing WhatsApp credentials for client "${slug ?? "default"}": set ` +
          `WHATSAPP_PHONE_NUMBER_ID and WHATSAPP_ACCESS_TOKEN (optionally suffixed per client)`,
      );
    }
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

  /**
   * Resolve a media id to a short-lived download URL.
   *
   * `fileSize` matters: the webhook carries no audio duration, so it is the only way to
   * refuse an over-long voice note BEFORE paying to download and transcribe it.
   */
  async mediaUrl(
    mediaId: string,
  ): Promise<{ url: string; mimeType: string; fileSize: number | null } | null> {
    const res = await this.#fetch(`${GRAPH()}/${mediaId}`, {
      headers: { Authorization: `Bearer ${this.#token}` },
    });
    if (!res.ok) return null;
    const j = await res.json() as { url?: string; mime_type?: string; file_size?: number | string };
    if (!j.url) return null;
    const size = typeof j.file_size === "string" ? Number(j.file_size) : j.file_size;
    return {
      url: j.url,
      mimeType: j.mime_type ?? "application/octet-stream",
      fileSize: Number.isFinite(size) ? (size as number) : null,
    };
  }

  /**
   * Upload bytes and get a media id back, for sending a voice note.
   *
   * WhatsApp renders audio/ogg with the Opus codec as a true voice note (waveform, press to
   * play). Other audio types arrive as a playable attachment instead, which is why tts.ts
   * verifies the container before we get here.
   */
  async uploadMedia(
    bytes: Uint8Array<ArrayBuffer>,
    mimeType: string,
    filename = "reply.ogg",
  ): Promise<string | null> {
    const form = new FormData();
    form.append("messaging_product", "whatsapp");
    form.append("type", mimeType);
    form.append("file", new Blob([bytes], { type: mimeType }), filename);

    const res = await this.#fetch(`${GRAPH()}/${this.#id}/media`, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.#token}` },
      body: form,
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`whatsapp media upload -> ${res.status}: ${text.slice(0, 300)}`);
    return (text ? JSON.parse(text) : {}).id ?? null;
  }

  /** Send a previously uploaded audio media id as a voice note. */
  async sendAudio(to: string, mediaId: string): Promise<string | null> {
    const out = await this.#post(`/${this.#id}/messages`, {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type: "audio",
      audio: { id: mediaId },
    });
    const msgs = out.messages as Array<{ id?: string }> | undefined;
    return msgs?.[0]?.id ?? null;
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

/**
 * Verify against several candidate app secrets.
 *
 * One webhook URL can serve several clients, and each client's WhatsApp app lives in their
 * own Business Manager with its own secret (the ownership rule). The client cannot be known
 * before the body is parsed, and the body must not be parsed before it is verified — so the
 * only correct order is to try each configured secret and accept if any matches. A payload
 * that matches none is rejected, exactly as before.
 */
export async function verifyAnySignature(
  rawBody: string,
  headerValue: string | null,
  appSecrets: string[],
): Promise<boolean> {
  for (const secret of appSecrets) {
    if (!secret) continue;
    if (await verifySignature(rawBody, headerValue, secret)) return true;
  }
  return false;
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
