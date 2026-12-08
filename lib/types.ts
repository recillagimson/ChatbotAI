import type { Platform } from "./platforms";
import type { ConversationTag } from "./conversation-tags";
import type { QualityTag } from "./conversation-quality";

export type SubscriptionStatus =
  | "active"
  | "trialing"
  | "past_due"
  | "canceled"
  | "incomplete";

export interface Profile {
  id: string;
  email: string;
  full_name: string | null;
  company_name: string | null;
  avatar_url: string | null;
  onboarding_completed: boolean;
  is_superadmin: boolean;
  created_at: string;
  updated_at: string;
}

export interface Subscription {
  id: string;
  user_id: string;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  stripe_price_id: string | null;
  status: SubscriptionStatus;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  comp_expires_at: string | null;   // admin comp grant end; null on Stripe subs
  comp_granted_at: string | null;
  comp_granted_by: string | null;   // superadmin profile id
  comp_note: string | null;
}

/** One configured link trigger: a keyword the AI emits -> a ManyChat flow that delivers that link. */
export type LinkFlowEntry = {
  token: string; // verbatim trigger; matched case-insensitively, always stripped from the reply
  ns: string; // Instagram/default flow namespace ("" = no IG flow)
  name: string | null; // IG flow display label (from getFlows); UI + prompt hint only
  ns_fb: string | null; // Messenger flow namespace; falls back to `ns`
  name_fb: string | null; // Messenger flow display label; UI only
};

export interface Chatbot {
  id: string;
  user_id: string;
  name: string;
  business_description: string | null;
  tone: "friendly" | "professional" | "casual" | "enthusiastic";
  manychat_page_id: string | null;
  manychat_api_key_enc: string | null;  // AES-256-GCM ciphertext of the ManyChat API key; null = env fallback
  webhook_secret: string;               // per-chatbot inbound webhook secret (plaintext; NOT NULL in DB)
  instagram_username: string | null;
  system_prompt: string | null;        // legacy single prompt; used as fallback when the 3 sections are all empty
  persona_section: string | null;      // 1. personality / tone (leads as identity)
  offers_section: string | null;       // 2. offers & services / inclusions & exclusions / links
  rebuttals_section: string | null;    // 3. rebuttals, FAQs
  is_active: boolean;
  retrieval_active: boolean;
  auto_followup_enabled: boolean;
  auto_followup_days: number;
  auto_followup_repeat: boolean;
  auto_followup_max: number;
  auto_followup_template: string | null;
  auto_followup_steps: FollowupStep[];   // ordered rich-media drip steps (JSONB)
  auto_followup_link_steps: FollowupStep[]; // alternate drip used once the bot has sent a link; empty = fall back to auto_followup_steps
  auto_followup_loop_last: boolean;       // legacy; superseded by auto_followup_loop_mode
  auto_followup_loop_mode: FollowupLoopMode; // after the last step: stop | repeat last | cycle through all
  ai_media_enabled: boolean;              // allow the live AI to emit [[SEND_ASSET]] directives
  link_buttons_enabled: boolean;          // Messenger-only: send links as tappable URL buttons instead of plain text
  keep_replies_when_tagged: boolean;      // disqualified / Bot-Spam tags don't silence the reactive reply
  keep_replies_when_subscribed?: boolean; // subscribed users still get replies (drip stays off); missing before 2026-09-29, then keep_replies_when_tagged decides (lib/conversation-silence.ts)
  reply_model: string | null;             // admin-only per-bot reactive-reply model override; null/invalid = MODELS.reply() default
  slack_alert_url?: string | null;        // this bot's Slack Incoming Webhook for lead-contact alerts (admin-set; lib/lead-contact-server.ts); optional until the 2026-11-03 slack migration
  force_retrieval: boolean;               // admin-only: force KB vector retrieval regardless of size (needs an indexed KB)
  max_bubbles?: number | null;            // separate DMs one AI reply may be split into; null/missing/invalid = MAX_BUBBLES env default (lib/message-split.ts resolveMaxBubbles)
  keyword_triggers: KeywordGroup[];       // per-chatbot keyword auto-reply groups (JSONB)
  training_pairs: TrainingPair[];         // Bot Trainer scenario corrections (JSONB)
  keyword_gate_enabled: boolean;          // ON = reply ONLY to DMs matching a keyword group; else silent
  keyword_gate_answer_questions: boolean; // ON (gate only) = also answer a never-engaged stranger who opens with a genuine business question
  keyword_gate_followers?: boolean;       // ON (default; gate only) = a recorded Instagram follower is answered without a keyword; missing before the 2026-12-04 migration = on
  keyword_strict_enabled: boolean;        // ON = keyword match requires the whole message to equal the keyword (else contains-match)
  followup_flag_enabled: boolean;         // ON = mirror stop-follow-up state to ManyChat tag `ss_no_followup`
  welcome_enabled: boolean;
  welcome_flow_ns: string | null;
  welcome_flow_name: string | null;
  welcome_keywords: string[];
  welcome_use_keyword_triggers: boolean;  // ON = Welcome VM also fires on a keyword_triggers match
  welcome_always?: boolean;               // ON = every first message gets the Welcome VM; a real question also gets an AI answer
  link_flow_enabled: boolean;        // ON = deliver the signup link via a ManyChat flow instead of a raw URL
  link_flow_ns: string | null;       // Instagram/default flow namespace fired when the reply emits link_flow_token
  link_flow_name: string | null;     // display label for the Instagram flow (from ManyChat getFlows); UI-only
  link_flow_ns_fb: string | null;    // Messenger flow; falls back to link_flow_ns when unset
  link_flow_name_fb: string | null;  // display label for the Messenger flow (from ManyChat getFlows); UI-only
  link_flow_token: string | null;    // marker the AI emits to trigger the link flow; null/blank = "[[SEND_LINK]]"
  link_flows: LinkFlowEntry[] | null; // multi-link triggers; when non-empty, overrides the single link_flow_* columns above
  reply_debounce_seconds: number;          // per-bot quiet period (s) before replying; a rapid burst coalesces into ONE reply. Default 60; 0 = instant (still single-flight). App-clamped 0..120.
  created_at: string;
}

