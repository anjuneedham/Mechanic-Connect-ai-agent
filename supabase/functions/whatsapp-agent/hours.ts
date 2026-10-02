/**
 * hours.ts — business hours and promo validity, in the client's local time.
 *
 * Both are honesty features rather than conveniences:
 *  - Outside business hours the customer is told plainly when a human will respond, instead of
 *    being left to assume someone is reading the thread at 11pm.
 *  - Once the promo end date passes, J$1,500 stops being quotable. guardrails.ts drops it from
 *    the approved figure set, so an expired price cannot be sent even if the model offers it.
 *
 * Jamaica is UTC-05:00 with no DST, so a fixed offset is correct here and avoids pulling in a
 * timezone database. `utc_offset_minutes` is per client for the day another market is added.
 */
import type { ClientConfig } from "./types.ts";

export type DayKey = "sun" | "mon" | "tue" | "wed" | "thu" | "fri" | "sat";

const DAYS: DayKey[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const DAY_NAMES: Record<DayKey, string> = {
  sun: "Sunday",
  mon: "Monday",
  tue: "Tuesday",
  wed: "Wednesday",
  thu: "Thursday",
  fri: "Friday",
  sat: "Saturday",
};

export interface LocalTime {
  day: DayKey;
  dayIndex: number;
  minutes: number;
  hhmm: string;
  date: string;
}

/** Wall-clock time in the client's timezone. */
export function localTime(client: ClientConfig, now: Date = new Date()): LocalTime {
  const offset = client.utc_offset_minutes ?? 0;
  const shifted = new Date(now.getTime() + offset * 60_000);
  const dayIndex = shifted.getUTCDay();
  const minutes = shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
  return {
    day: DAYS[dayIndex],
    dayIndex,
    minutes,
    hhmm: `${String(shifted.getUTCHours()).padStart(2, "0")}:${
      String(shifted.getUTCMinutes()).padStart(2, "0")
    }`,
    date: shifted.toISOString().slice(0, 10),
  };
}

function toMinutes(hhmm: string): number | null {
  const m = hhmm.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const mins = Number(m[1]) * 60 + Number(m[2]);
  return Number.isFinite(mins) ? mins : null;
}

/** True when the client has supplied any hours at all. */
export function hoursKnown(client: ClientConfig): boolean {
  const h = client.business_hours;
  if (!h) return false;
  return DAYS.some((d) => Array.isArray(h[d]) && h[d]!.length === 2);
}

export type OpenState = "open" | "closed" | "unknown";

/**
 * Open, closed, or unknown. `unknown` is distinct from `closed` on purpose: with no hours
 * supplied the agent must not imply either, and must not state a response timeframe.
 */
export function openState(client: ClientConfig, now: Date = new Date()): OpenState {
  if (!hoursKnown(client)) return "unknown";
  const t = localTime(client, now);
  const today = client.business_hours?.[t.day];
  if (!Array.isArray(today) || today.length !== 2) return "closed";
  const open = toMinutes(today[0]);
  const close = toMinutes(today[1]);
  if (open === null || close === null) return "closed";
  return t.minutes >= open && t.minutes < close ? "open" : "closed";
}

export function formatTime(hhmm: string): string {
  const mins = toMinutes(hhmm);
  if (mins === null) return hhmm;
  const h24 = Math.floor(mins / 60);
  const m = mins % 60;
  const period = h24 < 12 ? "am" : "pm";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return m === 0 ? `${h12}${period}` : `${h12}:${String(m).padStart(2, "0")}${period}`;
}

/**
 * Plain-language description of the next opening, e.g. "tomorrow from 8am" or
 * "Monday from 8am". Returns null when hours are unknown — the caller must then say nothing
 * about timing rather than invent a window.
 */
export function nextOpenDescription(client: ClientConfig, now: Date = new Date()): string | null {
  if (!hoursKnown(client)) return null;
  const t = localTime(client, now);
  const h = client.business_hours!;

  // Later today?
  const today = h[t.day];
  if (Array.isArray(today) && today.length === 2) {
    const open = toMinutes(today[0]);
    if (open !== null && t.minutes < open) return `later today from ${formatTime(today[0])}`;
  }

  for (let i = 1; i <= 7; i++) {
    const day = DAYS[(t.dayIndex + i) % 7];
    const window = h[day];
    if (!Array.isArray(window) || window.length !== 2) continue;
    const when = i === 1 ? "tomorrow" : DAY_NAMES[day];
    return `${when} from ${formatTime(window[0])}`;
  }
  return null;
}

/** Human-readable week, for the system prompt. Null when unknown. */
export function hoursSummary(client: ClientConfig): string | null {
  if (!hoursKnown(client)) return null;
  const h = client.business_hours!;
  return DAYS.map((d) => {
    const w = h[d];
    return Array.isArray(w) && w.length === 2
      ? `${DAY_NAMES[d]} ${formatTime(w[0])}–${formatTime(w[1])}`
      : `${DAY_NAMES[d]} closed`;
  }).join(", ");
}

// ---------------------------------------------------------------- promo

export type PromoState = "live" | "expired" | "no_end_date";

/**
 * KB §6 calls the J$1,500 inspection a limited-time offer. The end date is inclusive: the
 * promo is live through the whole of that local day.
 */
export function promoState(client: ClientConfig, now: Date = new Date()): PromoState {
  const end = client.promo?.inspection_promo_end_date;
  if (!end || typeof end !== "string") return "no_end_date";
  const t = localTime(client, now);
  return t.date <= end ? "live" : "expired";
}

/** Whether the promotional J$1,500 figure may still be quoted. */
export function promoActive(client: ClientConfig, now: Date = new Date()): boolean {
  return promoState(client, now) !== "expired";
}
