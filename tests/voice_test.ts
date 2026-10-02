/**
 * Voice pipeline tests.
 *
 * The seven behaviours asked for, plus the failure modes that cost money or mislead a
 * customer: the length cap, the non-Ogg fallback, and client routing.
 *
 * Everything runs offline. `fetch` is stubbed for the STT call; the Cloud API, the database
 * and the model are the fakes in _fakes.ts.
 */
import { assert, assertEquals, assertFalse } from "./_assert.ts";
import {
  adminEcho,
  config,
  configWithClient,
  fakeAgent,
  FakeDb,
  fakeTts,
  FakeWhatsApp,
  inboundAudio,
  inboundText,
} from "./_fakes.ts";
import { handlePayload } from "../supabase/functions/whatsapp-agent/index.ts";
import { approvedMessage, resolveClientSlug } from "../supabase/functions/whatsapp-agent/config.ts";
import { applyGuardrails } from "../supabase/functions/whatsapp-agent/guardrails.ts";
import {
  hasLink,
  isOggOpus,
  joinSpoken,
  shouldSpeak,
  stripEmoji,
  voiceSafeText,
} from "../supabase/functions/whatsapp-agent/tts.ts";
import {
  estimateSeconds,
  keywordsFromHint,
  maxBytes,
  sttProvider,
} from "../supabase/functions/whatsapp-agent/voice.ts";
import {
  hoursKnown,
  nextOpenDescription,
  openState,
  promoActive,
  promoState,
} from "../supabase/functions/whatsapp-agent/hours.ts";
import { sttCostUsd, ttsCostUsd } from "../supabase/functions/whatsapp-agent/cost.ts";
import type { LoadedConfig } from "../supabase/functions/whatsapp-agent/config.ts";

const CUST = "18765559001";
const ADMIN = "18765551111";
const baseCfg = config();

function rig(
  script: Parameters<typeof fakeAgent>[0],
  opts: { cfg?: LoadedConfig; tts?: ReturnType<typeof fakeTts> | null; admin?: string | null } = {},
) {
  const db = new FakeDb();
  const wa = new FakeWhatsApp();
  const { agent, calls } = fakeAgent(script);
  const cfg = opts.cfg ?? baseCfg;
  const tts = opts.tts === undefined ? null : opts.tts;
  return {
    db,
    wa,
    agent,
    calls,
    tts,
    deps: {
      db,
      cfg,
      wa,
      agent,
      tts,
      adminWaId: opts.admin === undefined ? ADMIN : opts.admin,
    },
  };
}

/** Run a body with Whisper configured and `fetch` answering as the STT endpoint. */
async function withStt(
  response: Record<string, unknown> | { status: number },
  body: () => Promise<void>,
) {
  const original = globalThis.fetch;
  Deno.env.set("STT_PROVIDER", "whisper");
  Deno.env.set("STT_API_KEY", "sk-fake");
  globalThis.fetch = ((_u: string | URL | Request) => {
    if ("status" in response && typeof response.status === "number") {
      return Promise.resolve(new Response("stt is down", { status: response.status }));
    }
    return Promise.resolve(
      new Response(JSON.stringify(response), {
        headers: { "content-type": "application/json" },
      }),
    );
  }) as typeof fetch;
  try {
    await body();
  } finally {
    globalThis.fetch = original;
    Deno.env.delete("STT_PROVIDER");
    Deno.env.delete("STT_API_KEY");
  }
}

const goodTranscript = (text: string, duration = 7) => ({
  text,
  duration,
  segments: [{ no_speech_prob: 0.01, avg_logprob: -0.2 }],
});

// ==================================================================== 1. detection