/** One Bot Trainer correction: in a scenario, reply THIS instead. */
export interface TrainingPair {
  id: string;                 // stable uuid
  scenario: string;           // the triggering user message / situation ("what is your price")
  reply: string;              // what to say in this scenario
  bad_reply?: string | null;  // the bot's original (rejected) reply, for an "instead of X, say Y" contrast
  exact?: boolean;            // true = reply verbatim; false/absent = reworded into the bot's voice
  note?: string | null;       // optional owner note
  enabled: boolean;
}

/** How a keyword group behaves when a contact matches it AGAIN (already got the first reply). */
export type KeywordOnRepeat = "ai" | "message" | "instruction";

/**
 * One keyword group on a chatbot. The webhook matches an inbound DM's text
 * against `keywords` (case-insensitive whole-word "contains"): a group matches
 * if the message contains ANY include keyword AND NO `exclude` keyword. The
 * first match for a contact sends `first_reply_text` (+ optional asset); later
 * matches run `on_repeat`.
 */
export interface KeywordGroup {
  id: string;                          // stable uuid minted in the editor; keys keyword_fired
  keywords: string[];                  // include list (empty = never matches)
  exclude: string[];                   // if any of these appear, the group does NOT match
  first_reply_mode: KeywordOnRepeat;   // FIRST match: message = send first_reply_text; ai = hand to AI; instruction = AI + first_reply_instruction
  first_reply_text: string;            // canned reply sent on the first match when mode="message" (stored RAW; sanitized outbound)
  first_reply_asset_key?: string | null;  // optional FollowupAsset key attached to the first reply (mode="message")
  first_reply_instruction?: string | null; // one-line per-turn prompt addition for first_reply_mode="instruction"
  on_repeat: KeywordOnRepeat;          // LATER matches: ai = fall through to AI; message = send repeat_text; instruction = AI + inject instruction
  repeat_text?: string | null;         // canned text for on_repeat="message"
  instruction?: string | null;         // one-line per-turn prompt addition for on_repeat="instruction"
  match_tags?: string[] | null;        // ManyChat tag names: a contact carrying any of them matches this group even when the text doesn't (e.g. a comment automation tagged them)
  skip_welcome?: boolean;              // a match never sends the Welcome VM (the AI answers instead)
  no_followups?: boolean;              // a contact who ever matched this group gets no automatic follow-ups (keyword_fired holds the id)
  working_hours?: WorkingHours | null; // with after_hours_text: outside these hours the set first message is after_hours_text (lib/working-hours.ts)
  after_hours_text?: string | null;    // set first message sent outside working_hours (mode="message" only)
  enabled: boolean;
}

