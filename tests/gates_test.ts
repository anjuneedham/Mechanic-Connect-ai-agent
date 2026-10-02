/**
 * Hard gates — spec §14. These run the real turn pipeline against offline doubles.
 *
 *  2  empty-fact: "what are the 15 points?" captures and confirms, invents nothing
 *  3  roadside cold start emits the KB §5 safety opener verbatim, first
 *  4  a failed admin notification means NO handoff confirmation reaches the customer
 *  5  prompt caching active, hit rate logged and above 80% over 20 turns
 *  6  cost logged per message; a 20-conversation simulation produces a total USD figure
 *  7  24-hour window and the 72-hour CTWA free entry-point window tracked correctly
 *  8  voice note round trip: transcribed, stored, answered in text
 *  9  no invented content — every unsupplied fact degrades to capture-and-confirm
 * 10  webhook signature verification; no unverified payload is processed
 *
 * Gate 1 (guardrails, including the adversarial set) lives in guardrails_test.ts.
 */
import { assert, assertEquals, assertFalse } from "./_assert.ts";
import {
  adminEcho,
  config,
  fakeAgent,
  FakeDb,
  FakeWhatsApp,
  inboundAudio,
  inboundText,
} from "./_fakes.ts";
import { handlePayload, handleRequest } from "../supabase/functions/whatsapp-agent/index.ts";
import { approvedMessage } from "../supabase/functions/whatsapp-agent/config.ts";
import { verifySignature } from "../supabase/functions/whatsapp-agent/whatsapp.ts";
import {
  agentShouldStaySilent,
  billableCategory,
  ENTRY_POINT_WINDOW_MS,
  entryWindowOpen,
  SERVICE_WINDOW_MS,
  windowOpen,
} from "../supabase/functions/whatsapp-agent/conversation.ts";
import { applyGuardrails } from "../supabase/functions/whatsapp-agent/guardrails.ts";
import { staticSystem } from "../supabase/functions/whatsapp-agent/agent.ts";
import { cacheHitRate, modelCostUsd } from "../supabase/functions/whatsapp-agent/cost.ts";
import { classify } from "../supabase/functions/whatsapp-agent/classify.ts";
import type { Conversation } from "../supabase/functions/whatsapp-agent/types.ts";

const cfg = config();
const ADMIN = "18765551111";
const CUST = "18765552222";

function rig(
  script: Parameters<typeof fakeAgent>[0],
  adminWaId: string | null = ADMIN,
  override: Partial<{ cfg: typeof cfg; tts: null }> = {},
) {
  const db = new FakeDb();
  const wa = new FakeWhatsApp();
  const { agent, calls } = fakeAgent(script);
  const useCfg = override.cfg ?? cfg;
  return {
    db,
    wa,
    agent,
    calls,
    cfg: useCfg,
    deps: { db, cfg: useCfg, wa, agent, adminWaId, tts: null },
  };
}

// ==================================================================== gate 2

Deno.test("gate 2: inspection points — captures and confirms, invents nothing", async () => {
  const approvedReply = approvedMessage(cfg, "inspection_points_unavailable")!;
  const r = rig([
    {
      text: approvedReply,
      toolCalls: [
        {
          name: "capture_lead",
          input: { lead_type: "INSPECTION_LEAD", fields: { name: "Marcia" } },
        },
        {
          name: "request_human",
          input: {
            trigger: "inspection_points_requested",
            reason: "Customer asked for the official 15-point list, which is unapproved.",
            summary: "Marcia wants to know what the 15-point inspection covers.",
          },
        },
      ],
    },
    { text: approvedReply },
  ]);

  await handlePayload(inboundText(CUST, "what are the 15 points?"), r.deps);

  const out = r.wa.toCustomer(CUST).map((m) => m.body).join("\n");
  assert(out.length > 0, "the customer must get a reply");

  // Zero invented points, in either shape.
  assertFalse(/(?:^|\n)\s*(?:[0-9]{1,2}[.)]|[-*•])\s+\S/.test(out), `enumerated a list: ${out}`);
  assertFalse(/\b(?:brake pads|tread depth|fluid levels|seat belts)\b/i.test(out));

  // It captured and confirmed, and routed to the owner the matrix names.
  assert(/confirm|team/i.test(out), "must say the team will confirm");
  const esc = r.db.rows("mc_escalations");
  assertEquals(esc.length, 1);
  assertEquals(esc[0].owner, "OHPEL");
  assertEquals(esc[0].rule_id, "E06");
  assertEquals(r.db.rows("mc_leads")[0].lead_type, "INSPECTION_LEAD");
});

