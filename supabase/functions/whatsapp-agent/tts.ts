/**
 * tts.ts — outbound voice replies (off by default, per client).
 *
 * Why it is off by default, and why that default should be respected: every reply in this
 * system is a carefully hedged non-commitment. A synthetic human voice makes a hedge sound
 * like a promise, which is precisely the liability guardrails G2–G4 exist to prevent. A client
 * turns it on knowingly, per client, in client.json.
 *
 * Two hard constraints shape this module:
 *
 *  1. Supabase Edge Functions are Deno isolates — there is no ffmpeg and no subprocess, so we
 *     cannot transcode. WhatsApp only renders audio/ogg with the Opus codec as a true voice
 *     note, so ElevenLabs must return exactly that (`output_format=opus_48000_*`; its own
 *     default is mp3). `isOggOpus()` verifies the bytes before we send, and anything else
 *     falls back to text rather than shipping a broken voice note.
 *  2. Spoken text is not written text. The KB §3 menu is emoji-led and nine items long, which
 *     is unusable aloud, so `voiceSafeText()` strips emoji and markdown and trims the option
 *     list to at most three. Links are never spoken — a reply containing one goes out as text.
 */
import { clientEnv } from "./config.ts";
import type { ClientConfig } from "./types.ts";

export type TtsProviderName = "none" | "elevenlabs";

export interface Synthesis {
  bytes: Uint8Array<ArrayBuffer>;
  mimeType: string;
  /** Billed unit for every TTS vendor. */
  characters: number;
  provider: TtsProviderName;
  voiceId: string;
}

export interface TtsFailure {
  failure: "not_configured" | "provider_error" | "unsupported_format" | "empty";
  error: string;
}

export type TtsResult = { ok: true; synthesis: Synthesis } | { ok: false } & TtsFailure;

/** The seam that keeps the vendor swappable, exactly as SttProvider does for inbound. */
export interface TtsProvider {
  readonly name: TtsProviderName;
  synthesize(text: string, opts: SynthesizeOptions): Promise<TtsResult>;
}

export interface SynthesizeOptions {
  slug: string | null;
  client: ClientConfig | null;
  fetchImpl?: typeof fetch;
}

// ---------------------------------------------------------------- text shaping

/** Emoji, pictographs, variation selectors and zero-width joiners. */
const RE_EMOJI =
  /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE00}-\u{FE0F}\u{1F1E6}-\u{1F1FF}\u{200D}\u{20E3}\u{2190}-\u{21FF}\u{2300}-\u{23FF}]/gu;

const RE_URL = /\bhttps?:\/\/\S+|\bwww\.\S+|\b[a-z0-9-]+\.(?:com|net|org|io|app)\b\S*/i;

export function hasLink(text: string): boolean {
  return RE_URL.test(text);
}

export function stripEmoji(text: string): string {
  return text.replace(RE_EMOJI, "").replace(/[ \t]{2,}/g, " ");
}

/** A line that reads as a list option: "• x", "- x", "1. x", "🚨 x". */
function isOptionLine(line: string): boolean {
  return /^\s*(?:[-*•·]|\d{1,2}[.)])\s+\S/.test(line) || /^\s*[\u{1F000}-\u{1FAFF}]/u.test(line);
}