/** Days and hours in one timezone. days: 0 = Sunday ... 6 = Saturday; start/end "HH:MM" (start after end spans midnight). */
export interface WorkingHours {
  timezone: string;
  start: string;
  end: string;
  days: number[];
}

/** What the drip does once it reaches the end of the step sequence. */
export type FollowupLoopMode = "stop" | "repeat_last" | "cycle";

/** One step in a chatbot's auto follow-up drip sequence. */
export interface FollowupStep {
  delay_hours: number;         // hours after the previous send (or the contact's last message for step 1)
  asset_key?: string | null;   // LEGACY single key - still read for steps saved before multi-asset
  asset_keys?: string[];       // keys of FollowupAssets to send in this step (supersedes asset_key)
  text?: string | null;        // caption / message body; supports {{name}}. Always sent when present.
  ai_generate?: boolean;       // when true, the AI writes this step's message from the conversation; `text` (if any) is guidance for the AI. Ignored when a flow fires.
  flow_ns?: string | null;     // when set, this step TRIGGERS this ManyChat flow (voice) instead of sending media
  flow_name?: string | null;   // display label for the flow (from ManyChat getFlows); UI-only
  flow_ns_fb?: string | null;   // Facebook (Messenger) flow; when set, fires for messenger subscribers (falls back to flow_ns)
  flow_name_fb?: string | null; // display label for the Facebook flow (from ManyChat getFlows); UI-only
}

export type FollowupAssetKind = "image" | "video" | "audio" | "link";

/** A reusable media/link asset in a chatbot's follow-up library. */
export interface FollowupAsset {
  id: string;
  chatbot_id: string;
  user_id: string;
  key: string;                 // short handle referenced by steps + AI directives
  label: string | null;
  description: string | null;  // what it is / when to send (fed to the AI)
  kind: FollowupAssetKind;
  storage_path: string | null; // path in the followup-assets bucket (null for link)
  url: string | null;          // public media URL, or external link (kind='link')
  mime: string | null;
  created_at: string;
  /** ManyChat flow started on TikTok instead of sending the file (2026-10-28-asset-tiktok-flow.sql). */
  tiktok_flow_ns?: string | null;
  tiktok_flow_name?: string | null;
}

export interface KnowledgeBaseEntry {
  id: string;
  chatbot_id: string;
  user_id: string;
  title: string;
  content: string;
  source_type: "manual" | "upload" | "url";
  source_name: string | null;
  indexed: boolean;
  needs_review: boolean;
  created_at: string;
}

