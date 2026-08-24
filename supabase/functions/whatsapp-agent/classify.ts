/**
 * classify.ts — lead type, campaign tag and source (spec §4, KB §4/§19).
 *
 * Deterministic and cheap. It runs BEFORE the model so that:
 *  - roadside intent triggers the hard-coded safety opener without waiting on a generation,
 *  - the campaign tag and source are recorded even if the model call later fails,
 *  - guardrail G6's capture-field allowlist knows which lead type is active.
 *
 * The model can refine the lead type afterwards via the set_lead_type tool; this is the floor,
 * not the ceiling.
 */
import type { CampaignTag, LeadType, RoadsideCategory, Source } from "./types.ts";

// ------------------------------------------------------------------ roadside

/**
 * KB §5 intent list plus Jamaican vernacular equivalents. Roadside is Priority 1 and the only
 * path where a bad reply has physical consequences, so this errs towards catching.
 */
const ROADSIDE_PATTERNS: RegExp[] = [
  /\b(?:i'?m |im |me )?strand(?:ed|ing)\b/i,
  /\bbroke\s?down\b|\bbreak\s?down\b|\bbruk\s?down\b|\bbruk\s?dung\b/i,
  /\bwon'?t start\b|\bwont start\b|\bnot start(?:ing)?\b|\bcan'?t start\b|\bnah start\b|\bwont crank\b|\bnot cranking\b/i,
  /\bdead\s?(?:battery|batt)\b|\bbattery\s?(?:dead|done|flat|drain)\b|\bbatt(?:ery)? nah\b/i,
  /\bflat\s?(?:tyre|tire)\b|\b(?:tyre|tire)\s?(?:flat|burst|puncture|bust)\b|\bpuncture\b/i,
  /\bcar\s?(?:dead|dead pon|dead pan|dead a|cut off|shut off|stop)\b|\bcar dead\b/i,
  /\bneed a (?:mechanic|tow|wrecker)\b.{0,20}\b(?:now|urgent|quick|asap)\b/i,
  /\b(?:send|sen)\s?(?:me\s?)?a (?:mechanic|tow|wrecker)\b/i,
  /\b(?:stuck|stick)\s?(?:on|pon|pan|inna|in)\s?(?:the\s?)?(?:road|highway|street|hill)\b/i,
  /\bon the (?:road|highway)\b.{0,25}\b(?:stuck|dead|stall|strand)\b/i,
  /\btow(?:ing)?\b.{0,15}\b(?:need|want|require)\b|\bneed(?:s|ing)?\b.{0,15}\btow(?:ing)?\b/i,
  /\bwrecker\b/i,
  /\boverheat(?:ing|ed)?\b/i,
  /\bengine (?:cut|cut off|stall(?:ed|ing)?|dead)\b/i,
  /\bout of gas\b|\bno gas\b|\bgas done\b|\brun out of (?:gas|fuel|petrol)\b/i,
  /\block(?:ed)? out (?:of|a) (?:the |mi |my )?car\b|\bkey lock inna\b/i,
  /\broadside assist(?:ance)?\b/i,
  /\bmi car dead\b|\bmy car dead\b|\bcar nah go\b|\bcar cyaan\b|\bcyaan move\b/i,
  /\baccident\b|\bcrash(?:ed)?\b|\bcollision\b|\bhit (?:a|the) (?:car|vehicle|wall)\b/i,
];

export function isRoadsideIntent(text: string | null): boolean {
  if (!text) return false;
  return ROADSIDE_PATTERNS.some((re) => re.test(text));
}

/** KB §5 problem classification. */
export function classifyRoadsideProblem(text: string | null): RoadsideCategory {
  if (!text) return "Unknown";
  const t = text.toLowerCase();
  if (/\btow|wrecker|recover|flatbed|winch|ditch|gully|can'?t move|cyaan move\b/.test(t)) {
    return "Recovery/Towing";
  }
  if (/\bbattery|batt|jump|start(?:er)?|crank|alternator|dead pon|won'?t start\b/.test(t)) {
    return "Battery/Starting";
  }
  if (/\btyre|tire|puncture|flat|rim|wheel|spare\b/.test(t)) return "Tyre";
  if (/\bgas|fuel|petrol|diesel|empty tank\b/.test(t)) return "Fuel";
  if (
    /\bengine|overheat|smoke|oil|belt|clutch|gear|transmission|brake|noise|knock|leak\b/.test(t)
  ) {
    return "Mechanical";
  }
  return "Unknown";
}

/** Accident, injury, fire, smoke or medical — always P1, always a human. */
export function isEmergencySignal(text: string | null): boolean {
  if (!text) return false;
  return /\b(?:accident|crash(?:ed)?|collision|injur(?:y|ed|ies)|hurt|bleeding|fire|burning|smoke|smoking|ambulance|unconscious|can'?t breathe|emergency)\b/i
    .test(text);
}

// ------------------------------------------------------------------ lead type

interface LeadRule {
  type: LeadType;
  tag: CampaignTag;
  re: RegExp;
}

/**
 * Ordered by the KB §21 first-30-day priority: roadside, inspection, parts, recruitment,
 * app guidance, OH-PEL. First match wins, so a message mentioning both roadside and an
 * inspection is treated as roadside.
 */
const LEAD_RULES: LeadRule[] = [
  {
    type: "INSPECTION_LEAD",
    tag: "INS",
    re:
      /\b(?:15[\s-]?point|fifteen[\s-]?point|inspection|inspect (?:my|the) (?:car|vehicle)|1500 inspection|1,500 inspection)\b/i,
  },
  {
    type: "PARTS_LEAD",
    tag: "PART",
    re:
      /\b(?:part|parts|spare(?:s| part)|alternator|starter|radiator|brake pad|bumper|windscreen|windshield|headlight|tail light|mirror|filter|belt|hose|shock|strut|clutch plate|gasket|injector|spark plug|battery for|tyre for|tire for)\b/i,
  },
  {
    type: "MECHANIC_LEAD",
    tag: "MEC",
    re:
      /\b(?:i(?:'?m| am) a mechanic|join as a mechanic|become a mechanic|work as a mechanic|mechanic job|roadside agent|sign up as (?:a )?(?:mechanic|agent)|mi a mechanic|register as a mechanic|apply as a mechanic)\b/i,
  },
  {
    type: "GARAGE_LEAD",
    tag: "GAR",
    re:
      /\b(?:my garage|our garage|i own a garage|garage owner|list my (?:garage|workshop|shop)|join as a garage|partner(?:ship)? with|workshop partner|commission)\b/i,
  },
  {
    type: "APPRENTICESHIP_LEAD",
    tag: "EDU",
    re:
      /\b(?:apprentice(?:ship)?|willing to learn|want to learn|learn(?:ing)? the trade|trainee|training programme|training program|no experience but)\b/i,
  },
  {
    type: "APP_SUPPORT",
    tag: "APP",
    re:
      /\b(?:app (?:not|won'?t|isn'?t|keep)|can'?t log ?in|cannot log ?in|login|log in problem|password|sign ?up (?:problem|issue)|download the app|app crash|error message|not showing|can'?t see my (?:booking|request)|update the app|verification code)\b/i,
  },
  {
    type: "OHPEL_LEAD",
    tag: "OHPEL",
    re: /\b(?:oh[\s-]?pel|ohpel)\b/i,
  },
  {
    type: "SERVICE_LEAD",
    tag: "OHPEL",
    re:
      /\b(?:servic(?:e|ing)|repair|fix (?:my|the) (?:car|vehicle)|diagnos(?:e|tic|tics)|brake|suspension|frontend|front end|oil change|tune ?up|book a mechanic|quotation|quote|estimate|how much (?:to|for|is)|maintenance)\b/i,
  },
];

const HUMAN_REQUEST =
  /\b(?:speak|talk|chat) (?:to|with) (?:a |an )?(?:human|person|real person|agent|somebody|someone|manager|supervisor)\b|\b(?:human|real person) please\b|\bstop the bot\b|\bare you a (?:bot|robot|machine)\b.{0,20}\bwant\b/i;

const COMPLAINT =
  /\b(?:complain(?:t|ing)?|unacceptable|disappointed|terrible service|poor service|rip(?:ped)? me off|scam|refund|my money back|thief|never came|didn'?t (?:come|show)|no show|damaged my|worse than|take (?:you|yuh) to court|report (?:you|yuh))\b/i;

export interface Classification {
  leadType: LeadType;
  campaignTag: CampaignTag | null;
  roadside: boolean;
  emergency: boolean;
  humanRequested: boolean;
  complaint: boolean;
}

export function classify(text: string | null, hasLocation = false): Classification {
  const roadside = isRoadsideIntent(text) || hasLocation;
  const humanRequested = text ? HUMAN_REQUEST.test(text) : false;
  const complaint = text ? COMPLAINT.test(text) : false;

  if (roadside) {
    return {
      leadType: "ROAD_SIDE_LEAD",
      campaignTag: "RA",
      roadside: true,
      emergency: isEmergencySignal(text),
      humanRequested,
      complaint,
    };
  }
  if (humanRequested || complaint) {
    return {
      leadType: "HUMAN_ESCALATION",
      campaignTag: null,
      roadside: false,
      emergency: false,
      humanRequested,
      complaint,
    };
  }
  for (const rule of LEAD_RULES) {
    if (text && rule.re.test(text)) {
      return {
        leadType: rule.type,
        campaignTag: rule.tag,
        roadside: false,
        emergency: false,
        humanRequested,
        complaint,
      };
    }
  }
  return {
    leadType: "GENERAL_ENQUIRY",
    campaignTag: null,
    roadside: false,
    emergency: false,
    humanRequested,
    complaint,
  };
}

// ------------------------------------------------------------------ source

const CTWA_SOURCE_MAP: Array<[RegExp, Source]> = [
  [/instagram|\big\b/i, "Instagram"],
  [/facebook|\bfb\b/i, "Facebook"],
  [/tiktok/i, "TikTok"],
  [/google|adwords|gads/i, "Google"],
  [/website|site|web/i, "Website"],
  [/referral|refer/i, "Referral"],
  [/whatsapp/i, "WhatsApp"],
];

const TAGS: CampaignTag[] = ["RA", "INS", "PART", "MEC", "GAR", "APP", "OHPEL", "EDU"];

export interface SourceResult {
  source: Source;
  entryPoint: "ctwa" | "organic" | "link";
  campaignTag: CampaignTag | null;
  detail: string | null;
  ctwaClid: string | null;
}

/**
 * Resolve entry point, source and campaign tag (spec §4).
 *
 * Order: the `referral` payload on a click-to-WhatsApp entry, then a `ref` parameter carried
 * by a wa.me link, then Other/Unknown. Never guess a paid source from message content — a
 * wrong attribution is worse than an honest Other/Unknown.
 */
export function resolveSource(
  referral: Record<string, string> | null,
  refParam: string | null,
): SourceResult {
  if (referral && Object.keys(referral).length > 0) {
    const hay = [
      referral.source_type,
      referral.source_id,
      referral.source_url,
      referral.headline,
    ].filter(Boolean).join(" ");
    const matched = CTWA_SOURCE_MAP.find(([re]) => re.test(hay));
    return {
      source: matched?.[1] ?? "Facebook", // Meta ad platforms are the only CTWA origins
      entryPoint: "ctwa",
      campaignTag: tagFromRef(hay),
      detail: referral.source_url ?? referral.headline ?? referral.source_id ?? null,
      ctwaClid: referral.ctwa_clid ?? null,
    };
  }
  if (refParam) {
    const matched = CTWA_SOURCE_MAP.find(([re]) => re.test(refParam));
    return {
      source: matched?.[1] ?? "Other/Unknown",
      entryPoint: "link",
      campaignTag: tagFromRef(refParam),
      detail: refParam,
      ctwaClid: null,
    };
  }
  return {
    source: "Other/Unknown",
    entryPoint: "organic",
    campaignTag: null,
    detail: null,
    ctwaClid: null,
  };
}

/** Campaign tags travel in the ref string, e.g. "ref=fb_RA_aug26". */
export function tagFromRef(ref: string | null): CampaignTag | null {
  if (!ref) return null;
  const upper = ref.toUpperCase();
  for (const t of TAGS) {
    if (new RegExp(`(?:^|[^A-Z])${t}(?:[^A-Z]|$)`).test(upper)) return t;
  }
  return null;
}

/** wa.me/…?text=… link payloads carry the ref in the first message body. */
export function refFromText(text: string | null): string | null {
  if (!text) return null;
  const m = text.match(/\bref[:=]\s*([A-Za-z0-9_\-]+)/);
  return m ? m[1] : null;
}
