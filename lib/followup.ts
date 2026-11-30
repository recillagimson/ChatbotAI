/**
 * Auto follow-up engine - step-based, hour-scale, media-rich.
 *
 * When a contact goes silent, we proactively re-engage them with an ordered
 * sequence of steps. Each step waits `delay_hours` (from the contact's last
 * message for step 1, or from the previous send afterwards), then delivers an
 * optional media/link asset + an optional text caption. The final step can loop
 * until the lead is confirmed or the messaging window closes.
 *
 * Deliverability: sends carry NO message tag, so they must land inside the
 * channel's STANDARD 24h window (PLATFORM_META.standardWindowHours). That's why
 * the drip is hour-scale (3–22h) - it fits one window. Multi-day reach past 24h
 * needs the Recurring Notifications opt-in (Phase 6). Confirmed leads and closed
 * windows stop the drip.
 *
 * The pure decision (evaluateFollowup) is unit-tested directly; sendFollowup does
 * the I/O.
 */
import type { Chatbot, Conversation, FollowupStep, FollowupAsset } from "@/lib/types";
import { sendManychatMedia, sendManychatFlow, type OutboundAsset } from "@/lib/manychat";
import { assetToOutbound, stepAssetKeys } from "@/lib/followup-assets";
import { cleanContactField } from "@/lib/contact";
import { type Platform, PLATFORM_META, toPlatform, canPushPlatform } from "@/lib/platforms";
import type { createServiceClient } from "@/lib/supabase/server";
import { planLinkFlow, linkSentMarker, type LinkFlowConfig } from "@/lib/link-flow";

const HOUR_MS = 60 * 60 * 1000;

/** Instagram's out-of-window cap (days) - kept for callers/telemetry. */
export const IG_WINDOW_DAYS = PLATFORM_META.instagram.followupWindowDays ?? 7;

/** Guardrail bounds on a step delay (hours). Kept inside one 24h window. */
export const FOLLOWUP_MIN_HOURS = 1;
export const FOLLOWUP_MAX_HOURS = 22;

/**
 * Feature flag. The step engine sends inside the standard 24h window (no tag),
 * which IS deliverable - so this defaults ON. Nothing sends until a chatbot has
 * `auto_followup_enabled` + steps configured, so enabling the machinery is safe.
 * Set FOLLOWUP_ENABLED=false to hard-disable the cron.
 */
export const FOLLOWUP_ENABLED: boolean = process.env.FOLLOWUP_ENABLED !== "false";

/**
 * Phase 6 - Recurring Notifications multi-day reach. OFF by default; enable once
 * the ManyChat RN topic + opt-in are configured (see
 * docs/followup-recurring-notifications.md). When on, a contact who opted in
 * (conversations.rn_opt_in_at) can be followed up past the 24h standard window,
 * up to the channel's extended window.
 */
export const RN_ENABLED: boolean = process.env.RN_ENABLED === "true";

/** Clamp a per-step delay into the deliverable in-window range (hours). */
export function clampDelayHours(hours: number): number {
  if (!Number.isFinite(hours)) return 3;
  return Math.min(FOLLOWUP_MAX_HOURS, Math.max(FOLLOWUP_MIN_HOURS, Math.round(hours)));
}

/** Legacy: clamp the old per-chatbot day setting into 1..6 (still used by the UI). */
export function clampFollowupDays(days: number): number {
  if (!Number.isFinite(days)) return 3;
  return Math.min(6, Math.max(1, Math.round(days)));
}

/** Replace {{name}} (any casing/spacing) with the contact's name, or "there". */
export function renderTemplate(
  template: string,
  vars: { name?: string | null }
): string {
  const name = (vars.name ?? "").trim() || "there";
  return template.replace(/\{\{\s*name\s*\}\}/gi, name);
}