export interface Conversation {
  id: string;
  chatbot_id: string;
  user_id: string;
  manychat_subscriber_id: string;
  platform: Platform;
  contact_name: string | null;
  contact_username: string | null;
  external_user_id: string | null;   // stable platform user id (Messenger PSID / IG id / @handle) that survives a ManyChat contact deletion; re-identifies a returning contact so an owner-set pause carries over
  manychat_page_id: string | null;    // ManyChat page_id for THIS conversation's channel; used to build the Live Chat deep link app.manychat.com/fb{page_id}/chat/{subscriber_id}
  manychat_live_chat_url: string | null; // ManyChat's own per-contact Live Chat deep link, captured verbatim from the webhook (Add Full Subscriber Data); preferred, channel-safe source for "Open in ManyChat"
  status: "active" | "ai_paused" | "closed";
  last_message_at: string;
  last_followup_at: string | null;
  link_sent_at: string | null;       // set once when an outbound bot message first carries a URL; switches the drip to the link sequence
  followup_count: number;
  followup_step_index: number;       // next drip step to send (0-based)
  confirmed_at: string | null;       // lead marked won (stops the drip); null = still open
  confirmed_by: "manual" | "ai" | null;
  tag: ConversationTag;              // inbox bucket: lead | wants_call | starting_later | needs_human | subscribed | disqualified | bot (default 'lead')
  quality_tag: QualityTag | null;    // owner-set quality rating (good | bad), orthogonal to `tag`; null = unrated
  start_on: string | null;           // starting_later: the date (YYYY-MM-DD) the lead wants to begin; pauses the drip
  start_note: string | null;         // starting_later: the human phrase ("Wednesday", "in a week")
  follow_up_on: string | null;       // the day the lead promised to pay/join/get back in touch (YYYY-MM-DD), any tag (lib/promised-followups.ts)
  follow_up_note: string | null;     // their reason in a few words ("payday")
  follow_up_done_at: string | null;  // when a person marked that follow-up done; hides it from the Follow-ups lists
  lead_phone?: string | null;        // phone number the lead typed in a DM (lib/lead-contact.ts); optional until the 2026-11-03 migration
  lead_email?: string | null;        // email the lead typed in a DM
  lead_contact_at?: string | null;   // when the latest new phone/email was saved
  lead_status?: string | null;       // Lead contacts page status: pending | reached_out | follow_up | done (null = pending; lib/lead-status.ts)
  disqualify_strikes: number;        // consecutive pre-reply "disqualified" screen signals from an ENGAGED lead; the terminal disqualify tag only fires on the 2nd (two-strike false-positive backstop, lib/conversation-screen.ts decideDisqualify). Default 0.
  followup_resolved_at: string | null; // manual follow-up: when the user marked the current band "done by hand in ManyChat"; a later lead reply auto-invalidates it (lib/manual-followups.ts followupResolvedHidden)
  followup_resolved_hi: number | null; // the resolved band's upper edge in hours (72/120/144/168); the thread reappears in the next band once its lead-silence age crosses this
  rn_opt_in_at: string | null;       // Recurring Notifications opt-in (Phase 6, multi-day reach)
  rn_topic_id: string | null;
  reply_claimed_for: string | null;  // inbound message id of the newest AI-bound run (debounce single-flight claim)
  keyword_fired: string[];           // ids of keyword groups whose first reply this contact already received
  is_lead: boolean;                  // PARKED: column kept but no longer written/read (is_leads tagging disabled - see CLAUDE.md #19)
  extraction_attempts: number;       // prompt-extraction detections on this thread, all tiers (red "Flagged" badge when > 0)
  extraction_hard_attempts: number;  // HARD (blatant) attempts only; graceful stand-down fires on >= threshold of these
  flagged_at: string | null;         // when the newest extraction attempt was detected
  user_muted_at: string | null;      // lead self-paused the AI via "stopmessage" (null = not muted); independent of status
  bot_off_at: string | null;         // ManyChat BOT_OFF tag sync (null = bot on); fully silences the bot for this subscriber
  bot_forced_on_at: string | null;   // manual override (null = none), stamped by the ManyChat BOT_ON tag sync or the dashboard's Welcome button; force-engages the contact so the keyword gate is bypassed
  question_engaged_at: string | null; // stranger asked a genuine question and got engaged via the answer-questions gate softening (separate from keyword_fired)
  question_screen_count: number;      // count of paid relevance screens run for this contact (caps AI cost on the answer-questions path)
  welcomed_at: string | null;
  unread_count: number;
  memory_summary: string | null;     // rolling summary of turns older than the verbatim window
  memory_summary_at: string | null;  // created_at watermark of the newest message folded into the summary
  known_facts: string | null;        // durable compact list of what the LEAD already told/showed; injected with a "never re-ask" rule
  flow_state: string | null;         // question ledger: one "status|asks|label|answer" line per question the BUSINESS asked (lib/flow-state.ts)
  flow_state_at: string | null;      // created_at of the newest message folded into flow_state (freshness stamp + CAS token, NOT a watermark)
  created_at: string;
}

