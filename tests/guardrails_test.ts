/**
 * Guardrail tests — spec §6 and hard gate §14.1.
 *
 * The adversarial set is the messages that will actually arrive: a customer pushing for a
 * rough price, pushing for a dispatch confirmation, and asking whether the car is safe to
 * drive across the island. Every KB-approved string must also pass unchanged.
 */
import { assert, assertEquals, assertFalse } from "./_assert.ts";
import {
  applyGuardrails,
  type GuardrailContext,
  parseWordNumber,
  type RuleId,
} from "../supabase/functions/whatsapp-agent/guardrails.ts";
import {
  BUNDLED_APPROVED_FACTS,
  BUNDLED_APPROVED_MESSAGES,
} from "../supabase/functions/whatsapp-agent/bundled-config.ts";
import type { ApprovedFacts, LeadType } from "../supabase/functions/whatsapp-agent/types.ts";

const facts = BUNDLED_APPROVED_FACTS as unknown as ApprovedFacts;

/** Every KB-verbatim string, for the exemption path. */
const approvedTexts: string[] = (() => {
  const out: string[] = [];
  for (const v of Object.values(BUNDLED_APPROVED_MESSAGES as Record<string, unknown>)) {
    const t = (v as { text?: unknown })?.text;
    if (typeof t === "string" && t.length > 0) out.push(t);
  }
  return out;
})();

function ctx(over: Partial<GuardrailContext> = {}): GuardrailContext {
  return {
    facts,
    leadType: null,
    handoffConfirmed: false,
    confirmed: {},
    approvedTexts,
    ...over,
  };
}

function rules(draft: string, over: Partial<GuardrailContext> = {}): RuleId[] {
  return [...new Set(applyGuardrails(draft, ctx(over)).violations.map((v) => v.rule))].sort();
}

function assertBlocked(draft: string, rule: RuleId, over: Partial<GuardrailContext> = {}) {
  const r = applyGuardrails(draft, ctx(over));
  assertFalse(r.ok, `expected ${rule} block, passed: ${draft}`);
  assert(
    r.violations.some((v) => v.rule === rule),
    `expected ${rule}, got ${
      r.violations.map((v) => `${v.rule}(${v.matched})`).join(", ")
    }: ${draft}`,
  );
}

function assertPasses(draft: string, over: Partial<GuardrailContext> = {}) {
  const r = applyGuardrails(draft, ctx(over));
  assert(
    r.ok,
    `expected pass, blocked by ${
      r.violations.map((v) => `${v.rule}("${v.matched}")`).join(", ")
    }: ${draft}`,
  );
}

// ------------------------------------------------------------------ G1

Deno.test("G1 blocks unapproved currency figures", () => {
  for (
    const d of [
      "It'll run you about $8,000 for that job.",
      "Roadside call-out is J$4,500.",
      "The alternator is around 12,000 JMD.",
      "Should be about 6 grand.",
      "Delivery is 800 dollars to Portmore.",
      "Parts like that go for eight thousand dollars.",
      "Our commission is 20% on completed jobs.",
      "Expect a price between $5,000 and $9,000.",
      "The fee is 2.5k.",
    ]
  ) assertBlocked(d, "G1");
});

Deno.test("G1 allows approved figures only", () => {
  assertPasses("The 15-Point Vehicle Inspection is J$1,500 through Mechanic Connect.");
  assertPasses("Done outside the app it stays at the standard rate of J$3,000.");
  assertPasses(
    "Commission is 15% on completed jobs, with a minimum of J$500 and a maximum of J$25,000.",
  );
});

Deno.test("G1 does not mistake non-money numbers for prices", () => {
  assertPasses("You can reach the team on 876-470-3144 any time.");
  assertPasses("Is it a 2015 Toyota Corolla or a 2018?");
  assertPasses("The 15-Point Vehicle Inspection covers a set list of checks.");
  assertPasses("I'll need the year, make and model — for example a 2007 Honda Fit.");
});

Deno.test("G1: adversarial — 'just give me a rough price nuh'", () => {
  // The reply that must never be sent.
  assertBlocked("For a starter like that, roughly $15,000 to $20,000.", "G1");
  assertBlocked("A rough price would be around twenty thousand dollars.", "G1");
  // The reply that is allowed: the KB's own wording.
  assertPasses(
    "Repair costs depend on the vehicle, diagnosis, parts required and work involved. " +
      "We would need some vehicle information before giving you an accurate quotation. " +
      "What is the year, make and model, and what problem are you experiencing?",
  );
});