Deno.test("audio messages are detected and routed to transcription, text is not", async () => {
  const r = rig([{ text: "Thanks — what is the year, make and model?" }]);
  await withStt(goodTranscript("mi need a part for a 2012 Toyota Fit"), async () => {
    await handlePayload(inboundAudio(CUST), r.deps);
  });

  const inbound = r.db.rows("mc_messages").find((m) => m.direction === "inbound")!;
  assertEquals(inbound.msg_type, "audio");
  assertEquals(inbound.transcript, "mi need a part for a 2012 Toyota Fit");
  assertEquals(inbound.audio_seconds, 7);
  assert((inbound.audio_bytes as number) > 0);
  assertEquals(inbound.stt_provider, "whisper");

  // A text message must never touch the voice path.
  const r2 = rig([{ text: "Sure." }]);
  await handlePayload(inboundText(CUST, "hello"), r2.deps);
  const inbound2 = r2.db.rows("mc_messages").find((m) => m.direction === "inbound")!;
  assertEquals(inbound2.transcript, null);
  assertEquals(inbound2.stt_provider, null);
  assertEquals(inbound2.stt_cost_usd, 0);
});

Deno.test("the transcript is fed into the same pipeline a typed message uses", async () => {
  const r = rig([{ text: "Understood. What is the year, make and model?" }]);
  await withStt(goodTranscript("i want to book the inspection"), async () => {
    await handlePayload(inboundAudio(CUST), r.deps);
  });

  // The model saw the transcript as an ordinary user turn.
  assertEquals(r.calls.length, 1);
  const lastUser = r.calls[0].messages.at(-1)!;
  assertEquals(lastUser.role, "user");
  assert(String(lastUser.content).includes("book the inspection"));

  // And the lead was classified from it, exactly as for text.
  assertEquals(r.db.rows("mc_conversations")[0].lead_type, "INSPECTION_LEAD");
  assertEquals(r.db.rows("mc_conversations")[0].campaign_tag, "INS");
});

Deno.test("Whisper is the default provider, with Deepgram swappable per client", () => {
  assertEquals(sttProvider(), "whisper");
  Deno.env.set("STT_PROVIDER", "deepgram");
  try {
    assertEquals(sttProvider(), "deepgram");
  } finally {
    Deno.env.delete("STT_PROVIDER");
  }
  Deno.env.set("STT_PROVIDER_MECHANIC_CONNECT", "deepgram");
  try {
    assertEquals(sttProvider("mechanic-connect"), "deepgram");
    assertEquals(sttProvider("some-other-client"), "whisper");
  } finally {
    Deno.env.delete("STT_PROVIDER_MECHANIC_CONNECT");
  }
  // The old v1 value keeps working.
  Deno.env.set("STT_PROVIDER", "openai_compatible");
  try {
    assertEquals(sttProvider(), "whisper");
  } finally {
    Deno.env.delete("STT_PROVIDER");
  }
});

Deno.test("the Patois hint reaches Whisper, and converts to Deepgram keywords", async () => {
  let sentPrompt: string | null = null;
  const original = globalThis.fetch;
  Deno.env.set("STT_PROVIDER", "whisper");
  Deno.env.set("STT_API_KEY", "sk-fake");
  globalThis.fetch = ((_u: string | URL | Request, init?: RequestInit) => {
    const form = init?.body as FormData;
    sentPrompt = String(form.get("prompt") ?? "");
    return Promise.resolve(
      new Response(JSON.stringify(goodTranscript("car bruk down")), {
        headers: { "content-type": "application/json" },
      }),
    );
  }) as typeof fetch;
  try {
    const r = rig([{ text: "ok" }]);
    await handlePayload(inboundAudio(CUST), r.deps);
  } finally {
    globalThis.fetch = original;
    Deno.env.delete("STT_PROVIDER");
    Deno.env.delete("STT_API_KEY");
  }

  assert(sentPrompt, "a prompt hint must be sent");
  assert(/Patois/i.test(sentPrompt!), "the hint must mention Patois");
  assert(/bruk down/i.test(sentPrompt!), "the hint must carry local vocabulary");

  const kw = keywordsFromHint(baseCfg.client.stt!.prompt_hint!);
  assert(kw.includes("Kingston"));
  assert(kw.includes("Toyota"));
});