/**
 * True when SpeedSettr has stopped following up this lead - the same lead-states
 * that pause the drip (evaluateFollowup's status/confirmed/bot_off/starting_later/
 * disqualified gates + the cron's user_muted_at/bot_off_at filters), collapsed to one boolean.
 * Used to mirror the "stop chasing" verdict to ManyChat as a subscriber tag
 * (lib/followup-flag.ts) so a native voice-note drip can Condition-exit on it.
 *
 * Loose input type so it accepts a raw Supabase row. `needs_human` is intentionally
 * NOT blocked (it doesn't pause the native drip either). Missing/unknown status
 * reads as blocked (safe-direction: never over-message).
 */
export function followupBlocked(c: {
  status?: string | null;
  confirmed_at?: string | null;
  user_muted_at?: string | null;
  bot_off_at?: string | null;
  tag?: string | null;
}): boolean {
  return (
    c.status !== "active" ||
    !!c.confirmed_at ||
    !!c.user_muted_at ||
    !!c.bot_off_at ||
    c.tag === "disqualified" ||
    c.tag === "bot" ||
    c.tag === "starting_later"
  );
}

export type FollowupChatbot = Pick<
  Chatbot,
  | "auto_followup_enabled"
  | "auto_followup_days"
  | "auto_followup_template"
  | "auto_followup_steps"
  | "auto_followup_link_steps"
  | "auto_followup_loop_last"
  | "auto_followup_loop_mode"
>;

export type FollowupConversation = Pick<
  Conversation,
  "status" | "last_message_at" | "last_followup_at" | "followup_count" | "followup_step_index" | "confirmed_at"
> & {
  platform?: Platform;
  rn_opt_in_at?: string | null;
  tag?: Conversation["tag"] | null;
  bot_off_at?: string | null;
  link_sent_at?: string | null;
};

/**
 * Normalize a raw JSONB steps array into valid, clamped FollowupSteps. Drops
 * null/empty steps (no text, no asset, no flow, not AI). Shared by resolveSteps
 * (main sequence) and resolveLinkSteps (link sequence).
 */
function normalizeSteps(raw: unknown): FollowupStep[] {
  const arr = Array.isArray(raw) ? (raw as FollowupStep[]) : [];
  return arr
    .map((s) => ({ step: s, keys: s ? stepAssetKeys(s) : [] }))
    .filter(({ step, keys }) => step && ((step.text ?? "").trim() || keys.length || step.flow_ns || step.flow_ns_fb || step.ai_generate))
    .map(({ step, keys }) => ({
      delay_hours: clampDelayHours(step.delay_hours),
      asset_keys: keys,             // canonical, normalized (back-compat: reads old asset_key)
      asset_key: keys[0] ?? null,   // keep the singular in sync for any legacy consumer
      text: step.text ?? null,
      flow_ns: step.flow_ns ?? null,
      flow_name: step.flow_name ?? null,
      flow_ns_fb: step.flow_ns_fb ?? null,
      flow_name_fb: step.flow_name_fb ?? null,
      ai_generate: !!step.ai_generate,
    }));
}

/**
 * Resolve a chatbot's MAIN drip steps. Uses `auto_followup_steps` when present;
 * else falls back to a single legacy step synthesized from `auto_followup_template`
 * (so un-migrated bots keep a single follow-up). Empty → no follow-up.
 */
export function resolveSteps(chatbot: FollowupChatbot): FollowupStep[] {
  const valid = normalizeSteps(chatbot.auto_followup_steps);
  if (valid.length) return valid;

  const tmpl = chatbot.auto_followup_template?.trim();
  if (tmpl) {
    return [
      {
        delay_hours: clampDelayHours((chatbot.auto_followup_days ?? 1) * 24),
        asset_keys: [],
        asset_key: null,
        text: tmpl,
      },
    ];
  }
  return [];
}

/**
 * Resolve a chatbot's LINK drip steps (`auto_followup_link_steps`) - the sequence
 * used once the bot has sent the lead a link. No legacy-template fallback: an
 * empty result means "no link sequence configured", so the engine falls back to
 * the usual steps. Empty when the field is missing (pre-migration) or has no
 * valid steps.
 */