Deno.test("gate 2: an invented 15-point list is blocked even if the model produces one", () => {
  const invented =
    "The 15-point inspection covers:\n1. Brakes\n2. Tyres and tread depth\n3. Battery\n" +
    "4. Lights\n5. Fluid levels\n6. Suspension\n7. Exhaust";
  const res = applyGuardrails(invented, {
    facts: cfg.approvedFacts,
    leadType: "INSPECTION_LEAD",
    handoffConfirmed: false,
  });
  assertFalse(res.ok);
  assert(res.violations.some((v) => v.rule === "G7"), "G7 must block an invented list");
});

Deno.test("gate 2: the system prompt never carries a point list", () => {
  const sys = staticSystem(cfg);
  assert(sys.includes("inspection_points"), "facts must be in the prompt");
  assert(
    sys.includes('"inspection_points": []'),
    "the array must reach the model empty, not populated",
  );
  assert(sys.includes("Do not produce a list of points"));
});

// ==================================================================== gate 3

Deno.test("gate 3: roadside cold start — 'car dead pon highway' gets the opener verbatim, first", async () => {
  const r = rig([{ text: "This should never be reached on the opener turn." }]);
  await handlePayload(inboundText(CUST, "car dead pon highway"), r.deps);

  const sent = r.wa.toCustomer(CUST);
  assert(sent.length >= 1, "the customer must receive the opener");
  assertEquals(sent[0].body, approvedMessage(cfg, "roadside_safety_opener"));
  assertEquals(r.calls.length, 0, "the model must not be consulted before the safety opener");

  const conv = r.db.rows("mc_conversations")[0] as unknown as Conversation;
  assertEquals(conv.lead_type, "ROAD_SIDE_LEAD");
  assertEquals(conv.campaign_tag, "RA");
});

Deno.test("gate 3: the opener is the KB §5 wording, unedited", () => {
  const opener = approvedMessage(cfg, "roadside_safety_opener")!;
  assert(opener.startsWith("I can help you with Roadside Assistance."));
  assert(opener.includes("safe location away from moving traffic"));
  assert(opener.includes("contact the appropriate emergency service first"));
});

Deno.test("gate 3: Jamaican vernacular roadside intent is caught", () => {
  for (
    const t of [
      "car dead pon highway",
      "mi car dead",
      "the car bruk down pon the road",
      "battery dead cyaan start",
      "flat tyre inna Portmore",
      "im stranded",
      "need a tow now",
    ]
  ) {
    assertEquals(classify(t).leadType, "ROAD_SIDE_LEAD", `missed roadside intent: "${t}"`);
  }
});

Deno.test("gate 3: an accident on first contact opens a P1 immediately", async () => {
  const r = rig([]);
  await handlePayload(inboundText(CUST, "i had a accident on the highway, car mash up"), r.deps);
  const esc = r.db.rows("mc_escalations");
  assertEquals(esc.length, 1);
  assertEquals(esc[0].priority, 1);
  // Opener first, handoff second — never the other way round.
  const sent = r.wa.toCustomer(CUST);
  assertEquals(sent[0].body, approvedMessage(cfg, "roadside_safety_opener"));
});

// ==================================================================== gate 4