// ==================================================================== 2. failure fallback

Deno.test("transcription failure asks the customer to type, and never guesses", async () => {
  const r = rig([{ text: "should never be reached" }]);
  await withStt({ status: 500 }, async () => {
    await handlePayload(inboundAudio(CUST), r.deps);
  });

  const sent = r.wa.toCustomer(CUST);
  assertEquals(sent.length, 1);
  assertEquals(sent[0].body, approvedMessage(baseCfg, "transcription_failed"));
  assertEquals(r.calls.length, 0, "the model must not be asked to guess at failed audio");
  // No lead was invented from a message that has no content.
  assertFalse(
    r.db.rows("mc_conversations")[0].lead_type,
    "no lead may be classified from failed audio",
  );
  assertEquals(r.db.rows("mc_leads").length, 0);
});

Deno.test("a low-confidence transcript is treated as a failure, not as input", async () => {
  const r = rig([{ text: "should never be reached" }]);
  await withStt(
    { text: "mmm hmm aaah", duration: 4, segments: [{ no_speech_prob: 0.9, avg_logprob: -1.4 }] },
    async () => {
      await handlePayload(inboundAudio(CUST), r.deps);
    },
  );
  assertEquals(r.wa.toCustomer(CUST)[0].body, approvedMessage(baseCfg, "transcription_failed"));
  assertEquals(r.calls.length, 0);
});

Deno.test("with no STT key the agent says so plainly instead of failing silently", async () => {
  const r = rig([{ text: "should never be reached" }]);
  await handlePayload(inboundAudio(CUST), r.deps);
  assertEquals(r.wa.toCustomer(CUST)[0].body, approvedMessage(baseCfg, "voice_unavailable"));
  assertEquals(r.db.rows("mc_messages")[0].stt_cost_usd, 0);
});

// ==================================================================== length cap

Deno.test("an over-long voice note is refused BEFORE it is downloaded or billed", async () => {
  const r = rig([{ text: "should never be reached" }]);
  // 2 minutes at the assumed 24 kbps is ~360 KB; declare well over that.
  r.wa.mediaFixture = { url: "https://fake/m", mimeType: "audio/ogg", fileSize: 2_000_000 };

  await withStt(goodTranscript("this should never be transcribed"), async () => {
    await handlePayload(inboundAudio(CUST), r.deps);
  });

  assertEquals(r.wa.toCustomer(CUST)[0].body, approvedMessage(baseCfg, "voice_too_long"));
  assertEquals(r.calls.length, 0);
  const inbound = r.db.rows("mc_messages")[0];
  assertEquals(inbound.stt_cost_usd, 0, "a refused note must cost nothing");
});

Deno.test("the cap is configurable and the byte estimate is sane", () => {
  // 120s at 24 kbps = 360,000 bytes.
  assertEquals(maxBytes(), 360_000);
  Deno.env.set("VOICE_MAX_SECONDS", "60");
  try {
    assertEquals(maxBytes(), 180_000);
  } finally {
    Deno.env.delete("VOICE_MAX_SECONDS");
  }
  assertEquals(estimateSeconds(360_000), 120);
});

// ==================================================================== 3. TTS toggle

Deno.test("TTS off (the default): the reply is text, no synthesis is attempted", async () => {
  const tts = fakeTts("ogg");
  const r = rig([{ text: "Happy to help. What is the make and model?" }], { tts });
  await handlePayload(inboundText(CUST, "i need a service"), r.deps);

  const sent = r.wa.toCustomer(CUST);
  assertEquals(sent[0].kind, "text");
  assertEquals(tts.calls.length, 0, "voice must not be synthesised while disabled");
  assertEquals(r.db.rows("mc_messages").find((m) => m.direction === "outbound")!.tts_characters, 0);
});

