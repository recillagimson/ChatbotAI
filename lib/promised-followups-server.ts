import type { SupabaseClient } from "@supabase/supabase-js";
import { contactDisplayName, contactHandle } from "@/lib/contact";
import { manychatConversationUrl } from "@/lib/manual-followups";
import { botNameOf } from "@/lib/utils";
import { isOpenPromisedFollowup } from "@/lib/promised-followups";

/** One promised follow-up, ready to render. */
export interface PromisedFollowupItem {
  id: string;
  name: string;
  handle: string | null;
  platform: string;
  botId: string;
  botName: string | null;
  on: string;
  note: string | null;
  manychatUrl: string;
}

export type PromisedFollowupsResult =
  | { ok: true; items: PromisedFollowupItem[] }
  /** The 2026-10-20 migration hasn't been applied yet. */
  | { ok: false; reason: "setup" | "error" };

/** Postgres "undefined column" - the follow_up_* columns don't exist yet. */
const UNDEFINED_COLUMN = "42703";

/**
 * Every open promised follow-up the caller can see, earliest date first.
 *
 * Scoping is the caller's: pass `userId` for a client's own list. The admin list
 * passes none and relies on the superadmin RLS overlay to see every tenant. The
 * same open rule as `isOpenPromisedFollowup` is applied in the query and again on
 * the rows, so the two can't drift.
 */
export async function loadPromisedFollowups(
  supabase: SupabaseClient,
  scope: { userId?: string; botId?: string | null } = {}
): Promise<PromisedFollowupsResult> {
  let q = supabase
    .from("conversations")
    .select(
      "id, contact_name, contact_username, platform, tag, confirmed_at, follow_up_on, follow_up_note, follow_up_done_at, manychat_live_chat_url, manychat_page_id, manychat_subscriber_id, chatbot_id, chatbots(name)"
    )
    .not("follow_up_on", "is", null)
    .is("follow_up_done_at", null)
    .is("confirmed_at", null)
    .not("tag", "in", "(subscribed,disqualified,bot)")
    .order("follow_up_on", { ascending: true })
    .limit(500);
  if (scope.userId) q = q.eq("user_id", scope.userId);
  if (scope.botId) q = q.eq("chatbot_id", scope.botId);

  const { data, error } = await q;
  if (error) {
    if (error.code === UNDEFINED_COLUMN) return { ok: false, reason: "setup" };
    console.error("[promised-followups] load failed", error);
    return { ok: false, reason: "error" };
  }

  const items = (data ?? []).filter(isOpenPromisedFollowup).map((c) => ({
    id: c.id as string,
    name: contactDisplayName(c.contact_name, c.contact_username),
    handle: contactHandle(c.contact_username),
    platform: (c.platform as string) ?? "instagram",
    botId: c.chatbot_id as string,
    botName: botNameOf(c.chatbots),
    on: c.follow_up_on as string,
    note: (c.follow_up_note as string | null) ?? null,
    manychatUrl: manychatConversationUrl({
      liveChatUrl: c.manychat_live_chat_url,
      pageId: c.manychat_page_id,
      subscriberId: c.manychat_subscriber_id,
      platform: c.platform,
    }),
  }));
  return { ok: true, items };
}

/** Head-only count of promises due today or earlier, for a nav badge. Null on failure. */
export async function countDuePromisedFollowups(
  supabase: SupabaseClient,
  today: string,
  scope: { userId?: string } = {}
): Promise<number | null> {
  let q = supabase
    .from("conversations")
    .select("id", { count: "exact", head: true })
    .lte("follow_up_on", today)
    .is("follow_up_done_at", null)
    .is("confirmed_at", null)
    .not("tag", "in", "(subscribed,disqualified,bot)");
  if (scope.userId) q = q.eq("user_id", scope.userId);
  const { count, error } = await q;
  return error ? null : count ?? 0;
}