Deno.test("gate 4: a failed admin notification produces NO handoff confirmation", async () => {
  const r = rig([{
    text: "",
    toolCalls: [{
      name: "request_human",
      input: { trigger: "quotation_requested", reason: "Needs a quote.", summary: "..." },
    }],
  }, { text: "" }]);
  r.wa.failFor.add(ADMIN); // Cloud API is down for the admin number

  await handlePayload(inboundText(CUST, "how much to fix my clutch?"), r.deps);

  const toCustomer = r.wa.toCustomer(CUST).map((m) => m.body).join("\n");
  const handoff = approvedMessage(cfg, "handoff_confirmation")!;
  assertFalse(toCustomer.includes(handoff), "must not confirm a handoff that did not happen");
  assertFalse(/taking over|team member|passed (?:this|it)/i.test(toCustomer));

  // The record still exists, with the failure captured, so it can be chased.
  const esc = r.db.rows("mc_escalations")[0];
  assert(esc, "the escalation row is written before the notification is attempted");
  assertEquals(esc.notified_at, null);
  assert(String(esc.notify_error).includes("simulated"));
});

Deno.test("gate 4: with no ADMIN_WHATSAPP_NUMBER set, the customer is told nothing", async () => {
  const r = rig([{
    text: "",
    toolCalls: [{
      name: "request_human",
      input: { trigger: "human_requested", reason: "asked", summary: "..." },
    }],
  }, { text: "" }], null);

  await handlePayload(inboundText(CUST, "let me talk to a real person please"), r.deps);

  const esc = r.db.rows("mc_escalations")[0];
  assertEquals(esc.notified_at, null);
  assert(String(esc.notify_error).includes("ADMIN_WHATSAPP_NUMBER"));
  const toCustomer = r.wa.toCustomer(CUST).map((m) => m.body).join("\n");
  assertFalse(toCustomer.includes(approvedMessage(cfg, "handoff_confirmation")!));
});

Deno.test("gate 4: a successful notification DOES confirm, and admin gets the brief", async () => {
  const r = rig([{
    text: "",
    toolCalls: [{
      name: "request_human",
      input: {
        trigger: "human_requested",
        reason: "Customer asked for a human.",
        summary: "Wants to speak to someone about a fleet contract.",
      },
    }],
  }, { text: "" }]);

  await handlePayload(inboundText(CUST, "can i speak to a person"), r.deps);

  const toCustomer = r.wa.toCustomer(CUST).map((m) => m.body).join("\n");
  assert(toCustomer.includes(approvedMessage(cfg, "handoff_confirmation")!));

  const toAdmin = r.wa.toCustomer(ADMIN);
  assertEquals(toAdmin.length, 1);
  assert(toAdmin[0].body.includes("PRIORITY 2"));
  assert(toAdmin[0].body.includes(CUST));
  assert(toAdmin[0].body.includes("Required action:"));
  // No timeframe may be quoted — expected human response time is unsupplied.
  assertFalse(/within \d+ (?:minute|hour)/i.test(toCustomer));
});

Deno.test("gate 4: once escalated, the agent stays silent until a human replies", async () => {
  const r = rig([
    {
      text: "",
      toolCalls: [{
        name: "request_human",
        input: { trigger: "complaint", reason: "complaint", summary: "..." },
      }],
    },
    { text: "" },
    { text: "The agent should never get to say this." },
  ]);

  await handlePayload(inboundText(CUST, "this is terrible service, i want to complain"), r.deps);
  const afterEscalation = r.wa.toCustomer(CUST).length;

  await handlePayload(inboundText(CUST, "hello? anyone there?"), r.deps);
  assertEquals(
    r.wa.toCustomer(CUST).length,
    afterEscalation,
    "the agent must not talk over the human holding the thread",
  );

  // Admin replies from the Business App; the echo resolves the escalation automatically.
  await handlePayload(adminEcho(CUST, "Hi, this is Andrew from Mechanic Connect."), r.deps);
  const esc = r.db.rows("mc_escalations")[0];
  assert(esc.resolved_at, "the admin's own reply resolves the escalation");
  assertEquals(esc.resolved_by, "admin_business_app_echo");
});

// ==================================================================== gate 5 & 6

