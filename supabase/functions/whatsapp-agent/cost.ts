/**
 * Cost accounting. mc_messages.cost_usd is not optional (spec §4) — the whole budget
 * conversation with this client depends on showing actual spend per conversation.
 *
 * Model rates are per million tokens. Cache writes bill at 1.25x base input, cache reads at
 * 0.10x. Override with env if Anthropic pricing moves; do not hard-fork the file.
 */
import { env } from "./config.ts";
import type { Usage } from "./types.ts";

const MTOK = 1_000_000;

export interface ModelRates {
  inputPerMTok: number;
  outputPerMTok: number;
  cacheWriteMultiplier: number;
  cacheReadMultiplier: number;
}

export function modelRates(): ModelRates {
  return {
    inputPerMTok: Number(env("PRICE_INPUT_PER_MTOK", "1.00")),
    outputPerMTok: Number(env("PRICE_OUTPUT_PER_MTOK", "5.00")),
    cacheWriteMultiplier: Number(env("PRICE_CACHE_WRITE_MULT", "1.25")),
    cacheReadMultiplier: Number(env("PRICE_CACHE_READ_MULT", "0.10")),
  };
}

/** USD cost of one Claude call. Uncached input excludes cached + cache-write tokens. */
export function modelCostUsd(u: Usage, r: ModelRates = modelRates()): number {
  const base = r.inputPerMTok / MTOK;
  return (
    u.input_tokens * base +
    u.cache_creation_input_tokens * base * r.cacheWriteMultiplier +
    u.cache_read_input_tokens * base * r.cacheReadMultiplier +
    u.output_tokens * (r.outputPerMTok / MTOK)
  );
}

/**
 * WhatsApp per-message cost. Service (customer-service-window) messages and free
 * entry-point conversations are 0 today; marketing/utility/authentication are billed per
 * message on the Jamaica rate card. From 1 October 2026 every outbound message is separately
 * billable, which is why templates.ts consolidates and caps follow-ups.
 */
export type BillableCategory =
  | "service"
  | "marketing"
  | "utility"
  | "authentication"
  | "free_entry_point"
  | "free";

export function whatsappCostUsd(cat: BillableCategory): number {
  switch (cat) {
    case "marketing":
      return Number(env("WA_RATE_MARKETING_USD", "0"));
    case "utility":
      return Number(env("WA_RATE_UTILITY_USD", "0"));
    case "authentication":
      return Number(env("WA_RATE_AUTH_USD", "0"));
    case "service":
      return Number(env("WA_RATE_SERVICE_USD", "0"));
    default:
      return 0;
  }
}

// ---------------------------------------------------------------- voice

/**
 * Whisper bills per minute of audio, rounded up to the second by OpenAI and billed to the
 * nearest second here. Default $0.006/minute.
 */
export function sttCostUsd(seconds: number | null): number {
  if (!seconds || seconds <= 0) return 0;
  const perMinute = Number(env("PRICE_STT_PER_MINUTE_USD", "0.006"));
  return (seconds / 60) * perMinute;
}

/**
 * ElevenLabs bills per character. The default is the Starter-tier effective rate
 * ($5 / 30,000 characters). Set PRICE_TTS_PER_1K_CHARS_USD from the plan the client is
 * actually on — this is an estimate, and the report labels it as one.
 */
export function ttsCostUsd(characters: number | null): number {
  if (!characters || characters <= 0) return 0;
  const per1k = Number(env("PRICE_TTS_PER_1K_CHARS_USD", "0.165"));
  return (characters / 1000) * per1k;
}

/** Everything one voice turn costs: transcription + model + synthesis + the WhatsApp message. */
export function voiceTurnCostUsd(input: {
  audioSeconds?: number | null;
  usage?: Usage | null;
  ttsCharacters?: number | null;
  waCategory?: BillableCategory | null;
}): number {
  return (
    sttCostUsd(input.audioSeconds ?? null) +
    (input.usage ? modelCostUsd(input.usage) : 0) +
    ttsCostUsd(input.ttsCharacters ?? null) +
    (input.waCategory ? whatsappCostUsd(input.waCategory) : 0)
  );
}

export function cacheHitRate(u: Usage): number {
  const total = u.input_tokens + u.cache_read_input_tokens + u.cache_creation_input_tokens;
  return total === 0 ? 0 : u.cache_read_input_tokens / total;
}

export function round8(n: number): number {
  return Math.round(n * 1e8) / 1e8;
}
