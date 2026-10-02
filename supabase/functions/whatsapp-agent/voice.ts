/**
 * voice.ts — inbound voice note transcription.
 *
 * A large share of this audience sends a voice note rather than typing, especially when
 * stranded at the roadside. Inbound audio is downloaded, transcribed, stored in
 * mc_messages.transcript, and then processed as ordinary text by the SAME pipeline a typed
 * message goes through. There is no second reply path.
 *
 * Three things here are deliberate:
 *
 *  - OpenAI Whisper is the default, behind a provider interface, so Deepgram can be swapped
 *    in per client by changing one env var.
 *  - A transcript below MIN_CONFIDENCE is treated as a failure, not as input. On a roadside
 *    call a mis-heard location is dangerous, so the agent asks the customer to type the key
 *    detail instead of guessing.
 *  - Length is capped BEFORE download. The webhook carries no duration, so the cap is applied
 *    to file_size against an assumed bitrate; the exact duration comes back from Whisper
 *    afterwards and is what gets billed.
 *
 * Outbound synthesis lives in tts.ts.
 */
import { clientEnv, env } from "./config.ts";
import type { ClientConfig } from "./types.ts";
import type { WhatsApp } from "./whatsapp.ts";

export type SttProvider = "none" | "whisper" | "openai_compatible" | "deepgram";

export type TranscriptionFailure =
  | "not_configured"
  | "too_long"
  | "media_unavailable"
  | "download_failed"
  | "provider_error"
  | "empty"
  | "low_confidence";

export interface Transcription {
  text: string | null;
  confidence: number | null;
  /** Exact audio length, when the provider reports it. Used for cost, not for the cap. */
  durationSeconds: number | null;
  bytes: number | null;
  provider: SttProvider;
  failure: TranscriptionFailure | null;
  error: string | null;
}

/**
 * Whisper is the default. `openai_compatible` is kept as an alias so an existing deployment
 * that set it keeps working.
 */
export function sttProvider(slug: string | null = null): SttProvider {
  const v = clientEnv(slug, "STT_PROVIDER", "whisper").toLowerCase();
  if (v === "none" || v === "off" || v === "disabled") return "none";
  if (v === "deepgram") return "deepgram";
  if (v === "openai_compatible" || v === "whisper" || v === "openai") return "whisper";
  return "whisper";
}

function sttKey(slug: string | null): string {
  return clientEnv(slug, "STT_API_KEY") || clientEnv(slug, "OPENAI_API_KEY");
}

/** Below this the transcript is not trusted. */
export function minConfidence(slug: string | null = null): number {
  const v = Number(clientEnv(slug, "STT_MIN_CONFIDENCE", "0.6"));
  return Number.isFinite(v) ? v : 0.6;
}

export function maxSeconds(slug: string | null = null): number {
  const v = Number(clientEnv(slug, "VOICE_MAX_SECONDS", "120"));
  return Number.isFinite(v) && v > 0 ? v : 120;
}

/**
 * WhatsApp voice notes are Opus mono, typically 16–24 kbps. The assumed rate converts the
 * length cap into a byte cap; set it higher to be more permissive.
 */
export function assumedBitrateKbps(slug: string | null = null): number {
  const v = Number(clientEnv(slug, "VOICE_ASSUMED_BITRATE_KBPS", "24"));
  return Number.isFinite(v) && v > 0 ? v : 24;
}

export function maxBytes(slug: string | null = null): number {
  return Math.round((maxSeconds(slug) * assumedBitrateKbps(slug) * 1000) / 8);
}

/** Byte size estimated back into seconds, for the "too long" message. */
export function estimateSeconds(bytes: number, slug: string | null = null): number {
  return Math.round((bytes * 8) / (assumedBitrateKbps(slug) * 1000));
}

function fail(
  provider: SttProvider,
  failure: TranscriptionFailure,
  error: string | null = null,
  extra: Partial<Transcription> = {},
): Transcription {
  return {
    text: null,
    confidence: null,
    durationSeconds: null,
    bytes: null,
    provider,
    failure,
    error,
    ...extra,
  };
}