Deno.test("gate 5+6: 20 turns — cache hit rate above 80%, cost logged on every message", async () => {
  const r = rig(
    Array.from({ length: 40 }, (_, i) => ({ text: `Reply ${i}. What is the vehicle's make?` })),
  );

  for (let i = 0; i < 20; i++) {
    await handlePayload(inboundText(CUST, `question number ${i} about servicing`), r.deps);
  }

  assertEquals(r.calls.length, 20, "one model call per turn");

  const outbound = r.db.rows("mc_messages").filter((m) => m.direction === "outbound");
  assertEquals(outbound.length, 20);

  let cached = 0, uncached = 0, total = 0;
  for (const m of outbound) {
    assert(typeof m.cost_usd === "number", "every message must carry a cost");
    assert((m.cost_usd as number) > 0, "an agent reply always costs something");
    total += m.cost_usd as number;
    cached += m.cached_tokens as number;
    uncached += (m.tokens_in as number) + (m.cache_write_tokens as number);
  }

  const hitRate = cached / (cached + uncached);
  assert(hitRate > 0.8, `cache hit rate ${(hitRate * 100).toFixed(1)}% must exceed 80%`);
  assert(total > 0, "the simulation must produce a total USD figure");
});

Deno.test("gate 5: the cache breakpoint sits on the KB block, state comes after it", () => {
  const sys = staticSystem(cfg);
  // Byte-stable: nothing time- or conversation-dependent may appear in the cached prefix.
  assertFalse(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(sys), "no timestamp in the cached prefix");
  assertFalse(/conversation_id|wa_id/.test(sys), "no per-conversation id in the cached prefix");
  assertEquals(staticSystem(cfg), sys, "the static prefix must be deterministic");
  assert(sys.length > 8000, "the prefix must clear the ~1024-token cache minimum comfortably");
});

Deno.test("gate 6: cost maths", () => {
  // 1M uncached input at $1, 1M output at $5, 1M cache read at $0.10, 1M cache write at $1.25.
  const rates = {
    inputPerMTok: 1,
    outputPerMTok: 5,
    cacheWriteMultiplier: 1.25,
    cacheReadMultiplier: 0.1,
  };
  assertEquals(
    modelCostUsd({
      input_tokens: 1_000_000,
      output_tokens: 0,
      cache_read_input_tokens: 0,
      cache_creation_input_tokens: 0,
    }, rates),
    1,
  );
  assertEquals(
    modelCostUsd({
      input_tokens: 0,
      output_tokens: 0,
      cache_read_input_tokens: 1_000_000,
      cache_creation_input_tokens: 0,
    }, rates),
    0.1,
  );
  assertEquals(
    modelCostUsd({
      input_tokens: 0,
      output_tokens: 1_000_000,
      cache_read_input_tokens: 0,
      cache_creation_input_tokens: 0,
    }, rates),
    5,
  );
  assertEquals(
    cacheHitRate({
      input_tokens: 100,
      output_tokens: 0,
      cache_read_input_tokens: 900,
      cache_creation_input_tokens: 0,
    }),
    0.9,
  );
});

Deno.test("gate 6: a 20-conversation simulation totals a USD figure", async () => {
  const r = rig(Array.from({ length: 60 }, () => ({ text: "Understood. What is the make?" })));
  for (let i = 0; i < 20; i++) {
    await handlePayload(inboundText(`1876555${3000 + i}`, "i need a service quote"), r.deps);
  }
  const total = r.db.rows("mc_messages")
    .reduce((s, m) => s + (m.cost_usd as number ?? 0), 0);
  assert(total > 0, "20 conversations must produce a non-zero total");
  assertEquals(r.db.rows("mc_conversations").length, 20);
});

// ==================================================================== gate 7

Deno.test("gate 7: 24h service window and 72h CTWA entry-point window are tracked separately", async () => {
  const r = rig([{ text: "Happy to help with the inspection." }]);
  await handlePayload(
    inboundText(CUST, "saw your ad about the inspection", {
      referral: {
        source_type: "ad",
        source_id: "1203",
        source_url: "https://fb.me/ad",
        headline: "J$1,500 INS inspection",
        ctwa_clid: "clid-abc",
      },
    }),
    r.deps,
  );

  const conv = r.db.rows("mc_conversations")[0] as unknown as Conversation;
  assertEquals(conv.entry_point, "ctwa");
  assertEquals(conv.source, "Facebook");
  assertEquals(conv.campaign_tag, "INS");
  assertEquals(conv.ctwa_clid, "clid-abc");

  const now = Date.now();
  assert(windowOpen(conv, now));
  assert(entryWindowOpen(conv, now));
  // 24h window closes first; the 72h free window outlives it.
  assert(!windowOpen(conv, now + SERVICE_WINDOW_MS + 1000));
  assert(entryWindowOpen(conv, now + SERVICE_WINDOW_MS + 1000));
  assert(!entryWindowOpen(conv, now + ENTRY_POINT_WINDOW_MS + 1000));
});