function optionText(line: string): string {
  return stripEmoji(line)
    .replace(/^\s*(?:[-*•·]|\d{1,2}[.)])\s*/, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** "a", "b" and "c" — spoken lists need conjunctions, not bullets. */
export function joinSpoken(items: string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  if (items.length === 2) return `${items[0]} or ${items[1]}`;
  return `${items.slice(0, -1).join(", ")}, or ${items[items.length - 1]}`;
}

/**
 * Turn a written WhatsApp reply into something that works read aloud.
 *
 * Collapses a bulleted menu into one spoken sentence with at most `maxOptions` choices,
 * strips emoji and markdown emphasis, and normalises the currency shorthand the KB uses —
 * "J$1,500" is read as "1,500 Jamaican dollars", not "jay dollar one five zero zero".
 */
export function voiceSafeText(text: string, maxOptions = 3): string {
  const lines = text.split(/\r?\n/);
  const out: string[] = [];
  let options: string[] = [];

  const flush = () => {
    if (!options.length) return;
    const kept = options.slice(0, maxOptions);
    const more = options.length > kept.length;
    out.push(
      `${joinSpoken(kept)}${
        more ? ". Tell me if you need something else and I'll go from there" : ""
      }.`,
    );
    options = [];
  };

  for (const line of lines) {
    if (isOptionLine(line)) {
      const t = optionText(line);
      if (t) options.push(t);
      continue;
    }
    flush();
    const clean = stripEmoji(line).trim();
    if (clean) out.push(clean);
  }
  flush();

  return out
    .join(" ")
    .replace(/\bJ\$\s?([\d,]+)/g, "$1 Jamaican dollars")
    .replace(/\bUS\$\s?([\d,]+)/g, "$1 US dollars")
    .replace(/\$\s?([\d,]+)/g, "$1 dollars")
    .replace(/[*_`#>]/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export interface SpeakDecision {
  speak: boolean;
  reason: string;
  text: string;
}

/**
 * Whether this particular reply should be spoken.
 *
 * Even with voice enabled, three replies stay as text: one containing a link (useless as
 * audio, and splitting into voice-plus-text would double the per-message bill), one that is
 * too long to listen to, and an empty one.
 */
export function shouldSpeak(text: string, client: ClientConfig | null): SpeakDecision {
  const v = client?.voice;
  const maxChars = v?.max_reply_chars ?? 600;
  const maxOptions = v?.max_spoken_options ?? 3;

  if (!v?.reply_with_voice) return { speak: false, reason: "voice replies disabled", text };
  if (!v.voice_id) return { speak: false, reason: "no voice_id configured", text };
  if (!text.trim()) return { speak: false, reason: "empty reply", text };
  if (hasLink(text)) return { speak: false, reason: "reply contains a link", text };

  const spoken = voiceSafeText(text, maxOptions);
  if (!spoken) return { speak: false, reason: "nothing left after shaping", text };
  if (spoken.length > maxChars) {
    return { speak: false, reason: `spoken length ${spoken.length} > ${maxChars}`, text };
  }
  return { speak: true, reason: "ok", text: spoken };
}

// ---------------------------------------------------------------- container check

/** An Ogg stream starts with the capture pattern "OggS". */
export function isOggOpus(bytes: Uint8Array): boolean {
  if (bytes.length < 4) return false;
  return bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53;
}

// ---------------------------------------------------------------- elevenlabs

export class ElevenLabs implements TtsProvider {
  readonly name: TtsProviderName = "elevenlabs";

  async synthesize(text: string, opts: SynthesizeOptions): Promise<TtsResult> {
    const { slug, client } = opts;
    const fetchImpl = opts.fetchImpl ?? fetch;
    const key = clientEnv(slug, "ELEVENLABS_API_KEY");
    const voiceId = client?.voice?.voice_id ?? clientEnv(slug, "ELEVENLABS_VOICE_ID");

    if (!key) {
      return { ok: false, failure: "not_configured", error: "ELEVENLABS_API_KEY is not set" };
    }
    if (!voiceId) return { ok: false, failure: "not_configured", error: "no voice_id configured" };
    if (!text.trim()) return { ok: false, failure: "empty", error: "nothing to speak" };

    // opus_48000_* is what WhatsApp renders as a voice note. The API default is mp3.
    const format = client?.voice?.output_format ??
      clientEnv(slug, "ELEVENLABS_OUTPUT_FORMAT", "opus_48000_64");
    const modelId = client?.voice?.model_id ??
      clientEnv(slug, "ELEVENLABS_MODEL_ID", "eleven_turbo_v2_5");
    const base = clientEnv(
      slug,
      "ELEVENLABS_ENDPOINT",
      "https://api.elevenlabs.io/v1/text-to-speech",
    );
    const url = `${base}/${encodeURIComponent(voiceId)}?output_format=${
      encodeURIComponent(format)
    }`;

    let res: Response;
    try {
      res = await fetchImpl(url, {
        method: "POST",
        headers: { "xi-api-key": key, "Content-Type": "application/json", Accept: "audio/ogg" },
        body: JSON.stringify({ text, model_id: modelId }),
      });
    } catch (e) {
      return {
        ok: false,
        failure: "provider_error",
        error: e instanceof Error ? e.message : String(e),
      };
    }

    if (!res.ok) {
      return {
        ok: false,
        failure: "provider_error",
        error: `elevenlabs ${res.status}: ${(await res.text()).slice(0, 200)}`,
      };
    }

    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length === 0) {
      return { ok: false, failure: "empty", error: "provider returned no audio" };
    }
    if (!isOggOpus(bytes)) {
      // Rather than send something WhatsApp will not render as a voice note, fall back to
      // text. Transcoding is not possible here — no ffmpeg in an edge isolate.
      return {
        ok: false,
        failure: "unsupported_format",
        error: `expected an Ogg container for voice-note playback, got ` +
          `${res.headers.get("content-type") ?? "unknown"} with output_format=${format}`,
      };
    }

    return {
      ok: true,
      synthesis: {
        bytes,
        mimeType: "audio/ogg",
        characters: text.length,
        provider: "elevenlabs",
        voiceId,
      },
    };
  }
}

export function ttsProvider(slug: string | null = null): TtsProvider | null {
  const name = clientEnv(slug, "TTS_PROVIDER", "elevenlabs").toLowerCase();
  if (name === "none" || name === "off" || name === "disabled") return null;
  return new ElevenLabs();
}

/**
 * Kept from v1 as the old outbound seam. Real synthesis now lives on TtsProvider; this stays
 * so any existing import keeps compiling and points at the replacement.
 *
 * @deprecated use ttsProvider()?.synthesize()
 */
export function synthesize(_text: string): Promise<never> {
  return Promise.reject(
    new Error("synthesize() is replaced by ttsProvider()?.synthesize() — see tts.ts"),
  );
}
