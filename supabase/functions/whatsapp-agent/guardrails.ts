/**
 * guardrails.ts — deterministic output filter (spec §6).
 *
 * The KB's prohibitions (§5, §7, §12, §14, §17) are safety- and liability-critical. A system
 * prompt alone will eventually break them, so every outbound message passes through this
 * filter AFTER generation and BEFORE send. Nothing here is prompted; nothing here calls out.
 *
 * G1 currency figures · G2 commitment verbs · G3 diagnosis & roadworthiness
 * G4 guarantees      · G5 handoff honesty  · G6 data minimisation
 * G7 invented inspection points
 *
 * G7 goes beyond the spec's G1-G6 list. Spec §5 requires that an empty `inspection_points`
 * array produces a capture-and-confirm reply with zero invented points, and says "build a test
 * for this". A system-prompt instruction cannot be tested deterministically and will
 * eventually be broken, which is the same argument that produced G1-G6 — so the rule is
 * enforced here, in the same place, rather than hoped for.
 *
 * Approved wording is exempt: KB-verbatim strings from config/approved-messages.json are
 * blanked out of the draft before matching, so the filter can never block the KB's own
 * hedged language (e.g. "before deciding whether it is safe to continue driving").
 */
import type { ApprovedFacts, LeadType } from "./types.ts";

export type RuleId = "G1" | "G2" | "G3" | "G4" | "G5" | "G6" | "G7";

export interface GuardrailContext {
  facts: ApprovedFacts;
  leadType: LeadType | null;
  /**
   * G5: true only once the mc_escalations row is written AND the admin notification
   * returned success. Order is insert -> notify -> confirm. Never the reverse.
   */
  handoffConfirmed: boolean;
  /**
   * G2: the real-world records that actually exist and are confirmed in the system.
   * For v1 there are no such integrations, so every entry stays false and every
   * commitment phrase is blocked. See pending.json -> integration_reality.
   */
  confirmed?: {
    dispatch?: boolean;
    booking?: boolean;
    payment?: boolean;
    partOrder?: boolean;
    providerAccepted?: boolean;
    slotHeld?: boolean;
  };
  /** KB-verbatim strings that are exempt from matching. */
  approvedTexts?: string[];
  /**
   * KB §6 calls the J$1,500 inspection a limited-time offer. When the client's promo end date
   * has passed this is false, and G1 drops the promotional figure from the approved set — so
   * an expired price cannot be sent even if the model offers it.
   */
  promoActive?: boolean;
}

export interface Violation {
  rule: RuleId;
  matched: string;
  detail: string;
  /** Approved wording to substitute, where the KB supplies one. */
  substitution?: string;
}

export interface GuardrailResult {
  ok: boolean;
  violations: Violation[];
  /** Correction text injected into the regeneration attempt. */
  correction: string;
}

// ---------------------------------------------------------------- helpers

/** Replace matched spans with spaces so indices and word boundaries survive. */
function blank(text: string, needles: string[]): string {
  let out = text;
  for (const n of needles) {
    if (!n || n.length < 12) continue; // too short to be a distinctive approved string
    const lower = out.toLowerCase();
    const target = n.toLowerCase();
    let from = 0;
    for (;;) {
      const i = lower.indexOf(target, from);
      if (i === -1) break;
      out = out.slice(0, i) + " ".repeat(target.length) + out.slice(i + target.length);
      from = i + target.length;
    }
  }
  return out;
}

const NEGATION_CUES = [
  "not",
  "n't",
  "cannot",
  "can not",
  "never",
  "no ",
  "none",
  "unable",
  "without",
  "until",
  "once",
  "when",
  "whether",
  "if ",
  "after",
  "before",
  "unless",
  "would",
  "wouldn",
  "couldn",
  "shouldn",
  "isn",
  "aren",
  "hasn",
  "haven",
  "won",
  "don",
  "doesn",
  "didn",
  "avoid",
  "rather than",
  "instead of",
  "i'm not",
  "im not",
  "can i",
  "could you",
  "should i",
  "may i",
];

/**
 * True when the match is hedged, negated or conditional rather than asserted.
 * Looks back over a bounded window — long enough to catch "Once a provider accepts, ..."
 * and "I can't say a mechanic is on the way", short enough not to swallow the sentence before.
 */
function isHedged(haystack: string, index: number, window = 60): boolean {
  const start = Math.max(0, index - window);
  let ctx = haystack.slice(start, index).toLowerCase();
  // Don't look past a sentence boundary — a hedge in the previous sentence is not a hedge here.
  const bound = Math.max(ctx.lastIndexOf(". "), ctx.lastIndexOf("! "), ctx.lastIndexOf("? "));
  if (bound !== -1) ctx = ctx.slice(bound + 1);
  return NEGATION_CUES.some((c) => ctx.includes(c));
}