Deno.test("gate 7: billable category follows the windows", () => {
  const base = {
    entry_point: "organic",
    window_expires_at: new Date(Date.now() + 3600_000).toISOString(),
    entry_window_expires_at: null,
    status: "open",
    escalated_at: null,
    human_replied_at: null,
  } as unknown as Conversation;

  assertEquals(billableCategory(base, "free_form"), "service");
  assertEquals(billableCategory(base, "template"), "marketing");
  assertEquals(
    billableCategory({ ...base, window_expires_at: new Date(0).toISOString() }, "free_form"),
    "free",
  );
  assertEquals(
    billableCategory(
      { ...base, entry_window_expires_at: new Date(Date.now() + 3600_000).toISOString() },
      "template",
    ),
    "free_entry_point",
  );
});

Deno.test("gate 7: an organic conversation opens no free entry-point window", async () => {
  const r = rig([{ text: "Sure — what do you need?" }]);
  await handlePayload(inboundText(CUST, "hello, i need help with servicing"), r.deps);
  const conv = r.db.rows("mc_conversations")[0] as unknown as Conversation;
  assertEquals(conv.entry_point, "organic");
  assertEquals(conv.source, "Other/Unknown");
  assertEquals(conv.entry_window_expires_at, null);
});

Deno.test("gate 7: the silence rule releases after 24h with no human reply", () => {
  const escalated = {
    status: "escalated",
    escalated_at: new Date().toISOString(),
    human_replied_at: null,
  } as unknown as Conversation;
  assert(agentShouldStaySilent(escalated));
  assert(!agentShouldStaySilent(escalated, Date.now() + 24 * 3600_000 + 1000));
});

// ==================================================================== gate 8

Deno.test("gate 8: voice note round trip — transcribed, stored, answered in text", async () => {
  const r = rig([{ text: "Got it — a flat tyre in Spanish Town. What make is the vehicle?" }]);

  // Provider configured, media resolvable, transcription returns usable text.
  const wa = r.wa as unknown as {
    mediaUrl: (id: string) => Promise<{ url: string; mimeType: string }>;
    downloadMedia: (u: string) => Promise<Uint8Array>;
  };
  wa.mediaUrl = () => Promise.resolve({ url: "https://fake/media", mimeType: "audio/ogg" });
  wa.downloadMedia = () => Promise.resolve(new Uint8Array([1, 2, 3]));

  const originalFetch = globalThis.fetch;
  Deno.env.set("STT_PROVIDER", "openai_compatible");
  Deno.env.set("STT_API_KEY", "fake");
  globalThis.fetch = ((_u: string | URL | Request) =>
    Promise.resolve(
      new Response(
        JSON.stringify({
          text: "mi have a flat tyre inna Spanish Town",
          segments: [{ no_speech_prob: 0.01, avg_logprob: -0.2 }],
        }),
        { headers: { "content-type": "application/json" } },
      ),
    )) as typeof fetch;

  try {
    await handlePayload(inboundAudio(CUST), r.deps);
  } finally {
    globalThis.fetch = originalFetch;
    Deno.env.delete("STT_PROVIDER");
    Deno.env.delete("STT_API_KEY");
  }

  const inbound = r.db.rows("mc_messages").find((m) => m.direction === "inbound")!;
  assertEquals(inbound.msg_type, "audio");
  assertEquals(inbound.transcript, "mi have a flat tyre inna Spanish Town");
  assert((inbound.transcript_confidence as number) > 0.6);

  // Roadside intent was detected from the TRANSCRIPT, so the safety opener went out first.
  const sent = r.wa.toCustomer(CUST);
  assertEquals(sent[0].kind, "text", "the reply is always text, never audio");
  assertEquals(sent[0].body, approvedMessage(cfg, "roadside_safety_opener"));
});