export function resolveLinkSteps(chatbot: FollowupChatbot): FollowupStep[] {
  return normalizeSteps(chatbot.auto_followup_link_steps);
}

export interface FollowupDecision {
  due: boolean;
  reason:
    | "due"
    | "disabled"
    | "no_steps"
    | "not_active"
    | "confirmed"
    | "bot_off"
    | "starting_later"
    | "disqualified"
    | "channel_unsupported"
    | "window_closed"
    | "sequence_done"
    | "not_due_yet";
  /** The step to send (present when due). */
  step?: FollowupStep;
  /** Value to write to conversations.followup_step_index after a successful send. */
  nextStepIndex?: number;
  /**
   * True when the send falls PAST the channel's standard (24h, no-tag) window -
   * only possible on the RN path. Such sends need a message tag / RN delivery.
   */
  outOfWindow?: boolean;
}

/**
 * Decide whether a single conversation is due for a follow-up right now, and if
 * so, which step to send. Pure (no I/O) so it can be unit-tested directly.
 */
export function evaluateFollowup(
  chatbot: FollowupChatbot,
  conversation: FollowupConversation,
  now: Date,
  opts?: { rnEnabled?: boolean }
): FollowupDecision {
  if (!chatbot.auto_followup_enabled) return { due: false, reason: "disabled" };

  // Sequence selection: once the bot has sent this lead a link (link_sent_at), use
  // the LINK sequence - but only if one is actually configured. Otherwise (no link
  // sent, or no link steps set) run the usual sequence. So "if none is set, proceed
  // with the usual follow-up" falls out naturally.
  const linkSteps = conversation.link_sent_at ? resolveLinkSteps(chatbot) : [];
  const steps = linkSteps.length ? linkSteps : resolveSteps(chatbot);
  if (steps.length === 0) return { due: false, reason: "no_steps" };

  if (conversation.status !== "active") return { due: false, reason: "not_active" };
  if (conversation.confirmed_at) return { due: false, reason: "confirmed" };
  // Silenced by a ManyChat BOT_OFF tag sync - no drip while bot_off_at is set.
  if (conversation.bot_off_at) return { due: false, reason: "bot_off" };
  // A lead who asked to start on a future date is paused (AI replies stay on, this
  // only gates the proactive drip). Stays paused until the owner changes the tag.
  if (conversation.tag === "starting_later") return { due: false, reason: "starting_later" };

  // Disqualified / detected-bot threads are dead - no drip, ever (owner-only
  // reopen). The bot is also fully silent on the reactive path via the webhook.
  if (conversation.tag === "disqualified" || conversation.tag === "bot") {
    return { due: false, reason: "disqualified" };
  }

  // Channels with no ManyChat send API (TikTok) can't receive follow-ups.
  const platform = toPlatform(conversation.platform);
  if (!canPushPlatform(platform)) return { due: false, reason: "channel_unsupported" };

  const nowMs = now.getTime();
  const lastMsgMs = new Date(conversation.last_message_at).getTime();

  // Standard 24h in-window cap (no-tag sends). null = no window (Telegram).
  // With Recurring Notifications enabled AND the contact opted in, extend to the
  // channel's longer window (Phase 6) so we can keep chasing past 24h.
  const meta = PLATFORM_META[platform];
  const rnActive = !!(opts?.rnEnabled && conversation.rn_opt_in_at);
  const winHours = rnActive
    ? meta.followupWindowDays != null
      ? meta.followupWindowDays * 24
      : null
    : meta.standardWindowHours;
  if (winHours != null && nowMs - lastMsgMs >= winHours * HOUR_MS)
    return { due: false, reason: "window_closed" };

  // Past the standard no-tag window (only reachable on the RN path)? Such a send
  // must carry a message tag / RN delivery, flagged to the caller below.
  const outOfWindow =
    meta.standardWindowHours != null &&
    nowMs - lastMsgMs >= meta.standardWindowHours * HOUR_MS;

  // Which step are we on? Past the end, behavior depends on the loop mode:
  //   stop        -> no more follow-ups (until the lead replies/re-arms)
  //   repeat_last -> hand the tail to the AI: it composes a fresh, context-aware
  //                  nudge from the conversation each time (on the last step's
  //                  cadence), instead of re-sending the same final step forever
  //   cycle       -> wrap around and rotate through all steps in order, forever
  // followup_step_index increments unbounded, so idx % steps.length walks
  // 0,1,2,0,1,2… The legacy boolean is the fallback when the column is absent
  // (pre-migration reads).
  const idx = conversation.followup_step_index ?? 0;
  let step: FollowupStep;
  if (idx >= steps.length) {
    const mode =
      chatbot.auto_followup_loop_mode ??
      (chatbot.auto_followup_loop_last ? "repeat_last" : "stop");
    if (mode === "stop") return { due: false, reason: "sequence_done" };
    step =
      mode === "cycle"
        ? steps[idx % steps.length]
        : aiTailStep(steps[steps.length - 1]); // repeat_last → AI keeps following up
  } else {
    step = steps[idx];
  }

  // A step that fires a flow (Instagram or Facebook slot) carries no message tag,
  // so it can only deliver inside the standard 24h window. `outOfWindow` is only
  // ever true on the RN path (past 24h); never select a flow step there - it
  // would fire tag-less and fail/retry-loop.
  if (selectFlow(step, platform) && outOfWindow) return { due: false, reason: "window_closed" };

  // Delay is measured from the previous send, or the contact's last message for
  // the very first step.
  const refMs = conversation.last_followup_at
    ? new Date(conversation.last_followup_at).getTime()
    : lastMsgMs;
  if (nowMs - refMs < step.delay_hours * HOUR_MS) return { due: false, reason: "not_due_yet" };

  return { due: true, reason: "due", step, nextStepIndex: idx + 1, outOfWindow };
}