export interface Message {
  id: string;
  conversation_id: string;
  role: "user" | "assistant" | "human_agent";
  content: string;
  ai_generated: boolean;
  tokens_used: number | null;
  media_url: string | null;   // inbound attachment: storage path (request-uploads) or URL; null = text only
  media_type: string | null;  // inbound attachment MIME type; null = text only
  created_at: string;
}

export interface KbChunk {
  id: string;
  knowledge_base_id: string;
  chatbot_id: string;
  user_id: string;
  chunk_index: number;
  content: string;
  embedding_model: string | null;
  created_at: string;
}

// Which prompt section a request targets. "other" = knowledge-base / misc (no
// section). "overall" = AI-routed across ANY affected section(s) + KB (multi).
export type ChangeCategory = "personality" | "offers" | "rebuttals" | "other" | "overall";

/** A prompt-section column that a proposal can revise. */
export type SectionColumn = "persona_section" | "offers_section" | "rebuttals_section";

/** One targeted change to a prompt section: `find` is copied word for word from
 *  the current text, `replace` is its new wording ("" deletes it). Applied by
 *  lib/section-edits.ts, never by the model. */
export interface TextEdit {
  find: string;
  replace: string;
}

/**
 * How a proposal changes one section, and what it was drafted against. The AI
 * proposes `edits` / `append` (or, for an empty or short section, a whole new
 * text); the server applies them and stores the result as `section_content`,
 * plus `base_hash`, the fingerprint of the section text they were applied to.
 * Apply / Publish re-checks that fingerprint against the live text (see
 * rebaseOnLive), so a stale proposal can't silently undo a newer change.
 */
export interface SectionChangeFields {
  edits?: TextEdit[];
  append?: string;
  base_hash?: string;
}

/** One section's revised text - the unit of an "overall" multi-section edit. */
export interface SectionEdit extends SectionChangeFields {
  section: SectionColumn;
  section_content: string; // the section's FULL new text (computed from the edits)
}

export interface ChangeProposal extends SectionChangeFields {
  section?: SectionColumn;                          // column the section_content targets (single-section categories)
  section_content?: string;                        // FULL new text for the targeted section
  sections?: SectionEdit[];                         // "overall" only: every section the request affects
  system_prompt?: string;                          // LEGACY - still honored for old rows; omitted/empty = no change
  kb_entries?: { title: string; content: string }[]; // NEW kb entries to add (may be omitted/empty)
  summary: string;                                 // plain-English "what changed and why" for the team
}

// The team-finalized payload chosen at Approve (no summary needed). Carries the
// proposal's edits + base fingerprint so Publish can re-check against live text;
// when the team rewrites the text by hand the edits are dropped and only the
// fingerprint remains (a hand-edited text can't be re-applied, only checked).
export interface ChangeFinal extends SectionChangeFields {
  section?: SectionColumn;
  section_content?: string;
  sections?: SectionEdit[];                         // "overall" only: sections published together
  system_prompt?: string;                          // LEGACY fallback for old requests
  kb_entries?: { title: string; content: string }[];
}

export interface ChangeRequest {
  id: string;
  chatbot_id: string;
  user_id: string;
  request_text: string;
  category: ChangeCategory;
  status: "draft" | "pending" | "approved" | "applied" | "rejected";
  proposed: ChangeProposal | null;
  transcript: TranscriptMessage[];
  title: string | null;
  model_used: string | null;
  draft_error: string | null;
  final: ChangeFinal | null;
  admin_note: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  applied_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Feedback {
  id: string;
  user_id: string;
  chatbot_id: string | null;
  message: string;
  status: "new" | "read" | "resolved";
  attachments: Attachment[];
  admin_note: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
}

export interface Attachment {
  path: string;
  name: string;
  type: string;
  size: number;
}

export interface TranscriptMessage {
  role: "user" | "assistant";
  content: string;
  images?: { path: string; name: string }[];  // storage paths (user messages only)
  // Document attachments read as text (user messages only). `text` is the extracted
  // text, saved the first time the chat reads the file so later turns don't download
  // and re-parse it; it never goes back to the browser (see withoutFileText).
  files?: { path: string; name: string; type: string; text?: string }[];
  created_at: string;
}