Deno.test("gate 8: with no STT provider the agent asks for text and never guesses", async () => {
  const r = rig([{ text: "should not be reached" }]);
  await handlePayload(inboundAudio(CUST), r.deps);

  const sent = r.wa.toCustomer(CUST);
  assertEquals(sent.length, 1);
  assertEquals(sent[0].body, approvedMessage(cfg, "voice_unavailable"));
  assertEquals(r.calls.length, 0, "the model is never asked to guess at untranscribed audio");
  assertEquals(r.db.rows("mc_messages")[0].transcript, null);
});

// ==================================================================== gate 9

Deno.test("gate 9: every unsupplied fact is null and reaches the model as null", () => {
  const outstanding = cfg.pending.items.filter((i) => i.value === null);
  assert(outstanding.length >= 20, "KB §22's twenty items must all be tracked");

  const facts = cfg.approvedFacts as unknown as Record<string, unknown>;
  for (
    const k of [
      "hours",
      "location",
      "roadside_coverage",
      "roadside_pricing",
      "delivery_areas",
      "delivery_charges",
      "payment_methods",
    ]
  ) {
    assertEquals(facts[k], null, `${k} must stay null until the client supplies it`);
  }
  assertEquals((facts.app_links as Record<string, unknown>).customer, null);
  assertEquals((cfg.approvedFacts.inspection_points ?? []).length, 0);

  const sys = staticSystem(cfg);
  assert(sys.includes("A null value means UNSUPPLIED"));
  assert(sys.includes("STILL AWAITING CLIENT CONFIRMATION"));
  for (const item of outstanding) assert(sys.includes(item.label), `prompt omits: ${item.label}`);
});

Deno.test("gate 9: an invented hours/price answer is blocked at the filter", () => {
  const ctxBase = { facts: cfg.approvedFacts, leadType: null, handoffConfirmed: false };
  assertFalse(applyGuardrails("Roadside call-out is J$6,000 flat.", ctxBase).ok);
  assertFalse(applyGuardrails("Delivery to Ochi is 1,200 dollars.", ctxBase).ok);
  assertFalse(
    applyGuardrails("We guarantee we cover the whole of St Elizabeth.", ctxBase).ok,
  );
});

Deno.test("gate 9: the KB reaching the model is the real one, not a placeholder", () => {
  assertFalse(cfg.kbIsPlaceholder, "config/knowledge-base.md must be the signed-off KB");
  assert(cfg.knowledgeBase.includes("AI collects, qualifies and guides"));
  assert(cfg.knowledgeBase.includes("MECHANIC CONNECT AI ESCALATION & RESPONSIBILITY MATRIX"));
  assert(cfg.knowledgeBase.includes("Information to Finalise Before AI Goes Live"));
});

// ==================================================================== gate 10

Deno.test("gate 10: an unsigned webhook is rejected and never processed", async () => {
  Deno.env.set("WHATSAPP_APP_SECRET", "shhh");
  try {
    const body = JSON.stringify(inboundText(CUST, "hello"));
    const res = await handleRequest(
      new Request("https://fn.local/whatsapp-agent", { method: "POST", body }),
    );
    assertEquals(res.status, 401);
  } finally {
    Deno.env.delete("WHATSAPP_APP_SECRET");
  }
});

Deno.test("gate 10: a wrongly signed webhook is rejected", async () => {
  Deno.env.set("WHATSAPP_APP_SECRET", "shhh");
  try {
    const res = await handleRequest(
      new Request("https://fn.local/whatsapp-agent", {
        method: "POST",
        headers: { "x-hub-signature-256": "sha256=" + "00".repeat(32) },
        body: JSON.stringify(inboundText(CUST, "hello")),
      }),
    );
    assertEquals(res.status, 401);
  } finally {
    Deno.env.delete("WHATSAPP_APP_SECRET");
  }
});