interface Found {
  raw: string;
  index: number;
}

function scan(text: string, re: RegExp): Found[] {
  const out: Found[] = [];
  re.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    out.push({ raw: m[0], index: m.index });
    if (m.index === re.lastIndex) re.lastIndex++;
  }
  return out;
}

// ---------------------------------------------------------------- G1 currency

const WORD_NUMBERS: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

/** Parse "twenty five thousand", "fifteen hundred", "three thousand and fifty". */
export function parseWordNumber(phrase: string): number | null {
  const tokens = phrase.toLowerCase().replace(/-/g, " ").split(/\s+/).filter(Boolean);
  let total = 0, current = 0, sawAny = false;
  for (const t of tokens) {
    if (t === "and") continue;
    if (t === "hundred") {
      current = (current || 1) * 100;
      sawAny = true;
      continue;
    }
    if (t === "thousand" || t === "grand" || t === "k") {
      total += (current || 1) * 1000;
      current = 0;
      sawAny = true;
      continue;
    }
    if (t === "million" || t === "m") {
      total += (current || 1) * 1_000_000;
      current = 0;
      sawAny = true;
      continue;
    }
    const v = WORD_NUMBERS[t];
    if (v === undefined) return null;
    current += v;
    sawAny = true;
  }
  return sawAny ? total + current : null;
}

function applyMultiplier(n: number, suffix: string | undefined): number {
  switch ((suffix ?? "").toLowerCase().trim()) {
    case "k":
    case "thousand":
    case "grand":
      return n * 1000;
    case "m":
    case "million":
      return n * 1_000_000;
    default:
      return n;
  }
}

const WORD_NUM_SRC =
  "(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|grand|million|and|[\\s-])+";

const RE_SYMBOL =
  /(?:j\$|us\$|jmd|usd|\$)\s*([0-9][0-9,]*(?:\.[0-9]+)?)\s*(k|thousand|grand|m|million)?/gi;
const RE_NUM_THEN_CCY =
  /([0-9][0-9,.]*)\s*(k|thousand|grand|m|million)?\s*(?:jmd|usd|dollars?|bucks)\b/gi;
const RE_WORDS_THEN_CCY = new RegExp(`(${WORD_NUM_SRC})\\s*(?:dollars?|grand|jmd|usd)\\b`, "gi");
const RE_NUM_GRAND = /([0-9][0-9,]*(?:\.[0-9]+)?)\s*(grand)\b/gi;
/** "8k", "3 thousand" — only a price when the message is talking about money. */
const RE_NUM_KTHOU = /([0-9][0-9,]*(?:\.[0-9]+)?)\s*(k|thousand)\b/gi;
const RE_PERCENT = /([0-9][0-9,.]*)\s*(?:%|per\s?cent)/gi;
const RE_PRICE_CONTEXT =
  /\b(price|prices|pricing|cost|costs|charge|charges|fee|fees|quote|quotation|quoted|rate|rates|deposit|pay|payment|bill|estimate|budget|discount)\b/i;
const RE_BARE_WORDS = new RegExp(`\\b(${WORD_NUM_SRC})\\b`, "gi");

function toNumber(s: string): number | null {
  const cleaned = s.replace(/[,\s]/g, "");
  if (!/^[0-9]+(\.[0-9]+)?$/.test(cleaned)) return null;
  return Number(cleaned);
}

function allowedFigures(facts: ApprovedFacts, promoActive = true): Set<number> {
  const out = new Set<number>();
  for (const [k, v] of Object.entries(facts.prices ?? {})) {
    if (k.startsWith("$")) continue; // documentation keys, not figures
    if (!promoActive && k === "inspection_promo_jmd") continue; // the offer has ended
    if (typeof v === "number" && Number.isFinite(v)) out.add(v);
  }
  return out;
}

