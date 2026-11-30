import { NextResponse, type NextRequest } from "next/server";
import { firedGroupBlocksFollowups } from "@/lib/keyword-triggers";
import { createServiceClient } from "@/lib/supabase/server";
import {
  evaluateFollowup,
  sendFollowup,
  selectFlow,
  aiStepWroteNothing,
  IG_WINDOW_DAYS,
  FOLLOWUP_ENABLED,
  RN_ENABLED,
} from "@/lib/followup";
import { toPlatform } from "@/lib/platforms";
import { resolveManychatApiKey } from "@/lib/manychat";
import { isTaggedBotOff } from "@/lib/bot-off-tag";
import { fetchFollowupAssets, resolveAssetByKey, stepAssetKeys } from "@/lib/followup-assets";
import { hasActiveAccess } from "@/lib/access";
import { generateFollowupText } from "@/lib/anthropic";
import { insertUsageRow } from "@/lib/usage-log";
import { buildKbBlock } from "@/lib/retrieval";
import { HISTORY_TURNS } from "@/lib/memory";
import type {
  Chatbot,
  Conversation,
  FollowupAsset,
  Message,
  SubscriptionStatus,
} from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const DAY_MS = 24 * 60 * 60 * 1000;

type FollowupChatbotRow = Pick<
  Chatbot,
  | "id"
  | "user_id"
  | "auto_followup_enabled"
  | "auto_followup_days"
  | "auto_followup_template"
  | "auto_followup_steps"
  | "auto_followup_link_steps"
  | "auto_followup_loop_last"
  | "auto_followup_loop_mode"
  | "keyword_gate_enabled"
  | "manychat_api_key_enc"
  | "link_buttons_enabled"
  | "keyword_triggers"
  | "link_flow_enabled"
  | "link_flow_ns"
  | "link_flow_name"
  | "link_flow_ns_fb"
  | "link_flow_name_fb"
  | "link_flow_token"
  | "link_flows"
>;

type CandidateRow = Pick<
  Conversation,
  | "id"
  | "manychat_subscriber_id"
  | "contact_name"
  | "status"
  | "platform"
  | "last_message_at"
  | "last_followup_at"
  | "followup_count"
  | "followup_step_index"
  | "confirmed_at"
  | "bot_off_at"
  | "rn_opt_in_at"
  | "keyword_fired"
  | "tag"
  | "memory_summary"
  | "known_facts"
  | "link_sent_at"
> & { chatbots: FollowupChatbotRow };

function bump(map: Record<string, number>, key: string) {
  map[key] = (map[key] ?? 0) + 1;
}