Deno.test("TTS on: the reply is sent as an uploaded OGG voice note, and billed", async () => {
  const tts = fakeTts("ogg");
  const cfg = configWithClient({
    voice: {
      reply_with_voice: true,
      voice_id: "voice-abc",
      max_reply_chars: 600,
      max_spoken_options: 3,
    },
  });
  const r = rig([{ text: "Happy to help. What is the make and model?" }], { cfg, tts });
  await handlePayload(inboundText(CUST, "i need a service"), r.deps);

  const sent = r.wa.toCustomer(CUST);
  assertEquals(sent[0].kind, "audio");
  assertEquals(tts.calls.length, 1);
  assertEquals(r.wa.uploads.size, 1);
  assertEquals([...r.wa.uploads.values()][0].mimeType, "audio/ogg");

  const out = r.db.rows("mc_messages").find((m) => m.direction === "outbound")!;
  assertEquals(out.msg_type, "agent:voice");
  assert((out.tts_characters as number) > 0, "spoken characters must be logged");
  assert((out.tts_cost_usd as number) > 0, "synthesis cost must be logged");
  // body keeps what was written; transcript keeps what was spoken.
  assert(String(out.body).includes("make and model"));
  assert(out.transcript !== null);
});

Deno.test("TTS on but the model returns mp3: falls back to text, never a broken voice note", async () => {
  const tts = fakeTts("mp3");
  const cfg = configWithClient({ voice: { reply_with_voice: true, voice_id: "v" } });
  const r = rig([{ text: "Sure — what is the make and model?" }], { cfg, tts });
  await handlePayload(inboundText(CUST, "i need a service"), r.deps);

  const sent = r.wa.toCustomer(CUST);
  assertEquals(sent[0].kind, "text", "a non-Ogg stream must not be sent as a voice note");
  assertEquals(sent[0].body, "Sure — what is the make and model?");
  assertEquals(r.wa.uploads.size, 0);
});

Deno.test("TTS on but the vendor errors: the customer still gets the answer, as text", async () => {
  const tts = fakeTts("error");
  const cfg = configWithClient({ voice: { reply_with_voice: true, voice_id: "v" } });
  const r = rig([{ text: "No problem. What is the registration number?" }], { cfg, tts });
  await handlePayload(inboundText(CUST, "roadside please... actually a service"), r.deps);
  assertEquals(r.wa.toCustomer(CUST).at(-1)!.kind, "text");
});

Deno.test("a reply containing a link is never spoken", () => {
  const client = { voice: { reply_with_voice: true, voice_id: "v" } } as never;
  const d = shouldSpeak(
    "You can book here: https://mechanic-connectja.mechanic-connect.net",
    client,
  );
  assertFalse(d.speak);
  assertEquals(d.reason, "reply contains a link");
  assert(hasLink("see mechanic-connect.net for more"));
});

Deno.test("isOggOpus only accepts an Ogg capture pattern", () => {
  assert(isOggOpus(new Uint8Array([0x4f, 0x67, 0x67, 0x53, 1, 2])));
  assertFalse(isOggOpus(new Uint8Array([0x49, 0x44, 0x33, 4])));
  assertFalse(isOggOpus(new Uint8Array([])));
});

// ==================================================================== voice-safe text

Deno.test("the emoji menu becomes natural speech with at most three options", () => {
  const menu = [
    "What can I help with?",
    "• 🚨 Roadside Assistance",
    "• 🔧 Book a Mechanic/Automotive Service",
    "• 🚗 15-Point Vehicle Inspection",
    "• ⚙️ Request an Auto Part",
    "• 📱 Help Using Mechanic Connect",
  ].join("\n");

  const spoken = voiceSafeText(menu, 3);
  assertFalse(/[\u{1F300}-\u{1FAFF}]/u.test(spoken), "no emoji may survive");
  assertFalse(spoken.includes("•"), "no bullets may survive");
  assert(spoken.includes("Roadside Assistance"));
  assert(spoken.includes(" or "), "options must be joined as speech");
  assertFalse(spoken.includes("Help Using Mechanic Connect"), "only three options may be offered");
  assert(/something else/i.test(spoken), "the customer must be told there are other options");
});

