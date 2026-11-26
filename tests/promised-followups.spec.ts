import { describe, it, expect } from "vitest";
import {
  FOLLOW_UP_HORIZON_DAYS,
  parseFollowUpDate,
  cleanFollowUpNote,
  followUpWrite,
  followUpWhen,
  isOpenPromisedFollowup,
  validateManualFollowUp,
} from "@/lib/promised-followups";
import { parseClassification } from "@/lib/conversation-classify";

const TODAY = "2026-10-20"; // a Tuesday

describe("parseFollowUpDate", () => {
  it("accepts a resolved date from today up to the horizon", () => {
    expect(parseFollowUpDate("2026-10-20", TODAY)).toBe("2026-10-20");
    expect(parseFollowUpDate(" 2026-10-23 ", TODAY)).toBe("2026-10-23");
  });

  it("rejects a past date, a far-off date, and junk", () => {
    expect(parseFollowUpDate("2026-10-19", TODAY)).toBeNull();
    expect(parseFollowUpDate("2027-10-23", TODAY)).toBeNull();
    expect(parseFollowUpDate("Friday", TODAY)).toBeNull();
    expect(parseFollowUpDate("2026-13-45", TODAY)).toBeNull();
    expect(parseFollowUpDate(null, TODAY)).toBeNull();
    expect(parseFollowUpDate(20261023, TODAY)).toBeNull();
  });

  it("keeps the horizon generous enough for 'end of next month'", () => {
    expect(FOLLOW_UP_HORIZON_DAYS).toBeGreaterThanOrEqual(60);
  });
});

describe("cleanFollowUpNote", () => {
  it("trims, collapses whitespace and caps the length", () => {
    expect(cleanFollowUpNote("  payday \n friday ")).toBe("payday friday");
    expect(cleanFollowUpNote("x".repeat(200))?.length).toBe(80);
    expect(cleanFollowUpNote("   ")).toBeNull();
    expect(cleanFollowUpNote(42)).toBeNull();
  });
});

describe("followUpWrite", () => {
  const detected = { on: "2026-10-23", note: "payday" };

  it("writes a newly detected date onto a thread with none", () => {
    expect(followUpWrite({ follow_up_on: null, follow_up_done_at: null }, detected)).toEqual({
      follow_up_on: "2026-10-23",
      follow_up_note: "payday",
      follow_up_done_at: null,
    });
  });

  it("does nothing when nothing was detected", () => {
    expect(followUpWrite({ follow_up_on: "2026-10-23", follow_up_done_at: null }, null)).toBeNull();
  });

  it("does not reopen a date someone already marked done", () => {
    expect(
      followUpWrite({ follow_up_on: "2026-10-23", follow_up_done_at: "2026-10-23T15:00:00Z" }, detected)
    ).toBeNull();
  });

  it("does not rewrite the same open date", () => {
    expect(followUpWrite({ follow_up_on: "2026-10-23", follow_up_done_at: null }, detected)).toBeNull();
  });

  it("moves to a new date and reopens it when the lead names a different day", () => {
    expect(
      followUpWrite(
        { follow_up_on: "2026-10-23", follow_up_done_at: "2026-10-23T15:00:00Z" },
        { on: "2026-10-30", note: null }
      )
    ).toEqual({ follow_up_on: "2026-10-30", follow_up_note: null, follow_up_done_at: null });
  });

  it("treats a missing snapshot (column not migrated yet) as empty", () => {
    expect(followUpWrite(undefined, detected)).toEqual({
      follow_up_on: "2026-10-23",
      follow_up_note: "payday",
      follow_up_done_at: null,
    });
  });
});

describe("followUpWhen", () => {
  it("labels overdue, today and upcoming against today's date", () => {
    expect(followUpWhen("2026-10-12", TODAY)).toEqual({ status: "overdue", days: -8 });
    expect(followUpWhen("2026-10-20", TODAY)).toEqual({ status: "today", days: 0 });
    expect(followUpWhen("2026-10-23", TODAY)).toEqual({ status: "upcoming", days: 3 });
  });
});

describe("isOpenPromisedFollowup", () => {
  const base = {
    follow_up_on: "2026-10-23",
    follow_up_done_at: null,
    confirmed_at: null,
    tag: "lead",
  };

  it("is open for a dated, undone, unconverted lead", () => {
    expect(isOpenPromisedFollowup(base)).toBe(true);
    expect(isOpenPromisedFollowup({ ...base, tag: "needs_human" })).toBe(true);
  });

  it("closes when done, subscribed, disqualified, spam, or undated", () => {
    expect(isOpenPromisedFollowup({ ...base, follow_up_done_at: "2026-10-23T10:00:00Z" })).toBe(false);
    expect(isOpenPromisedFollowup({ ...base, confirmed_at: "2026-10-22T10:00:00Z" })).toBe(false);
    expect(isOpenPromisedFollowup({ ...base, tag: "subscribed" })).toBe(false);
    expect(isOpenPromisedFollowup({ ...base, tag: "disqualified" })).toBe(false);
    expect(isOpenPromisedFollowup({ ...base, tag: "bot" })).toBe(false);
    expect(isOpenPromisedFollowup({ ...base, follow_up_on: null })).toBe(false);
  });
});

describe("validateManualFollowUp", () => {
  it("accepts a valid date and note, and clears the done stamp", () => {
    expect(validateManualFollowUp({ on: "2026-10-30", note: " retirement deposit " }, TODAY)).toEqual({
      ok: true,
      patch: { follow_up_on: "2026-10-30", follow_up_note: "retirement deposit", follow_up_done_at: null },
    });
  });

  it("rejects a past or malformed date", () => {
    expect(validateManualFollowUp({ on: "2026-10-01" }, TODAY).ok).toBe(false);
    expect(validateManualFollowUp({ on: "soon" }, TODAY).ok).toBe(false);
  });

  it("allows a date a full year out when set by hand", () => {
    expect(validateManualFollowUp({ on: "2027-10-01" }, TODAY).ok).toBe(true);
  });
});

describe("parseClassification follow-up date", () => {
  it("reads a promised date independent of the tag", () => {
    const r = parseClassification(
      '{"tag":"lead","start_on":null,"start_note":null,"follow_up_on":"2026-10-23","follow_up_note":"payday"}',
      TODAY
    );
    expect(r.tag).toBe("lead");
    expect(r.followUpOn).toBe("2026-10-23");
    expect(r.followUpNote).toBe("payday");
  });

  it("falls back to the start date for starting_later", () => {
    const r = parseClassification(
      '{"tag":"starting_later","start_on":"2026-10-26","start_note":"next Monday"}',
      TODAY
    );
    expect(r.followUpOn).toBe("2026-10-26");
    expect(r.followUpNote).toBe("next Monday");
  });

  it("drops a past follow-up date and never throws on junk", () => {
    expect(parseClassification('{"tag":"lead","follow_up_on":"2026-10-01"}', TODAY).followUpOn).toBeNull();
    expect(parseClassification("not json", TODAY)).toEqual({
      tag: "lead",
      startOn: null,
      startNote: null,
      followUpOn: null,
      followUpNote: null,
    });
  });
});
