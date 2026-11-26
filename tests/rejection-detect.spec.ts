import { describe, it, expect } from "vitest";
import { detectRejection } from "@/lib/rejection-detect";
import { decideDisqualify } from "@/lib/conversation-screen";

describe("detectRejection", () => {
  it("catches the live refusals as certain rejections", () => {
    for (const m of [
      "Not interested",
      "not interested",
      "I'm not interested.",
      "I'm not interested right now.",
      "Sorry not interested anymore",
      "not interested, thanks",
      "No not interested",
      "leave me alone",
      "Please stop messaging me",
      "remove me",
      "No me interesa",
    ]) {
      expect(detectRejection(m), m).toBe("rejection");
    }
  });

  it("treats a bare no-thanks as a decline (the AI screen must agree)", () => {
    for (const m of ["No thanks", "No thank you", "no thanks, I'm good", "Oh no thanks"]) {
      expect(detectRejection(m), m).toBe("decline");
    }
  });

  it("flags insults aimed at us anywhere in the message", () => {
    expect(detectRejection("fuck you")).toBe("abuse");
    expect(detectRejection("this is a scam, fuck off")).toBe("abuse");
    expect(detectRejection("STFU")).toBe("abuse");
  });

  it("leaves leads who still want something to the AI screen", () => {
    for (const m of [
      "not interested in getting credit, just clean up my file",
      "No I'm good thanks credit not broken",
      "my credit is fucked honestly",
      "this shit is stressing me out",
      "not right now",
      "when I get paid",
      "no",
      "thanks",
      "I'm good",
      "how much is it? not interested if it's over $300",
      "",
    ]) {
      expect(detectRejection(m), m).toBe(null);
    }
  });

  it("judges a burst by its newest line", () => {
    expect(detectRejection("how much is it?\nnot interested")).toBe("rejection");
    expect(detectRejection("not interested\nactually wait, how much?")).toBe(null);
  });

  it("never throws on junk", () => {
    expect(detectRejection(undefined)).toBe(null);
    expect(detectRejection(null)).toBe(null);
    // @ts-expect-error - runtime junk
    expect(detectRejection(42)).toBe(null);
  });
});

describe("decideDisqualify certain", () => {
  it("skips the grace strike for a certain rejection from an engaged lead", () => {
    expect(
      decideDisqualify({ outcome: "disqualified", engaged: true, strikes: 0, certain: true })
    ).toEqual({ kind: "silence", tag: "disqualified" });
  });
  it("keeps the grace strike for a model-only verdict", () => {
    expect(decideDisqualify({ outcome: "disqualified", engaged: true, strikes: 0 })).toEqual({
      kind: "soft",
      strikes: 1,
    });
  });
});
