/**
 * Promised follow-up dates - the day a lead said they'd pay, join or get back
 * in touch ("Friday when I get paid", "wait til oct 30").
 *
 * Separate from `start_on`/`start_note` on purpose. Those belong to the
 * `starting_later` tag, pause the drip, and are wiped whenever the tag moves
 * (a silent turn flips a thread to needs_human and clears them). A promise has
 * to survive that, because the whole point is a person following up on the day.
 * So it lives in its own columns - `follow_up_on`, `follow_up_note`,
 * `follow_up_done_at` - that only a new promise, a person, or a reset change.
 *
 * The date is detected by the conversation classifier (lib/conversation-classify.ts)
 * and written at webhook step 9a through `followUpWrite`; people set or dismiss it
 * from the conversation page and the Follow-ups lists. Pure functions only.
 * Tests: tests/promised-followups.spec.ts.
 */

/** A detected promise further out than this is almost surely a misread duration. */
export const FOLLOW_UP_HORIZON_DAYS = 120;
/** A date set by hand can be further out - a person chose it. */
const MANUAL_HORIZON_DAYS = 400;
const NOTE_MAX = 80;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Today's date (YYYY-MM-DD) in UTC - the same clock the classifier resolves against. */
export function todayIso(nowMs: number = Date.now()): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

/** Whole days from YYYY-MM-DD `a` to `b` (b − a). NaN when either is not a real date. */
function daysBetween(a: string, b: string): number {
  const ta = Date.parse(`${a}T00:00:00Z`);
  const tb = Date.parse(`${b}T00:00:00Z`);
  if (Number.isNaN(ta) || Number.isNaN(tb)) return NaN;
  // Date.parse rolls "2026-02-31" into March; a real date round-trips unchanged.
  if (new Date(tb).toISOString().slice(0, 10) !== b) return NaN;
  return Math.round((tb - ta) / 86_400_000);
}

function boundedDate(raw: unknown, today: string, horizon: number): string | null {
  if (typeof raw !== "string") return null;
  const on = raw.trim();
  if (!ISO_DATE_RE.test(on)) return null;
  const delta = daysBetween(today, on);
  if (Number.isNaN(delta) || delta < 0 || delta > horizon) return null;
  return on;
}

/** A classifier-detected date: real, today or later, within FOLLOW_UP_HORIZON_DAYS. */
export function parseFollowUpDate(raw: unknown, today: string): string | null {
  return boundedDate(raw, today, FOLLOW_UP_HORIZON_DAYS);
}

/** The short reason in the lead's words ("payday"), single-line and capped. */
export function cleanFollowUpNote(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const note = raw.replace(/\s+/g, " ").trim();
  return note ? note.slice(0, NOTE_MAX) : null;
}

export interface FollowUpPatch {
  follow_up_on: string;
  follow_up_note: string | null;
  follow_up_done_at: null;
}

/**
 * What to write for a date the classifier just detected, or null to write nothing.
 *
 * The same date is never rewritten: that keeps a dismissed promise dismissed when
 * a later turn re-reads the same "Friday" from the history, and avoids a pointless
 * write on every message. A DIFFERENT date is a new promise, so it replaces the old
 * one and reopens it.
 */
export function followUpWrite(
  current: { follow_up_on?: string | null; follow_up_done_at?: string | null } | null | undefined,
  detected: { on: string; note: string | null } | null
): FollowUpPatch | null {
  if (!detected) return null;
  if ((current?.follow_up_on ?? null) === detected.on) return null;
  return { follow_up_on: detected.on, follow_up_note: detected.note, follow_up_done_at: null };
}

export type FollowUpStatus = "overdue" | "today" | "upcoming";

/** Where a promised date sits relative to today, with the signed day count. */
export function followUpWhen(on: string, today: string): { status: FollowUpStatus; days: number } {
  const days = daysBetween(today, on);
  if (Number.isNaN(days)) return { status: "upcoming", days: 0 };
  return { status: days < 0 ? "overdue" : days === 0 ? "today" : "upcoming", days };
}

/** Tags that end the chase: the lead converted, or is not a lead at all. */
const CLOSED_TAGS = new Set(["subscribed", "disqualified", "bot"]);

/** Does this thread belong on a Follow-ups list right now? */
export function isOpenPromisedFollowup(c: {
  follow_up_on?: string | null;
  follow_up_done_at?: string | null;
  confirmed_at?: string | null;
  tag?: string | null;
}): boolean {
  return (
    !!c.follow_up_on &&
    !c.follow_up_done_at &&
    !c.confirmed_at &&
    !CLOSED_TAGS.has(c.tag ?? "")
  );
}

/** Validate a date a person typed in. Allows further out than a detected one. */
export function validateManualFollowUp(
  input: { on?: unknown; note?: unknown },
  today: string
): { ok: true; patch: FollowUpPatch } | { ok: false; error: string } {
  const on = boundedDate(input.on, today, MANUAL_HORIZON_DAYS);
  if (!on) return { ok: false, error: "Pick a date from today onward." };
  return {
    ok: true,
    patch: { follow_up_on: on, follow_up_note: cleanFollowUpNote(input.note), follow_up_done_at: null },
  };
}

/** "Fri, Oct 23" - the date as people read it, independent of the server's zone. */
export function followUpDateLabel(on: string): string {
  const d = new Date(`${on}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return on;
  return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
}

/** "3 days overdue" / "Today" / "In 3 days" / "Tomorrow". */
export function followUpRelative(on: string, today: string): string {
  const { status, days } = followUpWhen(on, today);
  if (status === "today") return "Today";
  if (status === "overdue") return `${-days} day${days === -1 ? "" : "s"} overdue`;
  return days === 1 ? "Tomorrow" : `In ${days} days`;
}