async function run() {
  const supabase = createServiceClient();
  const now = new Date();
  // Coarse lookback: any active, unconfirmed conversation whose last inbound is
  // within the widest window we might still send in (IG's 7-day cap; Telegram
  // has no window but a 7-day scan is a sane bound). evaluateFollowup() does the
  // exact per-step, per-platform, 24h-standard-window decision.
  const lookbackStart = new Date(now.getTime() - IG_WINDOW_DAYS * DAY_MS).toISOString();

  const { data, error } = await supabase
    .from("conversations")
    .select(
      "id, manychat_subscriber_id, contact_name, status, platform, last_message_at, last_followup_at, followup_count, followup_step_index, confirmed_at, bot_off_at, rn_opt_in_at, keyword_fired, tag, memory_summary, known_facts, link_sent_at, " +
        "chatbots!inner(id, user_id, auto_followup_enabled, auto_followup_days, auto_followup_template, auto_followup_steps, auto_followup_link_steps, auto_followup_loop_last, auto_followup_loop_mode, keyword_gate_enabled, manychat_api_key_enc, link_buttons_enabled, keyword_triggers, link_flow_enabled, link_flow_ns, link_flow_name, link_flow_ns_fb, link_flow_name_fb, link_flow_token, link_flows)"
    )
    .eq("status", "active")
    .is("confirmed_at", null)
    // Never drip to a lead who self-muted the AI ("stopmessage") - proactive
    // follow-ups would contradict the "I'll hold off" confirmation and risk an
    // IG spam report. NOTE: filtering on this column requires the
    // 2026-07-06-user-mute migration applied (an unknown column errors the whole
    // query, unlike the webhook's fail-open reads).
    .is("user_muted_at", null)
    .is("bot_off_at", null)
    .eq("chatbots.auto_followup_enabled", true)
    .gte("last_message_at", lookbackStart)
    .limit(500);

  if (error) {
    console.error("[cron-followups] query failed", error);
    return { ok: false, error: error.message };
  }

  const rows = (data ?? []) as unknown as CandidateRow[];

  // Only send for owners with active access (active/trialing, and - for a comp
  // grant - not past its expiry). Same predicate the DM webhook uses.
  const ownerIds = Array.from(new Set(rows.map((r) => r.chatbots.user_id)));
  const activeOwners = new Set<string>();
  if (ownerIds.length) {
    const { data: subs } = await supabase
      .from("subscriptions")
      .select("user_id, status, comp_expires_at")
      .in("user_id", ownerIds);
    for (const s of subs ?? []) {
      if (hasActiveAccess(s as { status: SubscriptionStatus; comp_expires_at: string | null })) {
        activeOwners.add(s.user_id);
      }
    }
  }

  // Per-chatbot asset cache: only fetch when a due step actually references one.
  const assetCache = new Map<string, FollowupAsset[]>();
  const assetsFor = async (chatbotId: string): Promise<FollowupAsset[]> => {
    let cached = assetCache.get(chatbotId);
    if (!cached) {
      cached = await fetchFollowupAssets(supabase, chatbotId);
      assetCache.set(chatbotId, cached);
    }
    return cached;
  };

  // Full chatbot rows for AI-generated follow-ups (persona/KB assembly needs the
  // whole row). Fetched lazily + cached; only touched when an AI step is due.
  const fullChatbotCache = new Map<string, Chatbot | null>();
  const fullChatbotFor = async (chatbotId: string): Promise<Chatbot | null> => {
    if (!fullChatbotCache.has(chatbotId)) {
      const { data } = await supabase
        .from("chatbots")
        .select("*")
        .eq("id", chatbotId)
        .maybeSingle();
      fullChatbotCache.set(chatbotId, (data as Chatbot) ?? null);
    }
    return fullChatbotCache.get(chatbotId) ?? null;
  };

  let sent = 0;
  let skipped = 0;
  let errors = 0;
  const reasons: Record<string, number> = {};

  for (const row of rows) {
    const cb = row.chatbots;
    if (!activeOwners.has(cb.user_id)) {
      skipped++;
      bump(reasons, "sub_inactive");
      continue;
    }
    // Keyword-only reply mode: never proactively drip a contact the gate has
    // been ignoring. keyword_fired non-empty = this contact matched a keyword at
    // least once (engaged); empty = a stranger the bot never answered, so a
    // follow-up would contradict the gate. (Requires the 2026-07-06-keyword-gate
    // migration; the select above already depends on it.) Edge (safe direction):
    // a message-mode group's first match that landed mid-burst or was text-less
    // isn't marked in keyword_fired, so that engaged contact simply gets no
    // proactive drip - never the reverse (a stranger is never dripped).
    if (cb.keyword_gate_enabled && !(Array.isArray(row.keyword_fired) && row.keyword_fired.length)) {
      skipped++;
      bump(reasons, "keyword_gated");
      continue;
    }
    // A keyword group set to "No automatic follow-ups" (e.g. a funding lane the drip's
    // copy doesn't fit): once a contact matched it, the drip never chases them.
    if (firedGroupBlocksFollowups(cb.keyword_triggers, row.keyword_fired)) {
      skipped++;
      bump(reasons, "keyword_no_followups");
      continue;
    }
    const decision = evaluateFollowup(cb, row, now, { rnEnabled: RN_ENABLED });
    if (!decision.due || !decision.step) {
      skipped++;
      bump(reasons, decision.reason);
      continue;
    }
    let apiKey: string;
    try {
      apiKey = resolveManychatApiKey(cb);
    } catch {
      errors++;
      bump(reasons, "manychat_key_unavailable");
      continue;
    }
    // A contact tagged BOT_OFF in ManyChat whose tag never synced to bot_off_at: record
    // it and send nothing (lib/bot-off-tag.ts; fail-open, a ManyChat blip sends as usual).
    if (await isTaggedBotOff({ subscriberId: row.manychat_subscriber_id, apiKey })) {
      await supabase
        .from("conversations")
        .update({ bot_off_at: now.toISOString() })
        .eq("id", row.id)
        .is("bot_off_at", null)
        .then(() => {}, () => {});
      skipped++;
      bump(reasons, "bot_off_tag_live");
      continue;
    }
    // Resolve the step's asset(s) from the chatbot's library. A step can attach
    // several (sent as one message). A stale key (asset deleted after the step was
    // saved) is skipped and logged so owner-facing diagnostics surface the broken
    // reference; if every key is stale the step degrades to text-only.
    const assets: FollowupAsset[] = [];
    const stepKeys = stepAssetKeys(decision.step);
    if (stepKeys.length) {
      const lib = await assetsFor(cb.id);
      for (const key of stepKeys) {
        const asset = resolveAssetByKey(lib, key);
        if (asset) {
          assets.push(asset);
        } else {
          bump(reasons, "asset_missing");
          await supabase
            .from("usage_log")
            .insert({
              user_id: cb.user_id,
              chatbot_id: cb.id,
              event_type: "followup_asset_missing",
              tokens_used: 0,
            })
            .then(
              () => {},
              () => {}
            );
        }
      }
    }
    // AI Follow up: when this step is AI-driven, write the message from the
    // conversation. Best-effort - on empty/failure overrideText stays undefined and
    // the aiStepWroteNothing guard below skips the step (its text is an instruction
    // for the AI, never a message).
    // Only generate when the step is AI-driven AND no flow will fire for this
    // subscriber's platform - a flow trigger ignores the caption, so generating
    // would waste an LLM call and mislabel the recorded message.
    let overrideText: string | null | undefined;
    if (decision.step.ai_generate && !selectFlow(decision.step, toPlatform(row.platform))) {
      const full = await fullChatbotFor(cb.id);
      if (full) {
        const { data: msgs } = await supabase
          .from("messages")
          .select("role, content")
          .eq("conversation_id", row.id)
          .order("created_at", { ascending: false })
          .limit(HISTORY_TURNS)
          .returns<Pick<Message, "role" | "content">[]>();
        const history = (msgs ?? []).reverse();
        const lastUser = [...history].reverse().find((m) => m.role === "user")?.content ?? "";
        const kb = await buildKbBlock({ supabase, chatbot: full, history, userMessage: lastUser });
        const gen = await generateFollowupText({
          chatbot: full,
          kbBlock: kb.block,
          history,
          memorySummary: row.memory_summary ?? null,
          knownFacts: row.known_facts ?? null,
          instruction: decision.step.text ?? null,
          hoursSilent: decision.step.delay_hours,
          platform: toPlatform(row.platform),
        });
        if (gen?.text) {
          overrideText = gen.text;
          bump(reasons, "ai_generated");
          await insertUsageRow(
            supabase,
            { user_id: cb.user_id, chatbot_id: cb.id, event_type: "followup_ai", tokens_used: gen.tokensUsed },
            gen.detail
          );
        } else {
          bump(reasons, "ai_generate_failed");
        }
      }
    }

    // AI step the AI wrote no words for (generation failed or came back empty) and no
    // flow fires: skip WITHOUT claiming, whatever the step's text says. That text is
    // the owner's instruction to the AI, never a message: live 2026-10-26, with every
    // AI call failing, the old fallback sent it raw to leads ("Bring up the current
    // offer: ..."). Pictures alone don't go out either. Skipping here leaves the row
    // due, so the NEXT cron run re-attempts generation, and the reason is logged as
    // "ai_no_content" rather than "claim_lost". (A permanently-broken
    // all-assets-deleted static step still advance-skips inside sendFollowup - that
    // path is intentional; this guard only covers AI steps.)
    if (aiStepWroteNothing(decision.step, overrideText, toPlatform(row.platform))) {
      skipped++;
      bump(reasons, "ai_no_content");
      continue;
    }

    try {
      const content = await sendFollowup(
        supabase,
        row,
        decision.step,
        assets,
        now,
        apiKey,
        decision.nextStepIndex ?? (row.followup_step_index ?? 0) + 1,
        {
          // Past the standard 24h window (RN path only): IG accepts HUMAN_AGENT;
          // other channels take no tag (Telegram has no window, Messenger RN
          // delivery runs through the RN topic flow).
          messageTag:
            decision.outOfWindow && row.platform === "instagram"
              ? "HUMAN_AGENT"
              : undefined,
          overrideText,
          // Per-chatbot: render Messenger links (e.g. a sign-up link) as URL buttons.
          linkButtons: cb.link_buttons_enabled === true,
          // A link token the follow-up carries ([[skool_link]] etc.) fires the bot's
          // ManyChat link flow, so the button reaches Instagram too.
          linkFlow: cb,
        }
      );
      if (content === null) {
        // Another concurrent run claimed this conversation first - not an error.
        skipped++;
        bump(reasons, "claim_lost");
      } else {
        sent++;
      }
    } catch (err) {
      errors++;
      console.error("[cron-followups] send failed for conversation", row.id, err);
    }
  }

  return { ok: true, checked: rows.length, sent, skipped, errors, reasons };
}

function authorized(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false; // fail closed if not configured
  return request.headers.get("authorization") === `Bearer ${secret}`;
}

// Vercel Cron triggers a GET and (when CRON_SECRET is set in env) attaches
// `Authorization: Bearer <CRON_SECRET>`. We require that header.
export async function GET(request: NextRequest) {
  if (!authorized(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  if (!FOLLOWUP_ENABLED) {
    return NextResponse.json({ ok: true, disabled: "followup_feature_disabled" });
  }
  const result = await run();
  return NextResponse.json(result, { status: result.ok ? 200 : 500 });
}
