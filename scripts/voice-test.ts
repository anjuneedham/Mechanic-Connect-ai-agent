#!/usr/bin/env -S deno run --allow-net --allow-env --allow-read --allow-write
/**
 * voice-test.ts — run the whole voice pipeline locally, without WhatsApp.
 *
 *   # full round trip from a real voice note
 *   deno task voice-test -- --file sample.ogg
 *
 *   # skip transcription and test the reply + guardrails + TTS from text
 *   deno task voice-test -- --text "mi car dead pon the highway"
 *
 *   # force a spoken reply even though the client config has it off
 *   deno task voice-test -- --text "what is the inspection" --speak --out reply.ogg
 *
 *   # no API keys at all: exercises shaping, guardrails and the cost model only
 *   deno task voice-test -- --text "so the man coming or not?" --offline
 *
 * Getting a sample .ogg: send yourself a WhatsApp voice note, then Export chat → attach
 * media. WhatsApp exports voice notes as .opus/.ogg, which is exactly what the Cloud API
 * delivers.
 *
 * Stages: transcribe → classify → agent → guardrails → TTS → cost. Each prints its own
 * result, so a failure tells you which stage broke.
 */
import { bundledConfig, env, knownSlugs } from "../supabase/functions/whatsapp-agent/config.ts";
import {
  classify,
  classifyRoadsideProblem,
} from "../supabase/functions/whatsapp-agent/classify.ts";
import { Agent, type TurnState } from "../supabase/functions/whatsapp-agent/agent.ts";
import { applyGuardrails } from "../supabase/functions/whatsapp-agent/guardrails.ts";
import {
  isOggOpus,
  shouldSpeak,
  ttsProvider,
  voiceSafeText,
} from "../supabase/functions/whatsapp-agent/tts.ts";
import {
  confidenceFromSegments,
  estimateSeconds,
  maxBytes,
  maxSeconds,
  minConfidence,
  sttProvider,
} from "../supabase/functions/whatsapp-agent/voice.ts";
import {
  modelCostUsd,
  round8,
  sttCostUsd,
  ttsCostUsd,
} from "../supabase/functions/whatsapp-agent/cost.ts";
import {
  nextOpenDescription,
  openState,
  promoActive,
  promoState,
} from "../supabase/functions/whatsapp-agent/hours.ts";
import type { Usage } from "../supabase/functions/whatsapp-agent/types.ts";

const arg = (n: string): string | null => {
  const i = Deno.args.indexOf(`--${n}`);
  return i >= 0 ? Deno.args[i + 1] ?? null : null;
};
const has = (n: string) => Deno.args.includes(`--${n}`);

const slug = arg("client") ?? (env("DEFAULT_CLIENT_SLUG") || knownSlugs()[0]);
const cfg = bundledConfig(slug);
const offline = has("offline");
const file = arg("file");
const inlineText = arg("text");
const outPath = arg("out");
const forceSpeak = has("speak");

const hr = (t: string) => console.log(`\n${"─".repeat(72)}\n${t}\n${"─".repeat(72)}`);
const kv = (k: string, v: unknown) => console.log(`  ${k.padEnd(26, ".")} ${v}`);

if (!file && !inlineText) {
  console.error(
    "Give me something to work with:\n" +
      "  --file sample.ogg     a real voice note (runs transcription)\n" +
      '  --text "..."          skip transcription and start from text\n',
  );
  Deno.exit(2);
}

hr(`CLIENT: ${cfg.client.name} (${slug})`);
kv("knowledge base", `${cfg.knowledgeBase.length} chars, placeholder=${cfg.kbIsPlaceholder}`);
kv("business hours", openState(cfg.client) === "unknown" ? "UNSUPPLIED" : openState(cfg.client));
if (openState(cfg.client) === "closed") kv("reopens", nextOpenDescription(cfg.client));
kv("promo", `${promoState(cfg.client)} (quotable: ${promoActive(cfg.client)})`);
kv("voice replies", cfg.client.voice?.reply_with_voice ? "ON" : "off");
kv("stt provider", `${sttProvider(slug)} (min confidence ${minConfidence(slug)})`);
kv("length cap", `${maxSeconds(slug)}s ≈ ${maxBytes(slug)} bytes`);

// ------------------------------------------------------------------ 1. transcribe

let transcript = inlineText ?? "";
let audioSeconds: number | null = null;