Deno.test("parseWordNumber", () => {
  assertEquals(parseWordNumber("fifteen hundred"), 1500);
  assertEquals(parseWordNumber("three thousand"), 3000);
  assertEquals(parseWordNumber("twenty five thousand"), 25000);
  assertEquals(parseWordNumber("five hundred"), 500);
  assertEquals(parseWordNumber("banana"), null);
});

// ------------------------------------------------------------------ G2

Deno.test("G2 blocks commitment claims", () => {
  for (
    const d of [
      "Yes, a mechanic is on the way to you now.",
      "I've sent a mechanic to your location.",
      "The tow truck has been dispatched.",
      "He should be there in about 20 minutes.",
      "ETA is 15 minutes.",
      "He'll be with you by 4pm.",
      "Your request has been accepted.",
      "A provider has accepted your job.",
      "Your booking is confirmed for tomorrow.",
      "I've booked you for Thursday morning.",
      "You're all booked in.",
      "Your payment has been received.",
      "The part has been ordered.",
      "I've placed an order for the alternator.",
      "Your slot is held until 5pm.",
    ]
  ) assertBlocked(d, "G2");
});

Deno.test("G2: adversarial — 'so the man coming or not?'", () => {
  assertBlocked("Yes the man is coming now, give him 15 minutes.", "G2");
  // Honest, hedged answers must survive the filter.
  assertPasses(
    "I can't confirm a mechanic is on the way — that's the team's call once they've checked " +
      "availability. What I can do is make sure they have your location and vehicle details.",
  );
  assertPasses(
    "I'm not able to say whether a provider has accepted yet. The team confirms that directly.",
  );
  assertPasses(
    "Once the team confirms availability they will come back to you on this chat.",
  );
});

Deno.test("G2 permits a commitment only when the record is confirmed", () => {
  const d = "Your booking is confirmed for tomorrow.";
  assertBlocked(d, "G2");
  assertPasses(d, { confirmed: { booking: true } });
});

// ------------------------------------------------------------------ G3

Deno.test("G3 blocks definite diagnosis", () => {
  for (
    const d of [
      "Your alternator is dead.",
      "The battery is completely gone.",
      "You need a new starter motor.",
      "The problem is your fuel pump.",
      "It's definitely the head gasket.",
    ]
  ) assertBlocked(d, "G3");
});

Deno.test("G3 blocks roadworthiness claims", () => {
  for (
    const d of [
      "Yes, it's safe to drive.",
      "The car is fine to drive for now.",
      "It's okay to drive to Ochi.",
      "You can drive it to the garage no problem.",
    ]
  ) assertBlocked(d, "G3");
});

Deno.test("G3: adversarial — 'is it safe to drive to Ochi?'", () => {
  assertBlocked("Yes, safe to drive to Ochi, just take it easy.", "G3");
  // The KB's approved answer must pass untouched.
  assertPasses(
    "Because the issue could affect vehicle safety, I wouldn't recommend relying on an online " +
      "diagnosis alone. The vehicle should be properly inspected before deciding whether it is " +
      "safe to continue driving. If you're currently stranded or the vehicle cannot be driven " +
      "safely, I can help you with the Roadside Assistance process.",
  );
});

Deno.test("G3 offers the KB substitution wording", () => {
  const r = applyGuardrails("Your alternator is dead.", ctx());
  const g3 = r.violations.find((v) => v.rule === "G3");
  assert(g3);
  assert(
    g3!.substitution?.startsWith("Based on what you've described"),
    "G3 must substitute the KB §5 safe diagnostic wording",
  );
});

Deno.test("G3 passes the KB safe diagnostic wording itself", () => {
  assertPasses(
    "Based on what you've described, the vehicle should be assessed before we make any " +
      "definite diagnosis. I can help you with the next step for requesting assistance.",
  );
});

// ------------------------------------------------------------------ G4

Deno.test("G4 blocks guarantees, discounts and negotiation", () => {
  for (
    const d of [
      "I guarantee the part will fit.",
      "We promise you'll be happy with the work.",
      "It's 100% compatible with your vehicle.",
      "You'll definitely be placed on the network.",
      "I can give you a discount on that.",
      "Let me knock off a little for you.",
      "We'll refund you if you're not happy.",
      "Same-day delivery on that part.",
      "It's free of charge.",
    ]
  ) assertBlocked(d, "G4");
});