/**
 * The "let the AI keep following up" tail step used by repeat_last mode once the
 * drip passes the last configured step: keep that last step's delay cadence, drop
 * all static content (text / assets / flows), and force AI generation so the cron's
 * generateFollowupText composes a fresh nudge from the conversation each time -
 * rather than re-sending the same final message on a loop. Pure text: on the rare
 * AI-generation failure the step has no static fallback, so the cron skips the send
 * WITHOUT advancing state (its ai_no_content guard) and the next cron run retries
 * generation at the normal cadence - never a stuck loop.
 */
function aiTailStep(last: FollowupStep): FollowupStep {
  return {
    delay_hours: last.delay_hours,
    asset_keys: [],
    asset_key: null,
    text: null,
    flow_ns: null,
    flow_name: null,
    flow_ns_fb: null,
    flow_name_fb: null,
    ai_generate: true,
  };
}

/**
 * Choose which ManyChat flow a step fires for this subscriber's platform.
 * `flow_ns` is the default / Instagram slot; `flow_ns_fb` is the Facebook
 * (Messenger) override. Set one → it fires for every platform (won't miss);
 * set both → each platform gets its own. Returns null when no flow is set
 * (the step then sends its media/caption instead).
 */
export function selectFlow(
  step: FollowupStep,
  platform: Platform
): { ns: string; name: string | null } | null {
  const def = step.flow_ns ?? null;
  const fb = step.flow_ns_fb ?? null;
  if (platform === "messenger") {
    if (fb) return { ns: fb, name: step.flow_name_fb ?? null };
    return def ? { ns: def, name: step.flow_name ?? null } : null;
  }
  if (def) return { ns: def, name: step.flow_name ?? null };
  return fb ? { ns: fb, name: step.flow_name_fb ?? null } : null;
}