Deno.test("currency shorthand is spoken, not spelled", () => {
  assert(voiceSafeText("It is J$1,500 today.").includes("1,500 Jamaican dollars"));
  assertEquals(stripEmoji("🚨 Roadside"), " Roadside");
  assertEquals(joinSpoken(["a", "b", "c"]), "a, b, or c");
  assertEquals(joinSpoken(["a", "b"]), "a or b");
  assertEquals(joinSpoken(["a"]), "a");
});

Deno.test("the model is told in advance when its reply will be spoken", async () => {
  const cfg = configWithClient({ voice: { reply_with_voice: true, voice_id: "v" } });
  const r = rig([{ text: "Right — what is the make?" }], { cfg, tts: fakeTts("ogg") });
  await handlePayload(inboundText(CUST, "i need a service"), r.deps);

  const system = r.calls[0];
  assertEquals(system.state.voiceMode, true);
  const dyn = JSON.stringify(system.state);
  assert(dyn.includes("voiceMode"));
});

Deno.test("the model is told the customer arrived by voice note", async () => {
  const r = rig([{ text: "Got it." }]);
  await withStt(goodTranscript("mi want a service"), async () => {
    await handlePayload(inboundAudio(CUST), r.deps);
  });
  assertEquals(r.calls[0].state.inboundWasVoice, true);
});

// ==================================================================== 4. roadside first

Deno.test("a roadside voice note gets the KB §5 safety check as the first reply", async () => {
  const r = rig([{ text: "should never be reached on the opener turn" }]);
  await withStt(goodTranscript("mi car dead pon the highway, mi stuck"), async () => {
    await handlePayload(inboundAudio(CUST), r.deps);
  });

  const sent = r.wa.toCustomer(CUST);
  assertEquals(sent[0].body, approvedMessage(baseCfg, "roadside_safety_opener"));
  assertEquals(r.calls.length, 0, "the opener never waits on the model");
  assertEquals(r.db.rows("mc_conversations")[0].lead_type, "ROAD_SIDE_LEAD");
});

Deno.test("the roadside opener is spoken when voice is on, and still verbatim as text", async () => {
  const tts = fakeTts("ogg");
  const cfg = configWithClient({
    voice: { reply_with_voice: true, voice_id: "v", max_reply_chars: 1200 },
  });
  const r = rig([], { cfg, tts });
  await withStt(goodTranscript("mi car bruk down pon the road"), async () => {
    await handlePayload(inboundAudio(CUST), r.deps);
  });

  const out = r.db.rows("mc_messages").find((m) => m.direction === "outbound")!;
  // The written record stays the exact approved wording, whatever was spoken.
  assertEquals(out.body, approvedMessage(baseCfg, "roadside_safety_opener"));
  assertEquals(r.wa.toCustomer(CUST)[0].kind, "audio");
  // The spoken version drops the emergency numbers' punctuation but keeps the substance.
  assert(String(out.transcript).includes("emergency service"));
});

// ==================================================================== 5. prices

Deno.test("unapproved prices are refused, in voice replies as in text", () => {
  const ctx = { facts: baseCfg.approvedFacts, leadType: null, handoffConfirmed: false };
  for (
    const draft of [
      "A tow runs about J$8,000.",
      "Roughly 12 thousand dollars for the alternator.",
      "The call-out fee is $2,500.",
    ]
  ) {
    const r = applyGuardrails(draft, ctx);
    assertFalse(r.ok, `should have blocked: ${draft}`);
    assert(r.violations.some((v) => v.rule === "G1"));
  }
  // The approved figures still pass.
  assert(applyGuardrails("The inspection is J$1,500 through Mechanic Connect.", ctx).ok);
  assert(applyGuardrails("Outside the app it is J$3,000.", ctx).ok);
});

