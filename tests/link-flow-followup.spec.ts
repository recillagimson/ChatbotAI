import { describe, it, expect, vi, beforeEach } from "vitest";

// Follow-ups send the link BUTTON: a link token in a follow-up's text fires the bot's
// ManyChat link flow at the spot it was written, like a live reply, and never reaches
// the lead as text.

const calls: { kind: "text" | "flow"; text?: string; assets?: number; ns?: string }[] = [];
let failOn: "text" | "flow" | null = null;

vi.mock("@/lib/manychat", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/manychat")>()),
  sendManychatMedia: vi.fn(async (o: { text?: string; assets: unknown[] }) => {
    if (failOn === "text") throw new Error("send failed");
    calls.push({ kind: "text", text: o.text ?? "", assets: o.assets.length });
  }),
  sendManychatFlow: vi.fn(async (o: { flowNs: string }) => {
    if (failOn === "flow") throw new Error("flow failed");
    calls.push({ kind: "flow", ns: o.flowNs });
  }),
}));

import { planFollowupDelivery, sendFollowup } from "@/lib/followup";
import type { LinkFlowConfig } from "@/lib/link-flow";
import type { FollowupAsset, FollowupStep } from "@/lib/types";

const linkFlow = {
  link_flow_enabled: true,
  link_flow_ns: null,
  link_flow_name: null,
  link_flow_ns_fb: null,
  link_flow_name_fb: null,
  link_flow_token: null,
  link_flows: [
    { token: "[[skool_link]]", ns: "ns_skool", name: "Send Link", ns_fb: "ns_skool_fb", name_fb: "Send Link" },
    { token: "[[funding_link]]", ns: "ns_fund", name: "Book_Funding_Link", ns_fb: null, name_fb: null },
  ],
} as unknown as LinkFlowConfig;

describe("planFollowupDelivery", () => {
  it("turns a link token into its flow, after the text", () => {
    const p = planFollowupDelivery({
      text: "quick check-in, after you join an expert reviews your file. join here\n[[skool_link]]",
      hasAssets: false,
      linkFlow,
      platform: "instagram",
    });
    expect(p.actions).toEqual([
      { kind: "text", text: "quick check-in, after you join an expert reviews your file. join here", withAssets: false },
      { kind: "flow", ns: "ns_skool", name: "Send Link" },
    ]);
    expect(p.cleanText).not.toContain("[[");
    expect(p.fired).toEqual([{ ns: "ns_skool", name: "Send Link" }]);
  });

  it("uses the Messenger flow on Messenger", () => {
    const p = planFollowupDelivery({ text: "here\n[[skool_link]]", hasAssets: false, linkFlow, platform: "messenger" });
    expect(p.actions[1]).toEqual({ kind: "flow", ns: "ns_skool_fb", name: "Send Link" });
  });

  it("strips a token with no flow on this channel instead of sending it as text", () => {
    const noIg = {
      ...linkFlow,
      link_flows: [{ token: "[[skool_link]]", ns: "", name: null, ns_fb: "ns_fb_only", name_fb: "x" }],
    } as unknown as LinkFlowConfig;
    const p = planFollowupDelivery({ text: "join here\n[[skool_link]]", hasAssets: false, linkFlow: noIg, platform: "instagram" });
    expect(p.actions).toEqual([{ kind: "text", text: "join here", withAssets: false }]);
    expect(p.fired).toEqual([]);
  });

  it("sends the same link once even if written twice", () => {
    const p = planFollowupDelivery({
      text: "a\n[[skool_link]]\nb\n[[skool_link]]",
      hasAssets: false,
      linkFlow,
      platform: "instagram",
    });
    expect(p.actions.filter((a) => a.kind === "flow")).toHaveLength(1);
  });

  it("puts the step's pictures with the first text", () => {
    const p = planFollowupDelivery({ text: "look\n[[skool_link]]\nthen this", hasAssets: true, linkFlow, platform: "instagram" });
    expect(p.actions).toEqual([
      { kind: "text", text: "look", withAssets: true },
      { kind: "flow", ns: "ns_skool", name: "Send Link" },
      { kind: "text", text: "then this", withAssets: false },
    ]);
  });

  it("sends pictures first when the text is only a token", () => {
    const p = planFollowupDelivery({ text: "[[skool_link]]", hasAssets: true, linkFlow, platform: "instagram" });
    expect(p.actions).toEqual([{ kind: "assets" }, { kind: "flow", ns: "ns_skool", name: "Send Link" }]);
  });

  it("without link flows behaves as before", () => {
    const p = planFollowupDelivery({ text: "hey there", hasAssets: false, linkFlow: null, platform: "instagram" });
    expect(p.actions).toEqual([{ kind: "text", text: "hey there", withAssets: false }]);
    expect(planFollowupDelivery({ text: "", hasAssets: false, platform: "instagram" }).actions).toEqual([]);
  });
});