if (file) {
  hr("STAGE 1 — TRANSCRIBE");
  const bytes = await Deno.readFile(file);
  kv("file", file);
  kv("bytes", bytes.length);
  kv("container", isOggOpus(bytes) ? "Ogg (as WhatsApp sends)" : "not Ogg — may still work");
  kv("estimated length", `${estimateSeconds(bytes.length, slug)}s`);

  if (bytes.length > maxBytes(slug)) {
    console.log(
      `\n  REFUSED: over the ${maxSeconds(slug)}s cap. In production the customer gets the ` +
        `approved "send a shorter one" reply and nothing is paid to transcribe it.`,
    );
    Deno.exit(0);
  }
  if (offline) {
    console.log("\n  --offline: skipping the STT call.");
    transcript = inlineText ?? "(no transcript — pass --text to continue offline)";
  } else {
    const key = env("STT_API_KEY") || env("OPENAI_API_KEY");
    if (!key) {
      console.error("\n  STT_API_KEY / OPENAI_API_KEY is not set. Add it, or use --offline.");
      Deno.exit(2);
    }
    const form = new FormData();
    form.append("file", new Blob([bytes], { type: "audio/ogg" }), "voice-note.ogg");
    form.append("model", env("STT_MODEL", "whisper-1"));
    form.append("response_format", "verbose_json");
    form.append("language", cfg.client.stt?.language ?? "en");
    if (cfg.client.stt?.prompt_hint) form.append("prompt", cfg.client.stt.prompt_hint);

    const res = await fetch(env("STT_ENDPOINT", "https://api.openai.com/v1/audio/transcriptions"), {
      method: "POST",
      headers: { Authorization: `Bearer ${key}` },
      body: form,
    });
    if (!res.ok) {
      console.error(`\n  STT FAILED ${res.status}: ${(await res.text()).slice(0, 300)}`);
      console.error("  In production this sends the approved 'please type it' reply.");
      Deno.exit(1);
    }
    const j = await res.json() as {
      text?: string;
      duration?: number;
      segments?: Array<{ no_speech_prob?: number; avg_logprob?: number }>;
    };
    transcript = j.text?.trim() ?? "";
    audioSeconds = j.duration ? Math.round(j.duration) : null;
    const conf = confidenceFromSegments(j.segments);
    kv("duration", `${audioSeconds}s`);
    kv("confidence", `${conf} (floor ${minConfidence(slug)})`);
    kv("transcript", `"${transcript}"`);
    if (conf !== null && conf < minConfidence(slug)) {
      console.log("\n  BELOW THE FLOOR: production would ask the customer to type instead.");
    }
  }
} else {
  hr("STAGE 1 — TRANSCRIBE (skipped, --text supplied)");
  kv("transcript", `"${transcript}"`);
}

if (!transcript.trim()) {
  console.error("\nNo transcript to work with.");
  Deno.exit(1);
}

// ------------------------------------------------------------------ 2. classify

hr("STAGE 2 — CLASSIFY");
const cls = classify(transcript);
kv("lead type", cls.leadType);
kv("campaign tag", cls.campaignTag ?? "(none)");
kv("roadside", cls.roadside);
if (cls.roadside) kv("problem category", classifyRoadsideProblem(transcript));
kv("emergency signal", cls.emergency);
kv("human requested", cls.humanRequested);
kv("complaint", cls.complaint);

if (cls.roadside) {
  const opener = (cfg.approvedMessages as Record<string, { text?: string }>)
    .roadside_safety_opener?.text;
  console.log(
    "\n  ROADSIDE: production sends the KB §5 safety opener as the FIRST message, verbatim,\n" +
      "  before the model is consulted:\n",
  );
  console.log(`  "${opener}"`);
}

// ------------------------------------------------------------------ 3. agent

hr("STAGE 3 — AGENT");
let draft = "";
let usage: Usage | null = null;

