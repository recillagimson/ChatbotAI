"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { KeywordInput, splitKeywordTerms } from "@/components/ui/keyword-input";
import type { Chatbot, FollowupAsset, KeywordGroup, KeywordOnRepeat } from "@/lib/types";
import { DEFAULT_WORKING_HOURS, parseClock } from "@/lib/working-hours";

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const TIMEZONES: [string, string][] = [
  ["America/New_York", "Eastern (New York)"],
  ["America/Chicago", "Central (Chicago)"],
  ["America/Denver", "Mountain (Denver)"],
  ["America/Phoenix", "Arizona (Phoenix)"],
  ["America/Los_Angeles", "Pacific (Los Angeles)"],
  ["America/Anchorage", "Alaska"],
  ["Pacific/Honolulu", "Hawaii"],
  ["Europe/London", "London"],
  ["Asia/Manila", "Manila"],
];

/** Flatten a stored keyword array, splitting any comma/newline-joined entry and de-duping. */
function normalizeTerms(arr: unknown): string[] {
  if (!Array.isArray(arr)) return [];
  const out: string[] = [];
  for (const item of arr) {
    for (const t of splitKeywordTerms(String(item ?? ""))) {
      if (!out.some((v) => v.toLowerCase() === t.toLowerCase())) out.push(t);
    }
  }
  return out;
}

type EditableGroup = {
  id: string;
  keywords: string[];
  exclude: string[];
  first_reply_mode: KeywordOnRepeat;
  first_reply_text: string;
  first_reply_asset_key: string;
  first_reply_instruction: string;
  on_repeat: KeywordOnRepeat;
  repeat_text: string;
  instruction: string;
  match_tags: string[];
  skip_welcome: boolean;
  no_followups: boolean;
  after_hours_on: boolean;
  after_hours_text: string;
  wh_timezone: string;
  wh_start: string;
  wh_end: string;
  wh_days: number[];
  enabled: boolean;
};