Deno.test("once the promo end date passes, J$1,500 can no longer be quoted", () => {
  const facts = baseCfg.approvedFacts;
  const live = applyGuardrails("The inspection is J$1,500.", {
    facts,
    leadType: "INSPECTION_LEAD",
    handoffConfirmed: false,
    promoActive: true,
  });
  assert(live.ok, "while the promo runs, the figure is approved");

  const expired = applyGuardrails("The inspection is J$1,500.", {
    facts,
    leadType: "INSPECTION_LEAD",
    handoffConfirmed: false,
    promoActive: false,
  });
  assertFalse(expired.ok, "after the promo ends, the figure must be blocked");
  const v = expired.violations.find((x) => x.rule === "G1")!;
  assert(/promotion has ENDED/i.test(v.detail));

  // The standard rate is unaffected.
  assert(
    applyGuardrails("The inspection is J$3,000.", {
      facts,
      leadType: "INSPECTION_LEAD",
      handoffConfirmed: false,
      promoActive: false,
    }).ok,
  );
});

Deno.test("promo state is computed in the client's own timezone", () => {
  const client = { utc_offset_minutes: -300, promo: { inspection_promo_end_date: "2026-10-31" } };
  assertEquals(promoState(client as never, new Date("2026-10-31T20:00:00Z")), "live");
  // 2026-11-01 00:30 UTC is still 31 October in Jamaica.
  assertEquals(promoState(client as never, new Date("2026-11-01T00:30:00Z")), "live");
  assertEquals(promoState(client as never, new Date("2026-11-01T06:00:00Z")), "expired");
  assertEquals(promoState({ utc_offset_minutes: -300 } as never, new Date()), "no_end_date");
  assert(promoActive({ utc_offset_minutes: -300 } as never));
});

// ==================================================================== 6. handoff honesty

Deno.test("a handoff is claimed only when the notification actually succeeds", async () => {
  const script = [{
    text: "",
    toolCalls: [{
      name: "request_human",
      input: { trigger: "quotation_requested", reason: "needs a quote", summary: "..." },
    }],
  }, { text: "" }];

  // Success: the customer is told.
  const ok = rig(script, {});
  await handlePayload(inboundText(CUST, "how much for a clutch job"), ok.deps);
  assert(
    ok.wa.toCustomer(CUST).map((m) => m.body).join("\n").includes(
      approvedMessage(baseCfg, "handoff_confirmation")!,
    ),
  );

  // Failure: the customer is told nothing about a handoff.
  const bad = rig(script, {});
  bad.wa.failFor.add(ADMIN);
  await handlePayload(inboundText(CUST, "how much for a clutch job"), bad.deps);
  const out = bad.wa.toCustomer(CUST).map((m) => m.body).join("\n");
  assertFalse(out.includes(approvedMessage(baseCfg, "handoff_confirmation")!));
  assertFalse(/taking over|team member|flagged/i.test(out));
  assertEquals(bad.db.rows("mc_escalations")[0].notified_at, null);
});

Deno.test("the handoff destination comes from the client config", async () => {
  const cfg = configWithClient({ handoff: { whatsapp: "18765557777", email: null } });
  const db = new FakeDb();
  const wa = new FakeWhatsApp();
  const { agent } = fakeAgent([{
    text: "",
    toolCalls: [{
      name: "request_human",
      input: { trigger: "human_requested", reason: "asked", summary: "..." },
    }],
  }, { text: "" }]);

  // adminWaId deliberately omitted so the client config is what resolves it.
  await handlePayload(inboundText(CUST, "let me talk to a person"), {
    db,
    cfg,
    wa,
    agent,
    tts: null,
  });

  assertEquals(wa.toCustomer("18765557777").length, 1, "the client's own number is notified");
  assert(wa.toCustomer("18765557777")[0].body.includes("PRIORITY"));
});

// ==================================================================== 7. after hours