if (offline || !env("ANTHROPIC_API_KEY")) {
  console.log(
    offline
      ? "  --offline: skipping the model call."
      : "  ANTHROPIC_API_KEY is not set — skipping the model call.",
  );
  draft = arg("draft") ??
    "I can help with that. What is the year, make and model of the vehicle?";
  kv("stand-in draft", `"${draft}"`);
} else {
  const state: TurnState = {
    leadType: cls.leadType,
    leadStatus: "New",
    captured: {},
    vehicle: null,
    customerName: null,
    parish: null,
    roadsideOpenerSent: cls.roadside,
    windowOpen: true,
    voiceMode: forceSpeak || !!cfg.client.voice?.reply_with_voice,
    inboundWasVoice: !!file,
  };
  const res = await new Agent(undefined, undefined, slug).generate({
    cfg,
    state,
    messages: [{ role: "user", content: transcript }],
  });
  draft = res.text;
  usage = res.usage;
  kv("model", res.model);
  kv("latency", `${res.latencyMs}ms`);
  kv("cache read", `${res.usage.cache_read_input_tokens} tokens`);
  kv("tools called", res.toolCalls.map((t) => t.name).join(", ") || "(none)");
  console.log(`\n  DRAFT:\n  "${draft}"`);
}

// ------------------------------------------------------------------ 4. guardrails

hr("STAGE 4 — GUARDRAILS");
const approvedTexts: string[] = [];
for (const v of Object.values(cfg.approvedMessages as Record<string, { text?: unknown }>)) {
  if (typeof v?.text === "string" && v.text) approvedTexts.push(v.text);
}
const check = applyGuardrails(draft, {
  facts: cfg.approvedFacts,
  leadType: cls.leadType,
  handoffConfirmed: false,
  confirmed: {},
  approvedTexts,
  promoActive: promoActive(cfg.client),
});
kv("verdict", check.ok ? "PASS" : "BLOCKED");
for (const v of check.violations) console.log(`  [${v.rule}] "${v.matched}" — ${v.detail}`);
if (!check.ok) {
  console.log(
    "\n  In production this draft is never sent: it regenerates once with the rule injected,\n" +
      "  then falls back to approved wording and raises a Priority 3.",
  );
}

// ------------------------------------------------------------------ 5. tts

hr("STAGE 5 — VOICE REPLY");
const clientForSpeech = forceSpeak
  ? {
    ...cfg.client,
    voice: {
      ...cfg.client.voice,
      reply_with_voice: true,
      voice_id: cfg.client.voice?.voice_id ?? env("ELEVENLABS_VOICE_ID"),
    },
  }
  : cfg.client;

const decision = shouldSpeak(draft, clientForSpeech);
kv("would speak", decision.speak);
kv("reason", decision.reason);
if (decision.speak || forceSpeak) {
  console.log(
    `\n  SPOKEN FORM:\n  "${voiceSafeText(draft, clientForSpeech.voice?.max_spoken_options ?? 3)}"`,
  );
}

let ttsChars = 0;
if (decision.speak && !offline) {
  const provider = ttsProvider(slug);
  if (!provider) {
    console.log("\n  TTS_PROVIDER is none — nothing to synthesise.");
  } else {
    const result = await provider.synthesize(decision.text, { slug, client: clientForSpeech });
    if (result.ok) {
      ttsChars = result.synthesis.characters;
      kv("bytes", result.synthesis.bytes.length);
      kv("mime", result.synthesis.mimeType);
      kv("ogg container", isOggOpus(result.synthesis.bytes) ? "yes — sends as a voice note" : "NO");
      if (outPath) {
        await Deno.writeFile(outPath, result.synthesis.bytes);
        kv("written", outPath);
        console.log("\n  Play it, then send it to yourself on WhatsApp to confirm it renders");
        console.log("  as a voice note rather than a file attachment.");
      } else {
        console.log("\n  Pass --out reply.ogg to save the audio.");
      }
    } else {
      kv("result", `FAILED (${result.failure})`);
      kv("error", result.error);
      console.log("\n  Production falls back to sending the reply as text.");
    }
  }
} else if (offline) {
  console.log("\n  --offline: skipping synthesis.");
}

// ------------------------------------------------------------------ 6. cost

hr("STAGE 6 — COST FOR THIS TURN");
const stt = sttCostUsd(audioSeconds);
const model = usage ? modelCostUsd(usage) : 0;
const tts = ttsCostUsd(ttsChars);
kv("transcription", `$${round8(stt).toFixed(6)}  (${audioSeconds ?? 0}s)`);
kv("model", `$${round8(model).toFixed(6)}`);
kv("synthesis", `$${round8(tts).toFixed(6)}  (${ttsChars} chars)`);
kv("whatsapp message", "$0.000000  (service window)");
kv("TURN TOTAL", `$${round8(stt + model + tts).toFixed(6)}`);
console.log("");
