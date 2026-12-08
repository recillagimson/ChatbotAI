import { describe, it, expect } from "vitest";
import { firstReplyTextFor, isWithinWorkingHours, localClock, parseClock } from "@/lib/working-hours";
import { messageMatchesGroup } from "@/lib/keyword-triggers";
import type { WorkingHours } from "@/lib/types";

// A keyword group's set message switches to its after-hours text outside working hours.
const ET: WorkingHours = { timezone: "America/New_York", start: "09:00", end: "20:00", days: [1, 2, 3, 4, 5] };
const group = { first_reply_text: "Day text", after_hours_text: "Night text", working_hours: ET };
// December: New York is UTC-5.
const at = (iso: string) => new Date(iso);

describe("isWithinWorkingHours", () => {
  it("Wednesday 9:00 ET is inside, 8:59 is not", () => {
    expect(isWithinWorkingHours(ET, at("2026-12-09T14:00:00Z"))).toBe(true);
    expect(isWithinWorkingHours(ET, at("2026-12-09T13:59:00Z"))).toBe(false);
  });
  it("8pm ET is the end (exclusive)", () => {
    expect(isWithinWorkingHours(ET, at("2026-12-10T00:59:00Z"))).toBe(true); // Wed 19:59
    expect(isWithinWorkingHours(ET, at("2026-12-10T01:00:00Z"))).toBe(false); // Wed 20:00
  });
  it("uses the business's day, not UTC's", () => {
    // Saturday 02:00 UTC is still Friday 21:00 ET: after hours by the clock, not the weekend.
    expect(localClock("America/New_York", at("2026-12-12T02:00:00Z"))).toEqual({ day: 5, minutes: 21 * 60 });
    // Friday 19:00 ET = Saturday 00:00 UTC: inside.
    expect(isWithinWorkingHours(ET, at("2026-12-12T00:00:00Z"))).toBe(true);
  });
  it("weekends are after hours all day", () => {
    expect(isWithinWorkingHours(ET, at("2026-12-12T17:00:00Z"))).toBe(false); // Sat noon
    expect(isWithinWorkingHours(ET, at("2026-12-13T17:00:00Z"))).toBe(false); // Sun noon
  });
  it("follows daylight saving", () => {
    // July: New York is UTC-4, so 13:00 UTC is 9:00 ET on a Monday.
    expect(isWithinWorkingHours(ET, at("2026-07-13T13:00:00Z"))).toBe(true);
    expect(isWithinWorkingHours(ET, at("2026-07-13T12:59:00Z"))).toBe(false);
  });
  it("an overnight window belongs to the day it starts", () => {
    const night: WorkingHours = { timezone: "America/New_York", start: "22:00", end: "02:00", days: [5] };
    expect(isWithinWorkingHours(night, at("2026-12-12T04:00:00Z"))).toBe(true); // Fri 23:00
    expect(isWithinWorkingHours(night, at("2026-12-12T06:00:00Z"))).toBe(true); // Sat 01:00
    expect(isWithinWorkingHours(night, at("2026-12-13T06:00:00Z"))).toBe(false); // Sun 01:00
  });
  it("a broken setting counts as inside", () => {
    const now = at("2026-12-13T17:00:00Z");
    expect(isWithinWorkingHours({ ...ET, timezone: "Not/AZone" }, now)).toBe(true);
    expect(isWithinWorkingHours({ ...ET, start: "9am" }, now)).toBe(true);
    expect(isWithinWorkingHours({ ...ET, days: [] }, now)).toBe(true);
    expect(isWithinWorkingHours({ ...ET, end: "09:00" }, now)).toBe(true);
    expect(isWithinWorkingHours(null, now)).toBe(true);
  });
});

describe("firstReplyTextFor", () => {
  it("picks by the clock", () => {
    expect(firstReplyTextFor(group, at("2026-12-09T15:00:00Z"))).toBe("Day text");
    expect(firstReplyTextFor(group, at("2026-12-10T03:00:00Z"))).toBe("Night text");
  });
  it("without both settings it always sends the normal text", () => {
    const night = at("2026-12-10T03:00:00Z");
    expect(firstReplyTextFor({ ...group, after_hours_text: "  " }, night)).toBe("Day text");
    expect(firstReplyTextFor({ ...group, working_hours: null }, night)).toBe("Day text");
    expect(firstReplyTextFor({ first_reply_text: " Day text " }, night)).toBe("Day text");
  });
});

describe("parseClock", () => {
  it("reads HH:MM", () => {
    expect(parseClock("09:00")).toBe(540);
    expect(parseClock("20:00")).toBe(1200);
    expect(parseClock("24:00")).toBe(1440);
    expect(parseClock("25:00")).toBeNull();
    expect(parseClock("")).toBeNull();
  });
});

it("the form message matches the lead-form keyword group", () => {
  const msg = "Hello! I filled out your form and would like to know more about your business.\nFirst name: A";
  expect(
    messageMatchesGroup(msg, { id: "f", keywords: ["filled out your form"], exclude: [], first_reply_mode: "message", first_reply_text: "x", on_repeat: "ai", enabled: true })
  ).toBe(true);
});
