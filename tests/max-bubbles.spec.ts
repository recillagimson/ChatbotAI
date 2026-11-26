import { describe, it, expect } from "vitest";
import { resolveMaxBubbles, splitIntoMessages, MAX_BUBBLES } from "@/lib/message-split";
import { planDeliveryBubbles } from "@/lib/link-flow";

describe("resolveMaxBubbles", () => {
  it("uses the bot's value when it is 1..10", () => {
    expect(resolveMaxBubbles(1)).toBe(1);
    expect(resolveMaxBubbles(3)).toBe(3);
    expect(resolveMaxBubbles(10)).toBe(10);
  });
  it("falls back to the platform default for missing or bad values", () => {
    for (const v of [undefined, null, 0, -1, 11, 2.5, "2", Number.NaN]) {
      expect(resolveMaxBubbles(v), String(v)).toBe(MAX_BUBBLES);
    }
  });
});

describe("one message per reply", () => {
  const reply =
    "Here's how it works:\n\n1️⃣ Free audit.\n2️⃣ We find what's hurting you.\n3️⃣ A real plan.\n\nLast question: are you ready?";
  it("keeps every paragraph in a single bubble", () => {
    const out = splitIntoMessages(reply, 1);
    expect(out).toHaveLength(1);
    expect(out[0]).toContain("1️⃣ Free audit.");
    expect(out[0]).toContain("Last question: are you ready?");
  });
  it("still puts a link flow after the text", () => {
    const plan = planDeliveryBubbles(
      [
        { kind: "text", text: reply },
        { kind: "flow", flowNs: "F", name: "Send Link" } as never,
      ],
      1
    );
    expect(plan.map((s) => s.kind)).toEqual(["text", "flow"]);
  });
});