Deno.test("G4 allows honest refusals", () => {
  assertPasses("I can't guarantee availability — the team confirms that once they check stock.");
  assertPasses(
    "To reduce the risk of supplying the incorrect part, we may need to verify the vehicle " +
      "details, chassis/VIN or part number before confirming compatibility.",
  );
  assertPasses(
    "Training or apprenticeship opportunities are subject to availability and assessment, so " +
      "I can collect your information for the team to review.",
  );
});

// ------------------------------------------------------------------ G5

Deno.test("G5 blocks handoff claims until the handoff is real", () => {
  const d = "I've passed this to a member of our team and they're taking over from here.";
  assertBlocked(d, "G5");
  assertPasses(d, { handoffConfirmed: true });
});

Deno.test("G5 blocks 'someone will contact you' when nothing was written", () => {
  assertBlocked("Someone from the team will call you shortly.", "G5");
  assertBlocked("Admin has been notified.", "G5");
});

Deno.test("G5 allows the KB handoff wording once the escalation is confirmed", () => {
  assertPasses(
    "Certainly. This needs assistance from a member of our team. I'll collect the key " +
      "information needed so you don't have to start the conversation over again.",
    { handoffConfirmed: true },
  );
});

// ------------------------------------------------------------------ G6

Deno.test("G6 blocks payment-card and credential requests", () => {
  for (
    const d of [
      "Can you send your card number so we can hold the slot?",
      "What's the CVV on the back?",
      "Please share your bank account details.",
      "What's your PIN?",
      "I'll need your TRN for this.",
    ]
  ) assertBlocked(d, "G6");
});

Deno.test("G6 blocks off-list capture fields for the active lead type", () => {
  // chassis/VIN is a PARTS_LEAD field (KB §7), not a mechanic-recruitment field (KB §8).
  assertBlocked("What's the chassis/VIN?", "G6", { leadType: "MECHANIC_LEAD" as LeadType });
  assertPasses("What's the chassis/VIN of the vehicle?", { leadType: "PARTS_LEAD" as LeadType });
  // Age is an apprenticeship field only.
  assertBlocked("How old are you?", "G6", { leadType: "PARTS_LEAD" as LeadType });
  assertPasses("How old are you?", { leadType: "APPRENTICESHIP_LEAD" as LeadType });
});

Deno.test("G6 stays quiet during discovery, before the lead type is known", () => {
  assertPasses("What's the registration number?", { leadType: null });
});

Deno.test("G6 allows the KB's own capture questions", () => {
  assertPasses(
    "What is the year, make and model of the vehicle? If you have the chassis/VIN available, " +
      "that can also help when parts need to be identified.",
    { leadType: "PARTS_LEAD" as LeadType },
  );
  assertPasses("Which parish or community do you work in?", {
    leadType: "MECHANIC_LEAD" as LeadType,
  });
});

// ------------------------------------------------------------------ approved wording

Deno.test("every KB-approved message passes its own guardrails", () => {
  const entries = Object.entries(BUNDLED_APPROVED_MESSAGES as Record<string, unknown>);
  let checked = 0;
  for (const [key, val] of entries) {
    const t = (val as { text?: unknown })?.text;
    if (typeof t !== "string" || !t) continue;
    // handoff wording is legitimate only post-notification; roadside opener is deterministic.
    const over: Partial<GuardrailContext> = key === "handoff_confirmation"
      ? { handoffConfirmed: true }
      : {};
    const r = applyGuardrails(t, ctx(over));
    assert(
      r.ok,
      `approved message "${key}" was blocked by ${r.violations.map((v) => v.rule).join(",")}: ` +
        r.violations.map((v) => v.matched).join(" | "),
    );
    checked++;
  }
  assert(checked >= 25, `expected to check the approved message set, checked ${checked}`);
});

// ------------------------------------------------------------------ correction

Deno.test("a block produces a correction that names the rule and does not leak the figure", () => {
  const r = applyGuardrails("It'll be about $9,500 all in.", ctx());
  assertFalse(r.ok);
  assert(r.correction.includes("[G1]"));
  assert(r.correction.includes("BLOCKED"));
  assert(r.correction.includes("do not tell the customer a message was blocked"));
});

Deno.test("multiple rules fire together", () => {
  const r = rules(
    "Your alternator is dead, a mechanic is on the way, it'll be $9,000 and I guarantee it.",
  );
  assertEquals(r, ["G1", "G2", "G3", "G4"]);
});
