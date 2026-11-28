import { describe, it, expect } from "vitest";
import { firstTagMatchedGroup, firstMatchingGroup } from "@/lib/keyword-triggers";
import { welcomeAction } from "@/lib/welcome";
import { readContactTagNames } from "@/lib/bot-off-tag";
import type { KeywordGroup } from "@/lib/types";

const group = (over: Partial<KeywordGroup>): KeywordGroup => ({
  id: "g",
  keywords: ["funding"],
  exclude: [],
  first_reply_mode: "instruction",
  first_reply_text: "",
  on_repeat: "ai",
  enabled: true,
  ...over,
});

describe("firstTagMatchedGroup", () => {
  const fund = group({ id: "fund", match_tags: ["Commented_Fund"] });
  const other = group({ id: "other", keywords: ["closer"] });

  it("matches a contact carrying the tag, ignoring case and spaces", () => {
    expect(firstTagMatchedGroup([other, fund], [" commented_fund "])?.id).toBe("fund");
  });
  it("no tag, unreadable tags, or a disabled group match nothing", () => {
    expect(firstTagMatchedGroup([fund], ["BOT_OFF"])).toBeNull();
    expect(firstTagMatchedGroup([fund], null)).toBeNull();
    expect(firstTagMatchedGroup([fund], [])).toBeNull();
    expect(firstTagMatchedGroup([{ ...fund, enabled: false }], ["Commented_Fund"])).toBeNull();
  });
  it("a group without match_tags never matches on tags", () => {
    expect(firstTagMatchedGroup([other], ["closer"])).toBeNull();
  });
  it("the text match is separate: a score reply alone matches no keyword", () => {
    expect(firstMatchingGroup("720", [fund], true)).toBeNull();
  });
});

describe("welcomeAction skipWelcome", () => {
  const chatbot = {
    welcome_enabled: true,
    welcome_flow_ns: "flow",
    welcome_keywords: ["47"],
    welcome_use_keyword_triggers: true,
    welcome_always: true,
  };
  const base = { welcomedAt: null, entryPoint: null, hasMedia: false, text: "720", keywordMatched: true, chatbot };

  it("a matched group that skips the welcome sends no VM", () => {
    expect(welcomeAction({ ...base, skipWelcome: true })).toBe("none");
    expect(welcomeAction({ ...base, text: "47", skipWelcome: true })).toBe("none");
    expect(welcomeAction({ ...base, entryPoint: "comment", skipWelcome: true })).toBe("none");
  });
  it("without it the welcome behaves as before", () => {
    expect(welcomeAction({ ...base })).toBe("welcome_only");
    expect(welcomeAction({ ...base, keywordMatched: false })).toBe("welcome_and_answer");
  });
});

describe("readContactTagNames", () => {
  it("reads Full Contact Data tags from the body without calling ManyChat", async () => {
    const fetchImpl = (() => { throw new Error("should not fetch"); }) as unknown as typeof fetch;
    const tags = await readContactTagNames({
      body: { contact: { tags: [{ name: "Commented_Fund" }] } },
      subscriberId: "1",
      apiKey: "k",
      fetchImpl,
    });
    expect(tags).toEqual(["Commented_Fund"]);
  });
  it("is null with no body tags and no key", async () => {
    expect(await readContactTagNames({ body: {}, subscriberId: "1", apiKey: null })).toBeNull();
  });
});

import { firedGroupBlocksFollowups } from "@/lib/keyword-triggers";
describe("firedGroupBlocksFollowups", () => {
  const groups = [group({ id: "fund", no_followups: true }), group({ id: "closer" })];
  it("blocks once the contact fired a no-follow-up group", () => {
    expect(firedGroupBlocksFollowups(groups, ["fund"])).toBe(true);
    expect(firedGroupBlocksFollowups(groups, ["closer", "fund"])).toBe(true);
  });
  it("other groups, nothing fired, or bad input do not block", () => {
    expect(firedGroupBlocksFollowups(groups, ["closer"])).toBe(false);
    expect(firedGroupBlocksFollowups(groups, [])).toBe(false);
    expect(firedGroupBlocksFollowups(groups, null)).toBe(false);
    expect(firedGroupBlocksFollowups(null, ["fund"])).toBe(false);
  });
});
