/**
 * voice.ts — inbound voice note transcription (spec §10).
 *
 * A large share of this audience sends a voice note rather than typing, especially when
 * stranded at the roadside. Inbound audio is downloaded, transcribed, stored in
 * mc_messages.transcript and then processed as ordinary text. The reply is always TEXT.
 *
 * Outbound synthetic voice is deliberately NOT in v1 (§10.2):
 *  - Every reply in this system is a carefully hedged non-commitment. A synthetic human voice
 *    makes a hedge sound like a promise, which is exactly the liability G2-G4 exist to prevent.
 *  - It doubles the vendor stack for a channel where text is already native.
 *  - Text is searchable, reviewable and exportable; the KB requires every conversation to be
 *    logged and reviewable.
 *
 * `synthesize()` below is the seam that keeps that decision reversible without restructuring.
 */
import { env } from "./config.ts";
import type { WhatsApp } from "./whatsapp.ts";

export type SttProvider = "none" | "openai_compatible" | "deepgram";

export interface Transcription {
  text: string | null;
  confidence: number | null;
  provider: SttProvider;
  error: string | null;
}

export function sttProvider(): SttProvider {
  const v = env("STT_PROVIDER", "none").toLowerCase();
  return v === "openai_compatible" || v === "deepgram" ? v : "none";
}

/**
 * Below this, we do not trust the transcript. Spec §10.1: ask the customer to type the key
 * detail rather than guessing at it. On a roadside call a mis-heard location is dangerous.
 */
export const MIN_CONFIDENCE = Number(env("STT_MIN_CONFIDENCE", "0.6"));

/**
 * Transcribe a WhatsApp audio message.
 *
 * Vendor-agnostic on purpose: the STT account must be in the client's name (spec §0.2) and
 * the vendor is not chosen yet (pending.json -> stt_vendor). While STT_PROVIDER is unset this
 * returns an error, and the caller sends the approved "please type it" wording.
 */
export async function transcribeVoiceNote(
  wa: WhatsApp,
  mediaId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<Transcription> {
  const provider = sttProvider();
  if (provider === "none") {
    return {
      text: null,
      confidence: null,
      provider,
      error: "STT_PROVIDER is not configured (pending.json -> stt_vendor)",
    };
  }

  const media = await wa.mediaUrl(mediaId);
  if (!media) {
    return { text: null, confidence: null, provider, error: "could not resolve media url" };
  }
  const bytes = await wa.downloadMedia(media.url);
  if (!bytes || bytes.length === 0) {
    return { text: null, confidence: null, provider, error: "media download failed" };
  }

  try {
    return provider === "deepgram"
      ? await deepgram(bytes, media.mimeType, fetchImpl)
      : await openAiCompatible(bytes, media.mimeType, fetchImpl);
  } catch (e) {
    return {
      text: null,
      confidence: null,
      provider,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

/** Whisper-style multipart endpoint. Works with any OpenAI-compatible transcription host. */
async function openAiCompatible(
  bytes: Uint8Array<ArrayBuffer>,
  mimeType: string,
  fetchImpl: typeof fetch,
): Promise<Transcription> {
  const url = env("STT_ENDPOINT", "https://api.openai.com/v1/audio/transcriptions");
  const form = new FormData();
  form.append("file", new Blob([bytes], { type: mimeType }), "voice-note.ogg");
  form.append("model", env("STT_MODEL", "whisper-1"));
  form.append("response_format", "verbose_json");
  // Jamaican English. Leaving language unset makes short clips prone to mislabelling.
  form.append("language", env("STT_LANGUAGE", "en"));

  const res = await fetchImpl(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${env("STT_API_KEY")}` },
    body: form,
  });
  if (!res.ok) throw new Error(`stt ${res.status}: ${(await res.text()).slice(0, 200)}`);

  const j = await res.json() as {
    text?: string;
    segments?: Array<{ no_speech_prob?: number; avg_logprob?: number }>;
  };
  return {
    text: j.text?.trim() || null,
    confidence: confidenceFromSegments(j.segments),
    provider: "openai_compatible",
    error: null,
  };
}

/**
 * Whisper-family responses carry no confidence score. Derive one from the segment stats:
 * high no-speech probability or a very negative average logprob both mean "do not trust this".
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

async function deepgram(
  bytes: Uint8Array<ArrayBuffer>,
  mimeType: string,
  fetchImpl: typeof fetch,
): Promise<Transcription> {
  const url = new URL(env("STT_ENDPOINT", "https://api.deepgram.com/v1/listen"));
  url.searchParams.set("model", env("STT_MODEL", "nova-2"));
  url.searchParams.set("language", env("STT_LANGUAGE", "en"));
  url.searchParams.set("smart_format", "true");

  const res = await fetchImpl(url.toString(), {
    method: "POST",
    headers: { Authorization: `Token ${env("STT_API_KEY")}`, "Content-Type": mimeType },
    body: bytes,
  });
  if (!res.ok) throw new Error(`stt ${res.status}: ${(await res.text()).slice(0, 200)}`);

  const j = await res.json() as {
    results?: {
      channels?: Array<{ alternatives?: Array<{ transcript?: string; confidence?: number }> }>;
    };
  };
  const alt = j.results?.channels?.[0]?.alternatives?.[0];
  return {
    text: alt?.transcript?.trim() || null,
    confidence: alt?.confidence ?? null,
    provider: "deepgram",
    error: null,
  };
}

/** True when the transcript is good enough to act on. */
export function usable(t: Transcription): boolean {
  if (!t.text) return false;
  if (t.confidence === null) return true; // provider gave no score; the text is all we have
  return t.confidence >= MIN_CONFIDENCE;
}

// ---------------------------------------------------------------- outbound seam

/**
 * Outbound voice is NOT built in v1 — see the header. This stub exists so it can be added
 * later without restructuring: implement it, and the send path gains an audio branch.
 */
export function synthesize(_text: string): Promise<never> {
  return Promise.reject(
    new Error(
      "Outbound voice synthesis is deliberately not implemented in v1 (spec §10.2). " +
        "A synthetic human voice makes a hedged non-commitment sound like a promise.",
    ),
  );
}