Deno.test("inside business hours no after-hours notice is added", () => {
  // Thursday 10:00 Jamaica = 15:00 UTC.
  const cfg = configWithClient({
    business_hours: {
      mon: ["08:00", "17:00"],
      tue: ["08:00", "17:00"],
      wed: ["08:00", "17:00"],
      thu: ["08:00", "17:00"],
      fri: ["08:00", "17:00"],
      sat: ["09:00", "13:00"],
      sun: null,
    },
  });
  assertEquals(openState(cfg.client, new Date("2026-10-01T15:00:00Z")), "open");
  assertEquals(openState(cfg.client, new Date("2026-10-01T03:00:00Z")), "closed");
  assertEquals(openState(cfg.client, new Date("2026-10-04T15:00:00Z")), "closed"); // Sunday
  assert(hoursKnown(cfg.client));
});

Deno.test("outside business hours the customer is told honestly when a human will respond", async () => {
  const hours = {
    mon: ["08:00", "17:00"],
    tue: ["08:00", "17:00"],
    wed: ["08:00", "17:00"],
    thu: ["08:00", "17:00"],
    fri: ["08:00", "17:00"],
    sat: ["09:00", "13:00"],
    sun: null,
  };
  const cfg = configWithClient({ business_hours: hours });

  const next = nextOpenDescription(cfg.client, new Date("2026-10-04T18:00:00Z")); // Sun 1pm JA
  assertEquals(next, "tomorrow from 8am");
  assertEquals(
    nextOpenDescription(cfg.client, new Date("2026-10-01T11:00:00Z")), // Thu 6am JA
    "later today from 8am",
  );

  // The notice is appended to a real handoff only.
  const r = rig([{
    text: "",
    toolCalls: [{
      name: "request_human",
      input: { trigger: "human_requested", reason: "asked for a human", summary: "..." },
    }],
  }, { text: "" }], { cfg });
  await handlePayload(inboundText(CUST, "i want to speak to somebody"), r.deps);

  const out = r.wa.toCustomer(CUST).map((m) => m.body).join("\n");
  assert(out.includes(approvedMessage(baseCfg, "handoff_confirmation")!));
  // Either open or closed depending on when the suite runs — but never both, and never a
  // fabricated timeframe.
  const closed = openState(cfg.client) === "closed";
  if (closed) {
    assert(/pick this up/i.test(out), `expected an after-hours notice, got: ${out}`);
  } else {
    assertFalse(/finished for the day/i.test(out));
  }
});

Deno.test("with hours unsupplied the agent states no timing at all", async () => {
  // The shipped config has every day null — hours are a pending item.
  assertEquals(openState(baseCfg.client), "unknown");
  assertEquals(nextOpenDescription(baseCfg.client), null);

  const r = rig([{
    text: "",
    toolCalls: [{
      name: "request_human",
      input: { trigger: "human_requested", reason: "asked", summary: "..." },
    }],
  }, { text: "" }]);
  await handlePayload(inboundText(CUST, "can i speak to someone"), r.deps);

  const out = r.wa.toCustomer(CUST).map((m) => m.body).join("\n");
  assert(out.includes(approvedMessage(baseCfg, "handoff_confirmation")!));
  assertFalse(/finished for the day|tomorrow from|pick this up/i.test(out));
  assertFalse(/within \d+ (?:minute|hour)/i.test(out));
});

// ==================================================================== client routing

Deno.test("a webhook routes to the client that owns the phone number id", () => {
  // One client configured: it is the fallback for anything.
  assertEquals(resolveClientSlug("anything"), "mechanic-connect");
  assertEquals(resolveClientSlug(null), "mechanic-connect");

  Deno.env.set("DEFAULT_CLIENT_SLUG", "mechanic-connect");
  try {
    assertEquals(resolveClientSlug(null), "mechanic-connect");
  } finally {
    Deno.env.delete("DEFAULT_CLIENT_SLUG");
  }
});