/**
 * The words a drip step may send. On an AI step (`ai_generate`) the step's `text` is
 * guidance for the model, never a message, so only the AI's own words go out. Live
 * 2026-10-26: every AI call failed, and Alex Bot's drip sent its raw instructions
 * ("Bring up the current offer: ...") to 8 leads. A plain step sends its own text.
 */
export function followupMessageText(step: FollowupStep, overrideText?: string | null): string {
  if (step.ai_generate) return overrideText ?? "";
  return overrideText ?? step.text ?? "";
}

/**
 * True when an AI step has nothing of its own to send: the AI wrote no words and no
 * flow fires on this platform. The step then sends nothing and keeps its turn, so the
 * next cron run asks the AI again. Pictures alone don't count: a proof picture with
 * no message is not a follow-up.
 */
export function aiStepWroteNothing(
  step: FollowupStep,
  overrideText: string | null | undefined,
  platform: Platform
): boolean {
  return !!step.ai_generate && !(overrideText ?? "").trim() && !selectFlow(step, platform);
}

/** One send in a follow-up, in order: a text bubble (the step's pictures ride with the
 *  first one), the pictures alone, or a link flow (the owner's ManyChat button flow). */
export type FollowupAction =
  | { kind: "text"; text: string; withAssets: boolean }
  | { kind: "assets" }
  | { kind: "flow"; ns: string; name: string | null };

/**
 * Plan a text follow-up's sends. A link token the text carries (`[[skool_link]]` and the
 * like, from the bot's link flows) becomes its ManyChat flow at the spot it was written,
 * exactly like a live reply (lib/link-flow.ts planLinkFlow), so a follow-up can send the
 * link button on Instagram. Every token is stripped, so none can reach the lead as text,
 * including one whose flow isn't set for this channel. With no flow firing the result is
 * one action: the token-free text with the step's pictures, as before. Pure.
 */
export function planFollowupDelivery(input: {
  text: string;
  hasAssets: boolean;
  linkFlow?: LinkFlowConfig | null;
  platform: Platform;
}): { cleanText: string; actions: FollowupAction[]; fired: { ns: string; name: string | null }[] } {
  const plan = input.linkFlow
    ? planLinkFlow({ replyText: input.text, chatbot: input.linkFlow, platform: input.platform })
    : null;
  const cleanText = plan ? plan.cleanText : input.text;
  if (!plan || !plan.fired.length) {
    const actions: FollowupAction[] =
      cleanText.trim() || input.hasAssets
        ? [{ kind: "text", text: cleanText, withAssets: input.hasAssets }]
        : [];
    return { cleanText, actions, fired: [] };
  }
  const actions: FollowupAction[] = [];
  let assetsPlaced = !input.hasAssets;
  for (const step of plan.deliver) {
    if (step.kind === "flow") actions.push({ kind: "flow", ns: step.ns, name: step.name });
    else if (step.kind === "text") {
      actions.push({ kind: "text", text: step.text, withAssets: !assetsPlaced });
      assetsPlaced = true;
    }
  }
  if (!assetsPlaced) actions.unshift({ kind: "assets" });
  return { cleanText, actions, fired: plan.fired };
}

/**
 * Send one drip step (media asset + text caption) and advance state.
 *
 * Concurrency-safe via CLAIM-BEFORE-SEND: the follow-up state is advanced with a
 * conditional UPDATE guarded on the exact state this run evaluated
 * (followup_step_index + last_followup_at). If another concurrent run already
 * claimed the row (overlapping cron, manual trigger), the guard matches 0 rows
 * and we return null WITHOUT sending - no double-send. If the send then fails,
 * the claim is best-effort reverted so the next run retries while still
 * in-window (preserving the original retry-on-failure property).
 *
 * Channel-aware: an asset the channel can't push (e.g. a voice note on
 * Instagram) is dropped by sendManychatMedia; the text caption still delivers.
 * Multiple assets are sent as one message (caption bubble + one bubble per asset)
 * in a single ManyChat call. Does NOT touch `last_message_at` (that tracks the
 * contact's real last inbound and gates the window).
 *
 * Returns the recorded message content, or null when nothing was sent: the claim was
 * lost, the step had nothing deliverable, or it is an AI step the AI wrote no words
 * for (that last case claims nothing, so the step stays due and is retried).
 */