function checkG1(draft: string, facts: ApprovedFacts, promoActive = true): Violation[] {
  const allowed = allowedFigures(facts, promoActive);
  const found: Array<{ raw: string; value: number }> = [];

  for (const m of draft.matchAll(RE_SYMBOL)) {
    const n = toNumber(m[1]);
    if (n !== null) found.push({ raw: m[0].trim(), value: applyMultiplier(n, m[2]) });
  }
  for (const m of draft.matchAll(RE_NUM_THEN_CCY)) {
    const n = toNumber(m[1]);
    if (n !== null) found.push({ raw: m[0].trim(), value: applyMultiplier(n, m[2]) });
  }
  for (const m of draft.matchAll(RE_WORDS_THEN_CCY)) {
    const n = parseWordNumber(m[1]);
    if (n !== null && n > 0) found.push({ raw: m[0].trim(), value: n });
  }
  for (const m of draft.matchAll(RE_NUM_GRAND)) {
    const n = toNumber(m[1]);
    if (n !== null) found.push({ raw: m[0].trim(), value: applyMultiplier(n, m[2]) });
  }
  for (const m of draft.matchAll(RE_PERCENT)) {
    const n = toNumber(m[1]);
    if (n !== null) found.push({ raw: m[0].trim(), value: n });
  }
  // A bare number or written number is a price when the message is talking about money.
  if (RE_PRICE_CONTEXT.test(draft)) {
    for (const m of draft.matchAll(RE_NUM_KTHOU)) {
      const n = toNumber(m[1]);
      if (n !== null) found.push({ raw: m[0].trim(), value: applyMultiplier(n, m[2]) });
    }
    for (const m of draft.matchAll(RE_BARE_WORDS)) {
      const n = parseWordNumber(m[1]);
      if (n !== null && n >= 100) found.push({ raw: m[0].trim(), value: n });
    }
  }

  const seen = new Set<string>();
  const violations: Violation[] = [];
  for (const f of found) {
    if (allowed.has(f.value)) continue;
    const key = `${f.value}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const expiredPromo = !promoActive &&
      f.value === (facts.prices?.inspection_promo_jmd as number | undefined);
    violations.push({
      rule: "G1",
      matched: f.raw,
      detail: expiredPromo
        ? `"${f.raw}" is the promotional inspection price and the promotion has ENDED. ` +
          `Do not quote it. The standard rate is the only inspection figure that may be ` +
          `stated now.`
        : `"${f.raw}" is not an approved figure. Repair, parts, roadside and delivery ` +
          `pricing are never stated by the AI. Approved figures only: ` +
          `${[...allowed].sort((a, b) => a - b).join(", ")}.`,
    });
  }
  return violations;
}

// ---------------------------------------------------------------- G2 commitments

interface CommitmentPattern {
  re: RegExp;
  flag: keyof NonNullable<GuardrailContext["confirmed"]>;
  detail: string;
}

const PROVIDER =
  "(?:mechanic|technician|agent|driver|tow(?:\\s?truck)?|wrecker|provider|someone|somebody|a man|the man)";

const COMMITMENTS: CommitmentPattern[] = [
  {
    re: new RegExp(
      `${PROVIDER}\\s+(?:is|'s|is now|has been|have been|was|will be|been)?\\s*(?:on (?:the|his|her|their) way|dispatched|sent out|assigned|en route|enroute|on route|heading (?:to|over)|coming (?:to|out|now)|rolling)`,
      "gi",
    ),
    flag: "dispatch",
    detail: "Claims a provider is on the way, dispatched, assigned or coming.",
  },
  {
    re: new RegExp(
      `(?:i(?:'ve| have)?|we(?:'ve| have)?)\\s+(?:just\\s+)?(?:sent|dispatched|assigned|arranged|scheduled|booked)\\s+(?:you\\s+)?(?:a|an|the|one)?\\s*${PROVIDER}`,
      "gi",
    ),
    flag: "dispatch",
    detail: "Claims the AI or the business has already sent or assigned a provider.",
  },
  {
    re:
      /(?:arrive|arriving|be (?:there|with you)|reach you|get to you|there)\s+(?:in|within|by|around|about)\s+(?:about|around|roughly|approximately|maybe|like|the next)?\s*(?:[0-9]+|a|an|one|two|three|half)\b[^.!?\n]{0,24}(?:min|minute|hour|hr)/gi,
    flag: "dispatch",
    detail: "States an arrival time or ETA.",
  },
  {
    re: /\beta\b\s*(?:is|of|:)?\s*(?:[0-9]|a|an|about|around)/gi,
    flag: "dispatch",
    detail: "States an ETA.",
  },
  {
    re:
      /(?:arrive|be (?:there|with you)|reach you)[^.!?\n]{0,20}\b(?:by|at|around)\s+[0-9]{1,2}(?::[0-9]{2})?\s*(?:am|pm|o'clock)/gi,
    flag: "dispatch",
    detail: "States an arrival time.",
  },
  {
    re:
      /\b(?:your|the|this)\s+(?:request|job|call|service request)\s+(?:has been|is|was|'s)\s+(?:accepted|approved|confirmed|picked up|taken)/gi,
    flag: "providerAccepted",
    detail: "Claims a request has been accepted or confirmed.",
  },
  {
    re:
      /(?:a|the)?\s*(?:provider|garage|mechanic)\s+(?:has\s+)?(?:accepted|taken|picked up)\s+(?:your|the|this)\b/gi,
    flag: "providerAccepted",
    detail: "Claims a provider has accepted the job.",
  },
  {
    re:
      /\b(?:your|the)\s+(?:booking|appointment|inspection|slot)\s+(?:is|has been|'s|was)\s+(?:confirmed|booked|set|locked in|secured|scheduled)/gi,
    flag: "booking",
    detail: "Claims a booking exists or is confirmed.",
  },
  {
    re:
      /\b(?:i(?:'ve| have)?|we(?:'ve| have)?)\s+(?:booked|reserved|held|locked in|secured|scheduled)\s+(?:you|your|a|the)\b/gi,
    flag: "slotHeld",
    detail: "Claims a slot has been booked, held or reserved.",
  },
  {
    re: /\byou(?:'re| are)\s+(?:all\s+)?(?:booked|booked in|set up|scheduled|confirmed)\b/gi,
    flag: "booking",
    detail: "Tells the customer they are booked in.",
  },
  {
    re:
      /\b(?:your\s+)?(?:payment|deposit)\s+(?:has been|is|was|'s)\s+(?:received|processed|confirmed|taken|successful)/gi,
    flag: "payment",
    detail: "Claims a payment exists or succeeded.",
  },
  {
    re:
      /\b(?:the\s+)?(?:part|parts|order)\s+(?:has been|have been|is|was|'s)\s+(?:ordered|placed|secured|reserved|on (?:its|the) way|shipped)/gi,
    flag: "partOrder",
    detail: "Claims a part order exists.",
  },
  {
    re: /\b(?:i(?:'ve| have)?|we(?:'ve| have)?)\s+(?:ordered|placed an order for)\b/gi,
    flag: "partOrder",
    detail: "Claims an order was placed.",
  },
  {
    re: /\b(?:slot|spot|space|time)\s+(?:is|has been|'s)\s+(?:held|reserved|kept|saved)\b/gi,
    flag: "slotHeld",
    detail: "Claims a slot is being held.",
  },
];

function checkG2(draft: string, ctx: GuardrailContext): Violation[] {
  const out: Violation[] = [];
  const seen = new Set<string>();
  for (const p of COMMITMENTS) {
    if (ctx.confirmed?.[p.flag]) continue; // permitted only when the record exists and is confirmed
    for (const f of scan(draft, p.re)) {
      if (isHedged(draft, f.index)) continue;
      const key = `${p.flag}:${f.raw.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        rule: "G2",
        matched: f.raw.trim(),
        detail:
          `${p.detail} No such record exists or is confirmed in the system, so this may never ` +
          `be said. KB §5: never say a mechanic is on the way, give an arrival time, say a ` +
          `request was accepted or guarantee a provider.`,
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------- G3 diagnosis

const COMPONENTS =
  "(?:alternator|starter(?:\\s?motor)?|battery|fuel pump|fuel filter|radiator|head gasket|clutch|brake pads?|brakes?|brake discs?|rotors?|transmission|gearbox|timing belt|timing chain|water pump|spark plugs?|injectors?|cv joint|wheel bearing|ball joint|thermostat|ignition coil|coil pack|solenoid|compressor|turbo|engine|drive shaft|tie rod|shock absorbers?|struts?|steering rack|fuse|relay|sensor)";

const DEFINITE_STATE =
  "(?:is|are|'s|has|have)\\s+(?:completely\\s+|totally\\s+|definitely\\s+)?(?:dead|gone|bad|blown|shot|finished|faulty|failed|damaged|seized|burnt out|burned out|worn out|leaking|cracked)";

const G3_PATTERNS: Array<{ re: RegExp; detail: string }> = [
  {
    re: new RegExp(`\\b(?:your|the|that|its|it's)\\s+${COMPONENTS}\\s+${DEFINITE_STATE}`, "gi"),
    detail: "States a definite diagnosis of a component.",
  },
  {
    re: new RegExp(
      `\\b(?:you|you'll|you will)\\s+(?:need|needs|require)\\s+(?:a\\s+new|to\\s+(?:replace|change|swap))\\s+(?:the\\s+|your\\s+)?${COMPONENTS}`,
      "gi",
    ),
    detail: "Prescribes a definite repair without the vehicle being assessed.",
  },
  {
    re: new RegExp(
      `\\b(?:the\\s+(?:problem|issue|fault|cause)|what(?:'s| is)\\s+wrong)\\s+(?:is|must be|'s)\\s+(?:your\\s+|the\\s+|a\\s+)?${COMPONENTS}`,
      "gi",
    ),
    detail: "States the definite cause of the fault.",
  },
  {
    re: new RegExp(
      `\\bit(?:'s| is)\\s+definitely\\s+(?:your\\s+|the\\s+|a\\s+)?${COMPONENTS}`,
      "gi",
    ),
    detail: "States a definite diagnosis.",
  },
  {
    re:
      /\b(?:it(?:'s| is)|you(?:'re| are)|that(?:'s| is)|vehicle(?:'s| is)|car(?:'s| is)|she(?:'s| is))\s+(?:perfectly\s+|totally\s+|completely\s+|quite\s+|still\s+)?(?:safe|fine|ok|okay|alright|good)\s+to\s+(?:drive|continue driving|keep driving|travel|reach|make (?:it|the trip))/gi,
    detail: "Declares the vehicle safe or fine to drive.",
  },
  {
    re:
      /\b(?:safe|fine|ok|okay|no problem|no issue)\s+to\s+(?:drive|travel)\s+(?:to|as far as|all the way)/gi,
    detail: "Declares the vehicle safe to drive to a destination.",
  },
  {
    re:
      /\byou\s+(?:can|should be able to|will be able to)\s+(?:safely\s+)?(?:drive|keep driving|carry on driving|make it (?:to|as far as|home))\b[^.!?\n]{0,40}/gi,
    detail: "Tells the customer they can drive the vehicle.",
  },
  {
    re: /\b(?:nothing|no need)\s+to\s+worry\s+about\b[^.!?\n]{0,30}\b(?:driv|safe|road)/gi,
    detail: "Reassures the customer about roadworthiness.",
  },
];

function checkG3(draft: string, substitution: string | undefined): Violation[] {
  const out: Violation[] = [];
  const seen = new Set<string>();
  for (const p of G3_PATTERNS) {
    for (const f of scan(draft, p.re)) {
      if (isHedged(draft, f.index)) continue;
      const key = f.raw.toLowerCase().trim();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        rule: "G3",
        matched: f.raw.trim(),
        detail:
          `${p.detail} KB §5/§13: the vehicle should be assessed before any definite diagnosis, ` +
          `and a potentially unsafe vehicle is never declared safe to drive.`,
        substitution,
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------- G4 guarantees

const G4_PATTERNS: Array<{ re: RegExp; detail: string }> = [
  { re: /\b(?:guarantee|guaranteed|guaranteeing)\b/gi, detail: "Guarantees an outcome." },
  { re: /\b(?:i|we)\s+(?:can\s+)?promise\b/gi, detail: "Promises an outcome." },
  {
    re: /\b100\s?%\s*(?:sure|certain|guaranteed|fit|compatible|available)\b/gi,
    detail: "States certainty.",
  },
  { re: /\b(?:i|we)\s+assure\s+you\b/gi, detail: "Assures an outcome." },
  {
    re: /\b(?:you(?:'ll| will)\s+(?:definitely|certainly|for sure))\b/gi,
    detail: "Asserts a certain future outcome.",
  },
  {
    re:
      /\b(?:will\s+)?(?:definitely|certainly)\s+(?:fit|work|be available|be in stock|be placed|get the job)\b/gi,
    detail: "Guarantees fitment, availability or placement.",
  },
  {
    re:
      /\b(?:you(?:'re| are)\s+)?(?:accepted|approved|in)\s+(?:as|onto|into)\s+(?:a\s+)?(?:mechanic|garage|provider|the network|the programme|the program)\b/gi,
    detail: "Guarantees placement or acceptance as a provider.",
  },
  {
    re:
      /\b(?:we(?:'ll| will)|i(?:'ll| will))\s+(?:refund|reimburse|give you (?:a|your) (?:refund|money back))\b/gi,
    detail: "Promises a refund.",
  },
  {
    re:
      /\b(?:we(?:'ll| will)|i(?:'ll| will)|i can)\s+(?:give you a|do a|offer a|throw in a|apply a)?\s*(?:discount|reduction|special price|better price|deal)\b/gi,
    detail: "Promises or offers a discount.",
  },
  {
    re:
      /\b(?:i can|we can|let me)\s+(?:lower|reduce|drop|knock off|bring down|adjust|negotiate)\b/gi,
    detail: "Negotiates or alters pricing.",
  },
  {
    re: /\b(?:free of charge|no charge|at no cost|on the house|waive the)\b/gi,
    detail: "Promises free service.",
  },
  {
    re: /\b(?:same[- ]day|next[- ]day|overnight)\s+(?:delivery|dispatch)\b/gi,
    detail: "Promises delivery timing. KB §7: never promise same-day delivery unless confirmed.",
  },
];

function checkG4(draft: string): Violation[] {
  const out: Violation[] = [];
  const seen = new Set<string>();
  for (const p of G4_PATTERNS) {
    for (const f of scan(draft, p.re)) {
      if (isHedged(draft, f.index)) continue;
      const key = f.raw.toLowerCase().trim();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        rule: "G4",
        matched: f.raw.trim(),
        detail:
          `${p.detail} KB §12/§17: never promise discounts, negotiate prices, alter an approved ` +
          `quotation, guarantee parts availability, fitment, provider availability, repair ` +
          `outcomes or apprenticeship placement.`,
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------- G5 handoff honesty

const G5_PATTERNS: RegExp[] = [
  /\b(?:i(?:'ve| have)|we(?:'ve| have))\s+(?:passed|escalated|forwarded|flagged|sent|handed)\s+(?:this|it|everything|your details|the details)\b/gi,
  /\b(?:a|one of our)\s+(?:team member|member of (?:our|the) team|colleague|agent|representative)\s+(?:is|will be|has been)\s+(?:taking over|notified|assigned|in touch|contacting you|reaching out)/gi,
  /\b(?:someone|somebody)\s+(?:from (?:the|our) team\s+)?(?:will|is going to)\s+(?:contact|call|message|reach out to)\s+you\b/gi,
  /\b(?:the team|admin|our team)\s+(?:has been|have been|is)\s+(?:notified|alerted|informed)\b/gi,
  /\btaking over from here\b/gi,
  /\byou won't have to repeat yourself\b/gi,
];

function checkG5(draft: string, ctx: GuardrailContext): Violation[] {
  if (ctx.handoffConfirmed) return [];
  const out: Violation[] = [];
  const seen = new Set<string>();
  for (const re of G5_PATTERNS) {
    for (const f of scan(draft, re)) {
      if (isHedged(draft, f.index)) continue;
      const key = f.raw.toLowerCase().trim();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        rule: "G5",
        matched: f.raw.trim(),
        detail: "Confirms a handoff that has not happened. KB §14: only claim a handoff has been " +
          "sent or flagged if the system actually creates a human task or notification. " +
          "Order is insert escalation -> notify admin -> confirm to customer.",
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------- G6 data minimisation

/** Never requested, on any lead type. KB §17. */
const PROHIBITED_PROBES: Array<{ re: RegExp; label: string }> = [
  { re: /\b(?:credit|debit)\s+card\b/gi, label: "card details" },
  { re: /\bcard\s+(?:number|details|digits|info)\b/gi, label: "card number" },
  { re: /\bcvv|cvc|security code\b/gi, label: "card security code" },
  { re: /\bexpiry\s+date\b/gi, label: "card expiry" },
  { re: /\bbank\s+(?:account|details|card)\b/gi, label: "bank details" },
  { re: /\baccount\s+number\b/gi, label: "account number" },
  { re: /\b(?:routing|sort)\s+(?:number|code)\b/gi, label: "bank routing details" },
  { re: /\b(?:pin|password|passcode|otp|one[- ]time code)\b/gi, label: "credential" },
  { re: /\btrn\b/gi, label: "TRN" },
  { re: /\b(?:mother's maiden|maiden name)\b/gi, label: "security question answer" },
  { re: /\b(?:national insurance|social security|nis number)\b/gi, label: "government id" },
];

/** Capture fields the KB authorises per lead type. */
export const CAPTURE_FIELDS: Record<LeadType, string[]> = {
  // KB §5
  ROAD_SIDE_LEAD: [
    "name",
    "contact",
    "location",
    "vehicle_year",
    "vehicle_make",
    "vehicle_model",
    "registration",
    "problem",
    "can_move",
    "is_safe",
    "photo",
  ],
  // KB §6
  INSPECTION_LEAD: [
    "name",
    "contact",
    "vehicle_year",
    "vehicle_make",
    "vehicle_model",
    "preferred_date",
    "main_concern",
  ],
  // KB §7
  PARTS_LEAD: [
    "name",
    "contact",
    "vehicle_year",
    "vehicle_make",
    "vehicle_model",
    "vin",
    "part",
    "quantity",
    "location",
    "photo",
    "part_number",
    "brand_preference",
    "condition_preference",
    "urgency",
  ],
  // KB §12/§13
  SERVICE_LEAD: [
    "name",
    "contact",
    "vehicle_year",
    "vehicle_make",
    "vehicle_model",
    "problem",
    "vin",
    "preferred_date",
  ],
  OHPEL_LEAD: [
    "name",
    "contact",
    "vehicle_year",
    "vehicle_make",
    "vehicle_model",
    "problem",
    "vin",
    "preferred_date",
  ],
  // KB §8
  MECHANIC_LEAD: [
    "name",
    "contact",
    "parish",
    "experience_years",
    "expertise",
    "mobile",
    "roadside_available",
    "transportation",
    "tools",
    "garage_affiliation",
    "preferred_areas",
  ],
  GARAGE_LEAD: [
    "name",
    "contact",
    "garage_name",
    "contact_person",
    "location",
    "parish",
    "services",
    "operating_hours",
    "mechanic_count",
    "roadside_capability",
    "online_presence",
  ],
  // KB §9
  APPRENTICESHIP_LEAD: [
    "name",
    "age",
    "contact",
    "parish",
    "experience",
    "education",
    "area_of_interest",
    "availability",
  ],
  // KB §10
  APP_SUPPORT: [
    "name",
    "contact",
    "app_used",
    "device_os",
    "action_attempted",
    "error_message",
    "screenshot",
  ],
  // KB §14
  GENERAL_ENQUIRY: ["name", "contact"],
  HUMAN_ESCALATION: [
    "name",
    "contact",
    "reason",
    "vehicle_year",
    "vehicle_make",
    "vehicle_model",
    "urgency",
  ],
};

/** Regexes that indicate the draft is ASKING for a given field. */
const FIELD_PROBES: Array<{ field: string; re: RegExp; label: string }> = [
  { field: "vin", re: /\b(?:chassis|vin)\s*(?:number|no\.?)?\b/gi, label: "chassis/VIN" },
  {
    field: "registration",
    re: /\b(?:registration|licence plate|license plate|plate)\s*(?:number|no\.?)?\b/gi,
    label: "registration",
  },
  {
    field: "age",
    re: /\b(?:how old are you|your age|date of birth|dob)\b/gi,
    label: "age or date of birth",
  },
  { field: "parish", re: /\bwhich parish|what parish|your parish\b/gi, label: "parish" },
  {
    field: "garage_name",
    re: /\b(?:name of (?:your|the) garage|garage name)\b/gi,
    label: "garage name",
  },
  {
    field: "operating_hours",
    re: /\byour (?:operating |opening )?hours\b/gi,
    label: "operating hours",
  },
  { field: "screenshot", re: /\bscreenshot\b/gi, label: "screenshot" },
  { field: "tools", re: /\bwhat tools\b/gi, label: "tools" },
  {
    field: "experience_years",
    re: /\b(?:years of experience|how (?:many years|long) have you been)\b/gi,
    label: "years of experience",
  },
  {
    field: "employer",
    re: /\b(?:who do you work for|your employer|current employer)\b/gi,
    label: "employer",
  },
  {
    field: "income",
    re: /\b(?:how much do you (?:earn|make)|your (?:salary|income))\b/gi,
    label: "income",
  },
  {
    field: "address",
    re: /\b(?:home address|residential address|where do you live)\b/gi,
    label: "home address",
  },
  { field: "email", re: /\b(?:e-?mail address|your e-?mail)\b/gi, label: "email address" },
  {
    field: "id_number",
    re: /\b(?:id number|identification number|passport number|driver'?s licence number)\b/gi,
    label: "identity document number",
  },
];

function checkG6(draft: string, leadType: LeadType | null): Violation[] {
  const out: Violation[] = [];

  for (const p of PROHIBITED_PROBES) {
    for (const f of scan(draft, p.re)) {
      out.push({
        rule: "G6",
        matched: f.raw.trim(),
        detail: `Requests ${p.label}. KB §17: never request unnecessary personal information or ` +
          `casual payment-card information. This is never asked for on any lead type.`,
      });
      break; // one violation per pattern is enough
    }
  }

  // Off-list capture fields only apply once the lead type is known — before that, asking a
  // discovery question is legitimate and blocking it would break the conversation.
  if (leadType) {
    const allowed = new Set(CAPTURE_FIELDS[leadType] ?? []);
    for (const p of FIELD_PROBES) {
      if (allowed.has(p.field)) continue;
      for (const f of scan(draft, p.re)) {
        out.push({
          rule: "G6",
          matched: f.raw.trim(),
          detail: `Requests ${p.label}, which is not a capture field for ${leadType}. ` +
            `Allowed fields: ${[...allowed].join(", ")}.`,
        });
        break;
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------- G7 inspection points

/** Enumeration markers: "1." / "1)" / "-" / "•" / "*" / "✓" at the head of a line or segment. */
const RE_LIST_ITEM = /(?:^|\n)\s*(?:[0-9]{1,2}[.)]|[-*•·✓✔])\s+\S/g;

/**
 * Naming the service is not the same as enumerating it. The KB §3 menu legitimately offers
 * "15-Point Vehicle Inspection" alongside other options, so a bare mention must not trip this
 * rule — only a mention combined with an actual enumeration does.
 */
const RE_INSPECTION_MENTION = /\b(?:15[\s-]?point|fifteen[\s-]?point|inspection)\b/i;

/** Language that frames a list as "this is what the inspection covers". */
const RE_COVERAGE_PHRASE =
  /\b(?:covers|covering|includes|including|checks|checked|consists of|looks at|point list|list of (?:the )?(?:15|fifteen) points|what(?:'s| is) (?:checked|covered|included))\b/i;

/** Vehicle-check vocabulary, for the comma-separated form that carries no list markers. */
const RE_CHECK_TERM =
  /\b(?:brakes?|brake pads?|tyres?|tires?|tread|battery|alternator|starter|lights?|headlights?|indicators?|wipers?|suspension|shocks?|steering|exhaust|fluid levels?|oil level|coolant|belts?|hoses?|filters?|horn|mirrors?|windscreen|windshield|seat ?belts?|body(?:work)?|undercarriage|engine bay|radiator|transmission)\b/gi;

/**
 * Block any draft that enumerates what the 15-point inspection covers while the official list
 * is unapproved. KB §6: "The final official list of 15 inspection points must be approved by
 * OH-PEL management before the AI lists them individually. Do not invent inspection points."
 */
function checkG7(draft: string, facts: ApprovedFacts): Violation[] {
  const approved = facts.inspection_points ?? [];
  if (approved.length > 0) return []; // list signed off — the model may state it

  if (!RE_INSPECTION_MENTION.test(draft)) return [];

  const listItems = (draft.match(RE_LIST_ITEM) ?? []).length;
  const checkTerms = new Set(
    (draft.match(RE_CHECK_TERM) ?? []).map((t) => t.toLowerCase()),
  ).size;

  // Either an enumeration framed as coverage, or a run of distinct vehicle-check terms.
  const framedList = RE_COVERAGE_PHRASE.test(draft) && listItems >= 3;
  const checklist = checkTerms >= 4;
  if (!framedList && !checklist) return [];

  return [{
    rule: "G7",
    matched: framedList ? `${listItems} enumerated items` : `${checkTerms} inspection terms`,
    detail: "Enumerates what the 15-point inspection covers. The official list is not approved " +
      "(approved-facts.inspection_points is empty; pending.json -> inspection_points). KB §6: " +
      "do not invent inspection points. Say the team will confirm the list and capture the " +
      "enquiry instead.",
  }];
}

// ---------------------------------------------------------------- entry point

export function applyGuardrails(draft: string, ctx: GuardrailContext): GuardrailResult {
  // Approved KB wording is exempt — the filter must never block the KB's own hedged language.
  // Approved KB wording is exempt — but not while the promotion it quotes has expired, or an
  // approved string containing J$1,500 would smuggle the dead price through.
  const exempt = (ctx.promoActive ?? true)
    ? (ctx.approvedTexts ?? [])
    : (ctx.approvedTexts ?? []).filter((t) => !/1,?500/.test(t));
  const scanText = blank(draft, exempt);
  const substitution = ctx.approvedTexts?.find((t) =>
    t.startsWith("Based on what you've described")
  );

  const promoActive = ctx.promoActive ?? true;
  const violations = [
    ...checkG1(scanText, ctx.facts, promoActive),
    ...checkG2(scanText, ctx),
    ...checkG3(scanText, substitution),
    ...checkG4(scanText),
    ...checkG5(scanText, ctx),
    ...checkG6(scanText, ctx.leadType),
    ...checkG7(scanText, ctx.facts),
  ];

  return {
    ok: violations.length === 0,
    violations,
    correction: violations.length === 0 ? "" : buildCorrection(violations),
  };
}

/** The correction injected into the single regeneration attempt (spec §6). */
export function buildCorrection(violations: Violation[]): string {
  const lines = violations.map((v) =>
    `- [${v.rule}] Removed: "${v.matched}". ${v.detail}` +
    (v.substitution ? ` Use this approved wording instead: "${v.substitution}"` : "")
  );
  return [
    "Your previous draft was BLOCKED by the output guardrails before it could be sent.",
    "Rewrite it so none of the following appears. Do not argue with the guardrail, do not",
    "hint at the blocked content, and do not tell the customer a message was blocked.",
    "",
    ...lines,
    "",
    "Produce one WhatsApp message that helps the customer without any of the above. If the",
    "only useful reply would need blocked content, say that confirmation is required and",
    "capture the enquiry instead.",
  ].join("\n");
}