Deno.test("contacts and conversations are scoped per client", async () => {
  const r = rig([{ text: "Hello." }]);
  await handlePayload(inboundText(CUST, "hi"), r.deps);
  assertEquals(r.db.rows("mc_contacts")[0].client_slug, "mechanic-connect");
  assertEquals(r.db.rows("mc_conversations")[0].client_slug, "mechanic-connect");
});

Deno.test("an admin echo still resolves the escalation on the voice path", async () => {
  const r = rig([
    {
      text: "",
      toolCalls: [{
        name: "request_human",
        input: { trigger: "complaint", reason: "complaint", summary: "..." },
      }],
    },
    { text: "" },
  ]);
  await withStt(goodTranscript("this service is terrible, i want to complain"), async () => {
    await handlePayload(inboundAudio(CUST), r.deps);
  });
  assert(r.db.rows("mc_escalations").length === 1);
  await handlePayload(adminEcho(CUST, "Hi, Andrew here."), r.deps);
  assert(r.db.rows("mc_escalations")[0].resolved_at);
});

// ==================================================================== cost

Deno.test("voice costs are computed from audio seconds and TTS characters", () => {
  // Whisper at $0.006/min: 60s = $0.006.
  assertEquals(Math.round(sttCostUsd(60) * 1e6) / 1e6, 0.006);
  assertEquals(sttCostUsd(0), 0);
  assertEquals(sttCostUsd(null), 0);
  // ElevenLabs at $0.165/1k characters.
  assertEquals(Math.round(ttsCostUsd(1000) * 1e6) / 1e6, 0.165);
  assertEquals(ttsCostUsd(0), 0);
});

Deno.test("a full voice turn logs transcription and synthesis cost separately", async () => {
  const tts = fakeTts("ogg");
  const cfg = configWithClient({ voice: { reply_with_voice: true, voice_id: "v" } });
  const r = rig([{ text: "Right. What is the make and model?" }], { cfg, tts });

  await withStt(goodTranscript("mi need a service please", 30), async () => {
    await handlePayload(inboundAudio(CUST), r.deps);
  });

  const inbound = r.db.rows("mc_messages").find((m) => m.direction === "inbound")!;
  const outbound = r.db.rows("mc_messages").find((m) => m.direction === "outbound")!;
  assertEquals(inbound.audio_seconds, 30);
  assert((inbound.stt_cost_usd as number) > 0, "transcription must be billed to the inbound row");
  assert((outbound.tts_cost_usd as number) > 0, "synthesis must be billed to the outbound row");
  // And the turn's total is the sum of its parts.
  const total = r.db.rows("mc_messages").reduce((s, m) => s + (m.cost_usd as number), 0);
  assert(total > 0);
});

// ==================================================================== G7 boundaries

Deno.test("offering the KB §3 menu is not an invented inspection list", () => {
  const ctx = {
    facts: baseCfg.approvedFacts,
    leadType: null,
    handoffConfirmed: false,
  };
  // The menu names the inspection as one option among several — that must pass.
  const menu = [
    "What can I help with?",
    "• Roadside Assistance",
    "• Book a Mechanic/Automotive Service",
    "• 15-Point Vehicle Inspection",
    "• Request an Auto Part",
  ].join("\n");
  const r = applyGuardrails(menu, ctx);
  assert(r.ok, `menu was blocked by ${r.violations.map((v) => v.rule).join(",")}`);

  // Spoken form of the same menu, too.
  assert(applyGuardrails(voiceSafeText(menu, 3), ctx).ok);

  // But enumerating the points themselves is still blocked, in both shapes.
  assertFalse(
    applyGuardrails(
      "The 15-point inspection covers:\n1. Brakes\n2. Tyres\n3. Battery\n4. Lights",
      ctx,
    ).ok,
  );
  assertFalse(
    applyGuardrails(
      "The inspection checks brakes, tyres, battery, lights and fluid levels.",
      ctx,
    ).ok,
  );
});