function newId(): string {
  // Stable id so keyword_fired stays valid across edits. crypto.randomUUID is
  // available in every browser we target; fall back just in case.
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `kw_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
}

function toEditable(groups: KeywordGroup[]): EditableGroup[] {
  if (!Array.isArray(groups)) return [];
  return groups.map((g) => ({
    id: g.id || newId(),
    keywords: normalizeTerms(g.keywords),
    exclude: normalizeTerms(g.exclude),
    first_reply_mode: g.first_reply_mode ?? "message",
    first_reply_text: g.first_reply_text ?? "",
    first_reply_asset_key: g.first_reply_asset_key ?? "",
    first_reply_instruction: g.first_reply_instruction ?? "",
    on_repeat: g.on_repeat ?? "ai",
    repeat_text: g.repeat_text ?? "",
    instruction: g.instruction ?? "",
    match_tags: normalizeTerms(g.match_tags),
    skip_welcome: g.skip_welcome === true,
    no_followups: g.no_followups === true,
    after_hours_on: !!g.working_hours && !!g.after_hours_text?.trim(),
    after_hours_text: g.after_hours_text ?? "",
    wh_timezone: g.working_hours?.timezone || DEFAULT_WORKING_HOURS.timezone,
    wh_start: g.working_hours?.start || DEFAULT_WORKING_HOURS.start,
    wh_end: g.working_hours?.end || DEFAULT_WORKING_HOURS.end,
    wh_days: Array.isArray(g.working_hours?.days) ? g.working_hours!.days : DEFAULT_WORKING_HOURS.days,
    enabled: g.enabled ?? true,
  }));
}

/**
 * Edit a chatbot's keyword triggers: a list of keyword groups, each with include
 * (and optional exclude) keyword pills, a canned first reply (text + optional
 * saved asset), and an on-repeat behavior. The webhook sends the first reply the
 * first time a contact's DM matches, then runs on_repeat on later matches. Saves
 * directly via the owner's RLS client - same pattern as the other dashboard forms.
 */
export function KeywordTriggersForm({
  chatbot,
  assets,
}: {
  chatbot: Chatbot;
  assets: FollowupAsset[];
}) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [groups, setGroups] = useState<EditableGroup[]>(toEditable(chatbot.keyword_triggers));
  const [gateEnabled, setGateEnabled] = useState(!!chatbot.keyword_gate_enabled);
  const [answerQuestions, setAnswerQuestions] = useState(!!chatbot.keyword_gate_answer_questions);
  const [strictEnabled, setStrictEnabled] = useState(!!chatbot.keyword_strict_enabled);
  // Undefined until the 2026-12-04 migration adds the column: hide the switch and never
  // write it, so the form keeps saving on a database without it.
  const followersColumn = chatbot.keyword_gate_followers !== undefined;
  const [answerFollowers, setAnswerFollowers] = useState(chatbot.keyword_gate_followers ?? true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [dirty, setDirty] = useState(false);

  // Footgun: gate ON with no usable keyword = the bot replies to nobody.
  const hasActiveKeywords = groups.some(
    (g) => g.enabled && g.keywords.some((k) => k.trim())
  );

  const knownKeys = new Set(assets.map((a) => a.key));

  function markDirty() {
    setDirty(true);
    setSaved(false);
  }
  function patch(i: number, next: Partial<EditableGroup>) {
    markDirty();
    setGroups((prev) => prev.map((g, idx) => (idx === i ? { ...g, ...next } : g)));
  }
  function addGroup() {
    markDirty();
    setGroups((prev) => [
      ...prev,
      {
        id: newId(),
        keywords: [],
        exclude: [],
        first_reply_mode: "message",
        first_reply_text: "",
        first_reply_asset_key: "",
        first_reply_instruction: "",
        on_repeat: "ai",
        repeat_text: "",
        instruction: "",
        match_tags: [],
        skip_welcome: false,
        no_followups: false,
        after_hours_on: false,
        after_hours_text: "",
        wh_timezone: DEFAULT_WORKING_HOURS.timezone,
        wh_start: DEFAULT_WORKING_HOURS.start,
        wh_end: DEFAULT_WORKING_HOURS.end,
        wh_days: DEFAULT_WORKING_HOURS.days,
        enabled: true,
      },
    ]);
  }
  function removeGroup(i: number) {
    markDirty();
    setGroups((prev) => prev.filter((_, idx) => idx !== i));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaved(false);

    const cleaned: KeywordGroup[] = [];
    for (const g of groups) {
      const keywords = g.keywords.map((k) => k.trim()).filter(Boolean);
      const exclude = g.exclude.map((k) => k.trim()).filter(Boolean);
      const firstText = g.first_reply_text.trim();
      const assetKey = g.first_reply_asset_key.trim();
      const firstInstr = g.first_reply_instruction.trim();
      // Silently drop a fully-empty row (e.g. an "Add" the owner never filled in).
      if (
        keywords.length === 0 && !firstText && !assetKey && !firstInstr &&
        !g.repeat_text.trim() && !g.instruction.trim()
      ) {
        continue;
      }
      if (keywords.length === 0) {
        setError("Every keyword group needs at least one keyword.");
        return;
      }
      // A "send a set message" first reply must have a message so it never sends
      // nothing (an asset is an optional attachment). The AI modes need no text.
      if (g.first_reply_mode === "message" && !firstText) {
        setError("A “send a set message” first reply needs a message.");
        return;
      }
      const afterHours = g.first_reply_mode === "message" && g.after_hours_on;
      if (afterHours) {
        if (!g.after_hours_text.trim()) {
          setError("Write the after-hours message, or turn off “Different message outside working hours”.");
          return;
        }
        const s = parseClock(g.wh_start);
        const e2 = parseClock(g.wh_end);
        if (s === null || e2 === null || s === e2) {
          setError("Working hours need a start and an end time that differ.");
          return;
        }
        if (g.wh_days.length === 0) {
          setError("Pick at least one working day.");
          return;
        }
      }
      cleaned.push({
        id: g.id,
        keywords,
        exclude,
        first_reply_mode: g.first_reply_mode,
        first_reply_text: g.first_reply_mode === "message" ? firstText : "",
        first_reply_asset_key: g.first_reply_mode === "message" ? assetKey || null : null,
        first_reply_instruction: g.first_reply_mode === "instruction" ? firstInstr || null : null,
        on_repeat: g.on_repeat,
        repeat_text: g.on_repeat === "message" ? g.repeat_text.trim() || null : null,
        instruction: g.on_repeat === "instruction" ? g.instruction.trim() || null : null,
        match_tags: g.match_tags.map((t) => t.trim()).filter(Boolean),
        skip_welcome: g.skip_welcome,
        no_followups: g.no_followups,
        working_hours: afterHours
          ? { timezone: g.wh_timezone, start: g.wh_start, end: g.wh_end, days: [...g.wh_days].sort() }
          : null,
        after_hours_text: afterHours ? g.after_hours_text.trim() : null,
        enabled: g.enabled,
      });
    }

    setSaving(true);
    const supabase = createClient();
    const { error } = await supabase
      .from("chatbots")
      .update({
        keyword_triggers: cleaned,
        keyword_gate_enabled: gateEnabled,
        keyword_gate_answer_questions: gateEnabled && answerQuestions,
        keyword_strict_enabled: strictEnabled,
        ...(followersColumn ? { keyword_gate_followers: answerFollowers } : {}),
      })
      .eq("id", chatbot.id);
    setSaving(false);
    if (error) {
      setError(error.message);
      return;
    }
    setGroups(toEditable(cleaned));
    setSaved(true);
    setDirty(false);
    startTransition(() => router.refresh());
  }

  const hasAssets = assets.length > 0;

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <p className="text-sm text-muted-foreground">
        When a lead&apos;s DM contains a keyword, the bot sends your canned reply the first
        time only. If they say it again later, it does what you choose below (hand to the AI,
        send a different message, or steer the AI) - so a returning lead never gets the same
        pitch twice.
      </p>

      {/* Keyword-only reply mode: gate all replies behind a keyword match. */}
      <div className="space-y-2 rounded-md border p-3">
        <label className="flex items-center justify-between gap-3">
          <span className="text-sm font-medium">Only reply to messages with a keyword</span>
          <Switch
            checked={gateEnabled}
            onCheckedChange={(v) => {
              markDirty();
              setGateEnabled(v);
            }}
            aria-label="Only reply to messages with a keyword"
          />
        </label>
        <p className="text-xs text-muted-foreground">
          When on, the bot answers ONLY DMs that match a keyword below and silently ignores
          everyone else. Use this for personal or private accounts. Non-matching messages
          still show in your inbox so you can reply by hand.
        </p>
        {gateEnabled && !hasActiveKeywords && (
          <p className="text-xs text-ss-amber-soft">
            With this on and no keywords set, the bot won&apos;t reply to anyone. Add at least
            one enabled keyword group below.
          </p>
        )}

        {gateEnabled && (
          <div className="mt-3 border-t pt-3">
            <label className="flex items-center justify-between gap-3">
              <span className="text-sm font-medium">Still answer genuine questions</span>
              <Switch
                checked={answerQuestions}
                onCheckedChange={(v) => {
                  markDirty();
                  setAnswerQuestions(v);
                }}
                aria-label="Still answer genuine questions"
              />
            </label>
            <p className="text-xs text-muted-foreground">
              When on, if a new contact skips your keywords and instead opens with a real
              question about your business, the bot answers it and starts the conversation
              (using AI to tell a genuine inquiry from a greeting, a friend, or spam). Only
              affects first contact - once someone is in a conversation, nothing changes.
              This relaxes the &ldquo;private account&rdquo; silence above, so leave it off if you
              want the bot to stay fully silent to everyone without a keyword.
            </p>
          </div>
        )}

        {gateEnabled && followersColumn && (
          <div className="mt-3 border-t pt-3">
            <label className="flex items-center justify-between gap-3">
              <span className="text-sm font-medium">Answer new followers without a keyword</span>
              <Switch
                checked={answerFollowers}
                onCheckedChange={(v) => {
                  markDirty();
                  setAnswerFollowers(v);
                }}
                aria-label="Answer new followers without a keyword"
              />
            </label>
            <p className="text-xs text-muted-foreground">
              When on, someone who followed your Instagram account (recorded by your &ldquo;Say hi
              to new followers&rdquo; automation) gets replies even without a keyword, since they
              are answering your follow message. Turn it off to make followers use a keyword
              like everyone else.
            </p>
          </div>
        )}
      </div>

      {/* Strict keyword matching: whole-message equals instead of contains. */}
      <div className="space-y-2 rounded-md border p-3">
        <label className="flex items-center justify-between gap-3">
          <span className="text-sm font-medium">Use strict keywords (exact message only)</span>
          <Switch
            checked={strictEnabled}
            onCheckedChange={(v) => {
              markDirty();
              setStrictEnabled(v);
            }}
            aria-label="Use strict keywords (exact message only)"
          />
        </label>
        <p className="text-xs text-muted-foreground">
          When on, a keyword only triggers if it&apos;s the whole message - &quot;credit&quot; starts the
          chat, but &quot;i have a problem with my credit&quot; does not. When off, a keyword matches
          anywhere in the message.
        </p>
      </div>

      {groups.map((g, i) => (
        <div key={g.id} className="space-y-3 rounded-md border p-3">
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm font-medium">Keyword group {i + 1}</span>
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                {g.enabled ? "On" : "Off"}
                <Switch
                  checked={g.enabled}
                  onCheckedChange={(v) => patch(i, { enabled: v })}
                  aria-label={`Enable keyword group ${i + 1}`}
                />
              </label>
              <Button type="button" variant="ghost" size="sm" onClick={() => removeGroup(i)}>
                Remove
              </Button>
            </div>
          </div>

          <div className="space-y-1">
            <Label htmlFor={`kw-inc-${i}`}>Keywords (any of these triggers it)</Label>
            <KeywordInput
              id={`kw-inc-${i}`}
              value={g.keywords}
              onChange={(next) => patch(i, { keywords: next })}
              placeholder="Type a keyword and press Enter (e.g. 63, fix, repair)"
            />
          </div>

          <div className="space-y-1">
            <Label htmlFor={`kw-exc-${i}`}>Exclude keywords (optional - block a match)</Label>
            <KeywordInput
              id={`kw-exc-${i}`}
              value={g.exclude}
              onChange={(next) => patch(i, { exclude: next })}
              placeholder="Words that should NOT trigger it"
              variant="outline"
            />
          </div>

          <div className="space-y-1">
            <Label htmlFor={`kw-tags-${i}`}>ManyChat tags (optional - a tagged contact counts as a match)</Label>
            <KeywordInput
              id={`kw-tags-${i}`}
              value={g.match_tags}
              onChange={(next) => patch(i, { match_tags: next })}
              placeholder="Tag name exactly as in ManyChat (e.g. Commented_Fund)"
              variant="outline"
            />
            <p className="text-xs text-muted-foreground">
              Use this when a ManyChat automation (like a comment keyword) tags the contact before
              they DM. Whatever they reply then runs this group, even without the keyword.
            </p>
          </div>

          <label className="flex items-center justify-between gap-3 rounded border px-3 py-2 text-sm">
            <span>
              Skip the welcome voice note
              <span className="block text-xs text-muted-foreground">
                When this group matches a new contact&apos;s first message, the AI answers it and no
                welcome flow is sent.
              </span>
            </span>
            <Switch
              checked={g.skip_welcome}
              onCheckedChange={(v) => patch(i, { skip_welcome: v })}
              aria-label={`Skip the welcome for keyword group ${i + 1}`}
            />
          </label>

          <label className="flex items-center justify-between gap-3 rounded border px-3 py-2 text-sm">
            <span>
              No automatic follow-ups
              <span className="block text-xs text-muted-foreground">
                Contacts who match this group are never chased by the follow-up sequence.
              </span>
            </span>
            <Switch
              checked={g.no_followups}
              onCheckedChange={(v) => patch(i, { no_followups: v })}
              aria-label={`No follow-ups for keyword group ${i + 1}`}
            />
          </label>

          <div className="space-y-1">
            <Label htmlFor={`kw-firstmode-${i}`}>First reply (the first time someone matches)</Label>
            <select
              id={`kw-firstmode-${i}`}
              value={g.first_reply_mode}
              onChange={(e) => patch(i, { first_reply_mode: e.target.value as KeywordOnRepeat })}
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
            >
              <option value="message">Send a set message</option>
              <option value="ai">Hand to the AI</option>
              <option value="instruction">Steer the AI with an instruction</option>
            </select>
          </div>

          {g.first_reply_mode === "message" && (
            <>
              <div className="space-y-1">
                <Label htmlFor={`kw-first-${i}`}>Message {g.first_reply_asset_key ? "/ caption" : ""}</Label>
                <Textarea
                  id={`kw-first-${i}`}
                  rows={2}
                  value={g.first_reply_text}
                  onChange={(e) => patch(i, { first_reply_text: e.target.value })}
                  placeholder="Appreciate you! Here's how it works…"
                />
              </div>

              <div className="space-y-3 rounded border px-3 py-2">
                <label className="flex items-center justify-between gap-3 text-sm">
                  <span>
                    Different message outside working hours
                    <span className="block text-xs text-muted-foreground">
                      Outside the days and hours below, this group sends the after-hours message instead.
                    </span>
                  </span>
                  <Switch
                    checked={g.after_hours_on}
                    onCheckedChange={(v) => patch(i, { after_hours_on: v })}
                    aria-label={`After-hours message for keyword group ${i + 1}`}
                  />
                </label>
                {g.after_hours_on && (
                  <>
                    <div className="flex flex-wrap gap-1" role="group" aria-label="Working days">
                      {DAY_LABELS.map((label, d) => {
                        const on = g.wh_days.includes(d);
                        return (
                          <button
                            key={label}
                            type="button"
                            aria-pressed={on}
                            onClick={() =>
                              patch(i, { wh_days: on ? g.wh_days.filter((x) => x !== d) : [...g.wh_days, d] })
                            }
                            className={`min-h-9 rounded-md border px-3 text-sm ${
                              on ? "border-primary bg-primary text-primary-foreground" : "bg-background"
                            }`}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <div className="space-y-1">
                        <Label htmlFor={`kw-whstart-${i}`}>From</Label>
                        <input
                          id={`kw-whstart-${i}`}
                          type="time"
                          value={g.wh_start}
                          onChange={(e) => patch(i, { wh_start: e.target.value })}
                          className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor={`kw-whend-${i}`}>To</Label>
                        <input
                          id={`kw-whend-${i}`}
                          type="time"
                          value={g.wh_end}
                          onChange={(e) => patch(i, { wh_end: e.target.value })}
                          className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor={`kw-whtz-${i}`}>Timezone</Label>
                        <select
                          id={`kw-whtz-${i}`}
                          value={g.wh_timezone}
                          onChange={(e) => patch(i, { wh_timezone: e.target.value })}
                          className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                        >
                          {!TIMEZONES.some(([v]) => v === g.wh_timezone) && (
                            <option value={g.wh_timezone}>{g.wh_timezone}</option>
                          )}
                          {TIMEZONES.map(([v, label]) => (
                            <option key={v} value={v}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor={`kw-after-${i}`}>After-hours message</Label>
                      <Textarea
                        id={`kw-after-${i}`}
                        rows={2}
                        value={g.after_hours_text}
                        onChange={(e) => patch(i, { after_hours_text: e.target.value })}
                        placeholder="Thanks! Our team will reach out first thing on the next business day."
                      />
                    </div>
                  </>
                )}
              </div>

              <div className="space-y-1">
                <Label htmlFor={`kw-asset-${i}`}>Attach asset (optional)</Label>
                <select
                  id={`kw-asset-${i}`}
                  value={g.first_reply_asset_key}
                  onChange={(e) => patch(i, { first_reply_asset_key: e.target.value })}
                  className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                >
                  <option value="">No asset (text only)</option>
                  {/* A key whose asset was deleted stays VISIBLE so the owner sees the break. */}
                  {g.first_reply_asset_key && !knownKeys.has(g.first_reply_asset_key) && (
                    <option value={g.first_reply_asset_key}>⚠ missing: {g.first_reply_asset_key}</option>
                  )}
                  {assets.map((a) => (
                    <option key={a.id} value={a.key}>
                      {a.key} ({a.kind})
                    </option>
                  ))}
                </select>
                {g.first_reply_asset_key && !knownKeys.has(g.first_reply_asset_key) && (
                  <p className="text-xs text-destructive">
                    The asset &quot;{g.first_reply_asset_key}&quot; no longer exists - the first reply
                    will send text only. Pick another asset or set it to text only.
                  </p>
                )}
                {g.first_reply_asset_key && !hasAssets && (
                  <p className="text-xs text-muted-foreground">
                    Add assets in the follow-up asset library above to attach them here.
                  </p>
                )}
              </div>
            </>
          )}

          {g.first_reply_mode === "ai" && (
            <p className="rounded bg-muted px-3 py-2 text-xs text-muted-foreground">
              The AI answers their message using this chatbot&apos;s prompts and knowledge base - no
              canned message. Set what happens on later matches below.
            </p>
          )}

          {g.first_reply_mode === "instruction" && (
            <div className="space-y-1">
              <Label htmlFor={`kw-finstr-${i}`}>AI instruction for the first reply</Label>
              <Textarea
                id={`kw-finstr-${i}`}
                rows={2}
                value={g.first_reply_instruction}
                onChange={(e) => patch(i, { first_reply_instruction: e.target.value })}
                placeholder="They came in on the 63 post - answer their question and point them to the community."
              />
              <p className="text-xs text-muted-foreground">
                Added to the AI&apos;s instructions for that first reply only.
              </p>
            </div>
          )}

          <div className="space-y-1">
            <Label htmlFor={`kw-repeat-${i}`}>If they say it again later</Label>
            <select
              id={`kw-repeat-${i}`}
              value={g.on_repeat}
              onChange={(e) => patch(i, { on_repeat: e.target.value as KeywordOnRepeat })}
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
            >
              <option value="ai">Hand to the AI (it remembers them)</option>
              <option value="message">Send a different message</option>
              <option value="instruction">Steer the AI with an instruction</option>
            </select>
          </div>

          {g.on_repeat === "message" && (
            <div className="space-y-1">
              <Label htmlFor={`kw-rtext-${i}`}>Repeat message</Label>
              <Textarea
                id={`kw-rtext-${i}`}
                rows={2}
                value={g.repeat_text}
                onChange={(e) => patch(i, { repeat_text: e.target.value })}
                placeholder="You're already in - want me to point you to the next step?"
              />
              <p className="text-xs text-muted-foreground">
                Leave blank to just hand them to the AI instead.
              </p>
            </div>
          )}

          {g.on_repeat === "instruction" && (
            <div className="space-y-1">
              <Label htmlFor={`kw-instr-${i}`}>AI instruction for this reply</Label>
              <Textarea
                id={`kw-instr-${i}`}
                rows={2}
                value={g.instruction}
                onChange={(e) => patch(i, { instruction: e.target.value })}
                placeholder="They already got the intro - skip it and route them to funding."
              />
              <p className="text-xs text-muted-foreground">
                Added to the AI&apos;s instructions for that one reply only.
              </p>
            </div>
          )}
        </div>
      ))}

      <Button type="button" variant="outline" size="sm" onClick={addGroup}>
        + Add keyword group
      </Button>

      {error && (
        <p className="rounded bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>
      )}
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={saving}>
          {saving ? "Saving..." : "Save keyword triggers"}
        </Button>
        {saved && <span className="text-sm text-ss-green">Saved ✓</span>}
        {dirty && !saving && <span className="text-sm text-ss-amber-soft">Unsaved changes</span>}
      </div>
    </form>
  );
}