// A stand-in Supabase client: every query chain resolves, the claim returns one row,
// and inserted message rows are recorded.
function fakeDb() {
  const inserted: Record<string, unknown>[] = [];
  const chain = (result: unknown): unknown =>
    new Proxy(function () {}, {
      get(_t, prop) {
        if (prop === "then") return (res: (v: unknown) => void) => res(result);
        return () => chain(result);
      },
    });
  const db = {
    from: () => ({
      update: () => chain({ data: [{ id: "c1" }], error: null }),
      insert: (row: Record<string, unknown>) => {
        inserted.push(row);
        return chain({ error: null });
      },
    }),
  };
  return { db: db as never, inserted };
}

const conversation = {
  id: "c1",
  manychat_subscriber_id: "sub1",
  contact_name: "Keith",
  followup_count: 0,
  followup_step_index: 0,
  last_followup_at: null,
  platform: "instagram" as const,
};
const step = { delay_hours: 2, text: "", ai_generate: true } as FollowupStep;

describe("sendFollowup with a link token", () => {
  beforeEach(() => {
    calls.length = 0;
    failOn = null;
  });

  it("sends the text, fires the button flow, and records both", async () => {
    const { db, inserted } = fakeDb();
    const content = await sendFollowup(db, conversation, step, [], new Date(), "key", 1, {
      overrideText: "quick check-in Keith, join here\n[[skool_link]]",
      linkFlow,
    });
    expect(calls).toEqual([
      { kind: "text", text: "quick check-in Keith, join here", assets: 0 },
      { kind: "flow", ns: "ns_skool" },
    ]);
    expect(content).toBe("quick check-in Keith, join here");
    expect(inserted.map((r) => r.content)).toEqual(["quick check-in Keith, join here", "(sent link: Send Link)"]);
  });

  it("a failed first send throws so the step retries", async () => {
    const { db } = fakeDb();
    failOn = "text";
    await expect(
      sendFollowup(db, conversation, step, [], new Date(), "key", 1, {
        overrideText: "join here\n[[skool_link]]",
        linkFlow,
      })
    ).rejects.toThrow("send failed");
  });

  it("a failed button after the text went out does not retry the step", async () => {
    const { db } = fakeDb();
    failOn = "flow";
    const content = await sendFollowup(db, conversation, step, [], new Date(), "key", 1, {
      overrideText: "join here\n[[skool_link]]",
      linkFlow,
    });
    expect(content).toBe("join here");
    expect(calls).toEqual([{ kind: "text", text: "join here", assets: 0 }]);
  });

  it("a plain follow-up sends one message, as before", async () => {
    const { db, inserted } = fakeDb();
    await sendFollowup(db, conversation, step, [] as FollowupAsset[], new Date(), "key", 1, {
      overrideText: "hey, did the link open okay?",
      linkFlow,
    });
    expect(calls).toEqual([{ kind: "text", text: "hey, did the link open okay?", assets: 0 }]);
    expect(inserted).toHaveLength(1);
  });
});