export interface TranscribeOptions {
  slug?: string | null;
  client?: ClientConfig | null;
  fetchImpl?: typeof fetch;
}

/**
 * Transcribe a WhatsApp audio message.
 *
 * Never throws: every failure mode comes back as a `failure` the caller turns into approved
 * wording. A voice note must never take a conversation down.
 */
export async function transcribeVoiceNote(
  wa: WhatsApp,
  mediaId: string,
  opts: TranscribeOptions = {},
): Promise<Transcription> {
  const slug = opts.slug ?? null;
  const provider = sttProvider(slug);
  const fetchImpl = opts.fetchImpl ?? fetch;

  if (provider === "none") {
    return fail(provider, "not_configured", "STT_PROVIDER is set to none");
  }
  if (!sttKey(slug)) {
    return fail(provider, "not_configured", "STT_API_KEY / OPENAI_API_KEY is not set");
  }

  const media = await wa.mediaUrl(mediaId);
  if (!media) return fail(provider, "media_unavailable", "could not resolve media url");

  // Refuse before downloading: Whisper bills by audio length.
  const cap = maxBytes(slug);
  if (media.fileSize !== null && media.fileSize > cap) {
    return fail(provider, "too_long", `file_size ${media.fileSize} exceeds cap ${cap}`, {
      bytes: media.fileSize,
      durationSeconds: estimateSeconds(media.fileSize, slug),
    });
  }

  const bytes = await wa.downloadMedia(media.url);
  if (!bytes || bytes.length === 0) {
    return fail(provider, "download_failed", "media download returned no bytes");
  }
  // The declared size can be absent or wrong; the real bytes are authoritative.
  if (bytes.length > cap) {
    return fail(provider, "too_long", `downloaded ${bytes.length} exceeds cap ${cap}`, {
      bytes: bytes.length,
      durationSeconds: estimateSeconds(bytes.length, slug),
    });
  }

  let result: Transcription;
  try {
    result = provider === "deepgram"
      ? await deepgram(bytes, media.mimeType, slug, opts.client ?? null, fetchImpl)
      : await whisper(bytes, media.mimeType, slug, opts.client ?? null, fetchImpl);
  } catch (e) {
    return fail(provider, "provider_error", e instanceof Error ? e.message : String(e), {
      bytes: bytes.length,
    });
  }

  result.bytes = bytes.length;
  if (!result.text) return { ...result, failure: "empty", error: "provider returned no text" };

  const floor = minConfidence(slug);
  if (result.confidence !== null && result.confidence < floor) {
    return {
      ...result,
      failure: "low_confidence",
      error: `confidence ${result.confidence} < ${floor}`,
    };
  }

  // Over the cap by exact duration, even though the byte estimate let it through.
  if (result.durationSeconds !== null && result.durationSeconds > maxSeconds(slug)) {
    return {
      ...result,
      text: null,
      failure: "too_long",
      error: `duration ${result.durationSeconds}s`,
    };
  }
  return result;
}

// ---------------------------------------------------------------- whisper

/**
 * OpenAI Whisper, or any OpenAI-compatible transcription host.
 *
 * `prompt` is the lever that matters for this audience: it biases Whisper toward Jamaican
 * English, Patois and local place names. It is a hint, not a constraint — it does not filter
 * the output, so a mis-hint degrades accuracy but cannot invent content.
 */
