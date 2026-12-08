import type { KeywordGroup, WorkingHours } from "@/lib/types";

// Working hours for a keyword group's set message: outside them, the group sends
// its after-hours text instead (e.g. "the team will reach out on the next business
// day"). Hours live on the group (JSONB), so no column and no migration.

export const DEFAULT_WORKING_HOURS: WorkingHours = {
  timezone: "America/New_York",
  start: "09:00",
  end: "20:00",
  days: [1, 2, 3, 4, 5],
};

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "HH:MM" -> minutes after midnight, or null when malformed. */
export function parseClock(s: unknown): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(s ?? "").trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 24 || min > 59 || (h === 24 && min > 0)) return null;
  return h * 60 + min;
}

/** Weekday (0 = Sunday) and minutes after midnight at `now` in `timezone`, or null for a bad timezone. */
export function localClock(timezone: string, now: Date): { day: number; minutes: number } | null {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(now);
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
    const day = WEEKDAYS.indexOf(get("weekday"));
    const hour = Number(get("hour")) % 24;
    const minute = Number(get("minute"));
    if (day < 0 || !Number.isFinite(hour) || !Number.isFinite(minute)) return null;
    return { day, minutes: hour * 60 + minute };
  } catch {
    return null;
  }
}

/**
 * True when `now` falls inside the hours. Anything malformed (bad timezone or clock,
 * no days) counts as inside, so a broken setting sends the normal message rather
 * than telling every lead the team is away. A start after the end spans midnight;
 * the day is the day the window starts.
 */
export function isWithinWorkingHours(hours: WorkingHours | null | undefined, now: Date): boolean {
  if (!hours) return true;
  const start = parseClock(hours.start);
  const end = parseClock(hours.end);
  const days = Array.isArray(hours.days) ? hours.days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6) : [];
  if (start === null || end === null || start === end || days.length === 0) return true;
  const clock = localClock(hours.timezone || DEFAULT_WORKING_HOURS.timezone, now);
  if (!clock) return true;
  if (start < end) return days.includes(clock.day) && clock.minutes >= start && clock.minutes < end;
  if (clock.minutes >= start) return days.includes(clock.day);
  return clock.minutes < end && days.includes((clock.day + 6) % 7);
}

/** The group's set first message for `now`: the after-hours text outside its working hours, else the normal text. */
export function firstReplyTextFor(group: Pick<KeywordGroup, "first_reply_text" | "after_hours_text" | "working_hours">, now: Date): string {
  const normal = group.first_reply_text?.trim() ?? "";
  const after = group.after_hours_text?.trim() ?? "";
  if (!after || !group.working_hours) return normal;
  return isWithinWorkingHours(group.working_hours, now) ? normal : after;
}