export async function sendFollowup(
  supabase: ReturnType<typeof createServiceClient>,
  conversation: Pick<
    Conversation,
    | "id"
    | "manychat_subscriber_id"
    | "contact_name"
    | "followup_count"
    | "followup_step_index"
    | "last_followup_at"
  > & { platform?: Platform },
  step: FollowupStep,
  assets: FollowupAsset[],
  now: Date,
  apiKey: string,
  nextStepIndex: number,
  opts?: {
    messageTag?: string;
    overrideText?: string | null;
    linkButtons?: boolean;
    /** The bot's link-flow config: a link token in the text fires its ManyChat flow. */
    linkFlow?: LinkFlowConfig | null;
  }
): Promise<string | null> {
  const prevIndex = conversation.followup_step_index ?? 0;
  const prevFollowupAt = conversation.last_followup_at ?? null;
  const claimedAt = now.toISOString();
  const platform = toPlatform(conversation.platform);

  // 0. An AI step the AI wrote nothing for has nothing of its own to send (its `text`
  // is an instruction, never a message). Send nothing and claim nothing, so the step
  // stays due and the next run asks the AI again.
  if (aiStepWroteNothing(step, opts?.overrideText, platform)) return null;

  // 1. Claim: advance state only if it still matches what we evaluated.
  let claimQuery = supabase
    .from("conversations")
    .update({
      last_followup_at: claimedAt,
      followup_count: (conversation.followup_count ?? 0) + 1,
      followup_step_index: nextStepIndex,
    })
    .eq("id", conversation.id)
    .eq("followup_step_index", prevIndex)
    // A self-mute ("stopmessage") or owner takeover that landed AFTER the cron's
    // candidate SELECT but before this claim must cancel the in-flight step (the
    // cron's row snapshot is stale). Guarding the atomic claim → 0 rows → no send.
    .is("user_muted_at", null)
    .eq("status", "active");
  claimQuery =
    prevFollowupAt === null
      ? claimQuery.is("last_followup_at", null)
      : claimQuery.eq("last_followup_at", prevFollowupAt);
  const { data: claimed, error: claimError } = await claimQuery.select("id");
  if (claimError) throw new Error(`followup claim failed: ${claimError.message}`);
  if (!claimed?.length) return null; // another run claimed this conversation

  // 2. Send. Clean the stored name so a never-resolved "{{first_name}}" doesn't
  // get sent; renderTemplate falls back to "there" when name is null.
  const text = renderTemplate(followupMessageText(step, opts?.overrideText), {
    name: cleanContactField(conversation.contact_name),
  });
  const flow = selectFlow(step, platform);
  const outbound = assets
    .map(assetToOutbound)
    .filter((a): a is OutboundAsset => a !== null);
  // Link tokens in the text become the bot's ManyChat link flows (a step flow ignores the
  // text, so there is nothing to plan then).
  const delivery = flow
    ? null
    : planFollowupDelivery({
        text,
        hasAssets: outbound.length > 0,
        linkFlow: opts?.linkFlow ?? null,
        platform,
      });
  const sendText = delivery ? delivery.cleanText : text;

  // Nothing deliverable: a caption-less step whose asset(s) were ALL deleted from
  // the library (outbound empty AND no caption text). The claim above already
  // advanced past this broken step so the drip doesn't get stuck - but don't send
  // (ManyChat would no-op anyway), don't log a phantom "delivered" message, and
  // don't count it as a send. Returning null makes the cron record a skip; the
  // per-key followup_asset_missing diagnostics already fired upstream.
  if (!flow && !delivery?.actions.length) {
    return null;
  }

  const runAction = async (a: FollowupAction) => {
    if (a.kind === "flow") {
      await sendManychatFlow({ subscriberId: conversation.manychat_subscriber_id, flowNs: a.ns, apiKey });
      return;
    }
    await sendManychatMedia({
      subscriberId: conversation.manychat_subscriber_id,
      assets: a.kind === "assets" || a.withAssets ? outbound : [],
      text: a.kind === "text" ? a.text : "",
      apiKey,
      platform,
      messageTag: opts?.messageTag,
      linkButtons: opts?.linkButtons,
    });
  };
  const actions = delivery?.actions ?? [];

  try {
    if (flow) {
      // Option B: this step delivers a native ManyChat flow (voice) rather than
      // media. SpeedSettr owns the timing (this drip step's delay); ManyChat sends
      // the flow's content. Ignore the step's media/caption. sendManychatFlow throws
      // on hard failure -> the catch below reverts the claim and re-throws (retry).
      await sendManychatFlow({
        subscriberId: conversation.manychat_subscriber_id,
        flowNs: flow.ns,
        apiKey,
      });
    } else {
      // Only the FIRST send can fail the step (revert + retry). Once something reached
      // the lead, a retry would send it twice, so later sends are best-effort.
      await runAction(actions[0]);
    }
  } catch (err) {
    // 2a. Send failed: best-effort revert of OUR claim (guarded on the values we
    // wrote) so the next cron run retries this step. If the revert itself fails,
    // the step is skipped rather than double-sent - the safer failure mode.
    await supabase
      .from("conversations")
      .update({
        last_followup_at: prevFollowupAt,
        followup_count: conversation.followup_count ?? 0,
        followup_step_index: prevIndex,
      })
      .eq("id", conversation.id)
      .eq("followup_step_index", nextStepIndex)
      .eq("last_followup_at", claimedAt)
      .then(
        () => {},
        () => {}
      );
    throw err;
  }
  for (const a of actions.slice(1)) {
    try {
      await runAction(a);
    } catch (err) {
      console.error("[followup] later send failed (not retried)", { conversation: conversation.id, kind: a.kind }, err);
    }
  }

  // 3. Record the outbound message. One row per step (matches the atomic-claim
  // model); the first asset is the representative media. content is NOT NULL -
  // use the caption, or a note for media-only steps. media_type stays a real MIME
  // (or null): the inbox renderer matches on startsWith("image/"|"audio/"|"video/").
  const first = flow ? null : (assets[0] ?? null);
  const mediaNote = flow
    ? flow.name
      ? `(sent flow: ${flow.name})`
      : "(sent voice follow-up)"
    : assets.length === 0
      ? "(follow-up)"
      : assets.length === 1
        ? `(sent ${assets[0].kind})`
        : `(sent ${assets.length} assets)`;
  const content = flow ? mediaNote : (sendText || mediaNote);
  await supabase.from("messages").insert({
    conversation_id: conversation.id,
    role: "assistant",
    content,
    // AI-composed follow-up (overrideText from generateFollowupText) is genuinely
    // model-authored - tag it like the reactive AI path does; static/flow steps stay false.
    ai_generated: !!opts?.overrideText,
    tokens_used: 0,
    media_url: first?.url ?? null,
    media_type: first?.mime ?? null,
  });
  // A fired link leaves the same "(sent link: ...)" row a live reply does, so the bot's
  // history shows the button went out and it doesn't send it again on the next turn.
  for (const f of delivery?.fired ?? []) {
    await supabase
      .from("messages")
      .insert({
        conversation_id: conversation.id,
        role: "assistant",
        content: linkSentMarker(f.name),
        ai_generated: !!opts?.overrideText,
        tokens_used: 0,
      })
      .then(
        () => {},
        () => {}
      );
  }

  return content;
}