async function whisper(
  bytes: Uint8Array<ArrayBuffer>,
  mimeType: string,
  slug: string | null,
  client: ClientConfig | null,
  fetchImpl: typeof fetch,
): Promise<Transcription> {
  const url = clientEnv(slug, "STT_ENDPOINT", "https://api.openai.com/v1/audio/transcriptions");
  const hint = client?.stt?.prompt_hint ?? env("STT_PROMPT_HINT", "");

  const form = new FormData();
  form.append("file", new Blob([bytes], { type: mimeType }), "voice-note.ogg");
  form.append("model", clientEnv(slug, "STT_MODEL", "whisper-1"));
  form.append("response_format", "verbose_json");
  // Leaving language unset makes short clips prone to being mislabelled as another language.
  form.append("language", client?.stt?.language ?? clientEnv(slug, "STT_LANGUAGE", "en"));
  if (hint) form.append("prompt", hint);

  const res = await fetchImpl(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${sttKey(slug)}` },
    body: form,
  });
  if (!res.ok) throw new Error(`stt ${res.status}: ${(await res.text()).slice(0, 200)}`);

  const j = await res.json() as {
    text?: string;
    duration?: number | string;
    segments?: Array<{ no_speech_prob?: number; avg_logprob?: number }>;
  };
  const duration = typeof j.duration === "string" ? Number(j.duration) : j.duration;
  return {
    text: j.text?.trim() || null,
    confidence: confidenceFromSegments(j.segments),
    durationSeconds: Number.isFinite(duration) ? Math.round(duration as number) : null,
    bytes: null,
    provider: "whisper",
    failure: null,
    error: null,
  };
}

/**
 * Whisper responses carry no confidence score. Derive one from the segment stats: a high
 * no-speech probability or a very negative average logprob both mean "do not trust this".
 */
export function confidenceFromSegments(
  segments?: Array<{ no_speech_prob?: number; avg_logprob?: number }>,
): number | null {
  if (!segments?.length) return null;
  let worst = 1;
  for (const s of segments) {
    const noSpeech = 1 - (s.no_speech_prob ?? 0);
    // avg_logprob is typically -0.1 (clean) to -1.5 (noise); map onto 0..1.
    const logprob = Math.max(0, Math.min(1, 1 + (s.avg_logprob ?? -0.2) / 1.5));
    worst = Math.min(worst, noSpeech, logprob);
  }
  return Math.round(worst * 100) / 100;
}

// ---------------------------------------------------------------- deepgram

async function deepgram(
  bytes: Uint8Array<ArrayBuffer>,
  mimeType: string,
  slug: string | null,
  client: ClientConfig | null,
  fetchImpl: typeof fetch,
): Promise<Transcription> {
  const url = new URL(clientEnv(slug, "STT_ENDPOINT", "https://api.deepgram.com/v1/listen"));
  url.searchParams.set("model", clientEnv(slug, "STT_MODEL", "nova-2"));
  url.searchParams.set("language", client?.stt?.language ?? clientEnv(slug, "STT_LANGUAGE", "en"));
  url.searchParams.set("smart_format", "true");
  const hint = client?.stt?.prompt_hint ?? env("STT_PROMPT_HINT", "");
  // Deepgram boosts individual terms rather than taking a free-text prompt.
  for (const term of keywordsFromHint(hint)) url.searchParams.append("keywords", term);

  const res = await fetchImpl(url.toString(), {
    method: "POST",
    headers: { Authorization: `Token ${sttKey(slug)}`, "Content-Type": mimeType },
    body: bytes,
  });
  if (!res.ok) throw new Error(`stt ${res.status}: ${(await res.text()).slice(0, 200)}`);

  const j = await res.json() as {
    metadata?: { duration?: number };
    results?: {
      channels?: Array<{ alternatives?: Array<{ transcript?: string; confidence?: number }> }>;
    };
  };
  const alt = j.results?.channels?.[0]?.alternatives?.[0];
  return {
    text: alt?.transcript?.trim() || null,
    confidence: alt?.confidence ?? null,
    durationSeconds: j.metadata?.duration ? Math.round(j.metadata.duration) : null,
    bytes: null,
    provider: "deepgram",
    failure: null,
    error: null,
  };
}

/** Pull boostable single words out of the free-text Whisper hint, for Deepgram's keywords. */
export function keywordsFromHint(hint: string, limit = 40): string[] {
  if (!hint) return [];
  const words = hint
    .split(/[^A-Za-z']+/)
    .filter((w) => w.length >= 3 && /^[A-Z]/.test(w));
  return [...new Set(words)].slice(0, limit);
}

/** True when the transcript is good enough to act on. */
export function usable(t: Transcription): boolean {
  return t.failure === null && !!t.text;
}

/** Which approved message answers this failure. */
export function failureMessageKey(t: Transcription): string {
  switch (t.failure) {
    case "too_long":
      return "voice_too_long";
    case "not_configured":
      return "voice_unavailable";
    default:
      return "transcription_failed";
  }
}