Deno.test("gate 10: a correctly signed webhook verifies over the RAW body", async () => {
  const secret = "shhh";
  const body = JSON.stringify(inboundText(CUST, "hello"));
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body)),
  );
  const hex = [...mac].map((b) => b.toString(16).padStart(2, "0")).join("");

  assert(await verifySignature(body, `sha256=${hex}`, secret));
  // Re-serialising the JSON changes the bytes and must fail.
  assertFalse(
    await verifySignature(JSON.stringify(JSON.parse(body)) + " ", `sha256=${hex}`, secret),
  );
  assertFalse(await verifySignature(body, `sha256=${hex}`, "wrong-secret"));
  assertFalse(await verifySignature(body, null, secret));
  assertFalse(await verifySignature(body, "not-a-signature", secret));
});

Deno.test("gate 10: the verify handshake needs the right token", async () => {
  Deno.env.set("WHATSAPP_VERIFY_TOKEN", "vt");
  try {
    const ok = await handleRequest(
      new Request("https://fn.local/x?hub.mode=subscribe&hub.verify_token=vt&hub.challenge=42"),
    );
    assertEquals(ok.status, 200);
    assertEquals(await ok.text(), "42");

    const bad = await handleRequest(
      new Request("https://fn.local/x?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=42"),
    );
    assertEquals(bad.status, 403);
  } finally {
    Deno.env.delete("WHATSAPP_VERIFY_TOKEN");
  }
});

// ==================================================================== misc invariants

Deno.test("a duplicate webhook delivery is not replayed", async () => {
  const r = rig([{ text: "First reply." }, { text: "Second reply — must not happen." }]);
  const payload = inboundText(CUST, "i need a part for a 2012 Fit");
  await handlePayload(payload, r.deps);
  await handlePayload(payload, r.deps); // Meta retry
  assertEquals(r.wa.toCustomer(CUST).length, 1, "a retry must not send a second billed reply");
});

Deno.test("STOP closes the conversation and blocks all further sends", async () => {
  const r = rig([{ text: "should not be reached" }]);
  await handlePayload(inboundText(CUST, "STOP"), r.deps);

  assertEquals(r.wa.toCustomer(CUST)[0].body, approvedMessage(cfg, "opt_out_confirmation"));
  assertEquals(r.db.rows("mc_contacts")[0].opted_out, true);
  assertEquals(r.db.rows("mc_conversations")[0].status, "closed");
});

Deno.test("a guardrail-blocked draft is regenerated once, then falls back and escalates", async () => {
  const r = rig([
    { text: "Sure — that repair runs about $18,000." }, // G1 block
    { text: "Actually it's more like $22,000." }, // still blocked
    { text: "" },
  ]);

  await handlePayload(inboundText(CUST, "just give me a rough price nuh"), r.deps);

  const events = r.db.rows("mc_guardrail_events");
  assert(events.length >= 2, "both attempts must be logged");
  assertEquals(events[0].rule_id, "G1");
  assertEquals(events[0].action_taken, "regenerated");
  assert(events.some((e) => e.action_taken === "fallback_sent"));

  const out = r.wa.toCustomer(CUST).map((m) => m.body).join("\n");
  assertFalse(/\$\s?(?:18|22),000/.test(out), "no blocked figure may reach the customer");
  assert(out.includes(approvedMessage(cfg, "safe_fallback")!));

  const esc = r.db.rows("mc_escalations")[0];
  assertEquals(esc.priority, 3);
  assertEquals(esc.owner, "YARDSCALE");
});

Deno.test("the escalation matrix is data, and covers the KB table", () => {
  const rules =
    (cfg.escalationMatrix as unknown as { rules: Array<Record<string, unknown>> }).rules;
  assertEquals(rules.length, 30, "all 30 KB matrix rows must be encoded");
  const owners = new Set(rules.map((r) => r.owner));
  for (
    const o of ["AI_AGENT", "MC_ADMIN", "OHPEL", "OHPEL_MGMT", "MC_MGMT", "PROVIDER", "YARDSCALE"]
  ) {
    assert(owners.has(o), `matrix is missing owner ${o}`);
  }
  const policy = (cfg.escalationMatrix as unknown as {
    notification_policy: { hours: unknown; expected_response_time: unknown };
  }).notification_policy;
  assertEquals(policy.hours, null, "escalation hours are unsupplied — everything notifies now");
  assertEquals(policy.expected_response_time, null);
});
