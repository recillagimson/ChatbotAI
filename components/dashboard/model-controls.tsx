"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { SsCard } from "@/components/ss/card";
import { cn } from "@/lib/utils";
import { ALLOWED_REPLY_MODELS } from "@/lib/model-tiers";
import { MAX_BUBBLES_CHOICES } from "@/lib/message-split";

/**
 * Admin-only per-chatbot cost controls, rendered on the Overview tab ONLY for a
 * superadmin (the page server-gates visibility via requireSuperadmin). Two
 * independent controls:
 *   - reply_model: override the reactive-reply model for this bot (null = tier default).
 *   - force_retrieval: force KB vector retrieval regardless of KB size (cuts tokens;
 *     needs the bot's KB reindexed first, else it safely serves full-context).
 *   - max_bubbles: how many separate DMs one AI reply may be split into (null = the
 *     platform default). 1 = each reply lands as one message, so a lead can't type
 *     between its parts.
 * Writes through the owner's own RLS-scoped browser client (same as
 * KeepRepliesToggle / BotActiveToggle - no service role); optimistic, reverting
 * with an inline error on a failed write. Each control saves independently.
 */
export function ModelControls({
  chatbotId,
  initialReplyModel,
  initialForceRetrieval,
  initialMaxBubbles,
}: {
  chatbotId: string;
  initialReplyModel: string | null;
  initialForceRetrieval: boolean;
  /** undefined = the column isn't there (migration not run, or a page that doesn't
   *  select it): the "Messages per reply" row is hidden. */
  initialMaxBubbles?: number | null;
}) {
  const router = useRouter();
  const [replyModel, setReplyModel] = useState(initialReplyModel ?? "");
  const [forceRetrieval, setForceRetrieval] = useState(initialForceRetrieval);
  const [savingModel, setSavingModel] = useState(false);
  const [savingRetrieval, setSavingRetrieval] = useState(false);
  const [maxBubbles, setMaxBubbles] = useState(
    initialMaxBubbles == null ? "" : String(initialMaxBubbles)
  );
  const [savingBubbles, setSavingBubbles] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function saveModel(next: string) {
    const prev = replyModel;
    setReplyModel(next); // optimistic
    setSavingModel(true);
    setError(null);
    const supabase = createClient();
    const { error: dbError } = await supabase
      .from("chatbots")
      // Empty string -> null so an unset override means "use the tier default".
      .update({ reply_model: next === "" ? null : next })
      .eq("id", chatbotId);
    setSavingModel(false);
    if (dbError) {
      setReplyModel(prev); // revert
      setError("Couldn't update the model - try again.");
      return;
    }
    router.refresh();
  }

  async function saveRetrieval(next: boolean) {
    setForceRetrieval(next); // optimistic
    setSavingRetrieval(true);
    setError(null);
    const supabase = createClient();
    const { error: dbError } = await supabase
      .from("chatbots")
      .update({ force_retrieval: next })
      .eq("id", chatbotId);
    setSavingRetrieval(false);
    if (dbError) {
      setForceRetrieval(!next); // revert
      setError("Couldn't update retrieval - try again.");
      return;
    }
    router.refresh();
  }

  async function saveBubbles(next: string) {
    const prev = maxBubbles;
    setMaxBubbles(next); // optimistic
    setSavingBubbles(true);
    setError(null);
    const supabase = createClient();
    const { error: dbError } = await supabase
      .from("chatbots")
      // Empty string -> null so an unset value means "use the platform default".
      .update({ max_bubbles: next === "" ? null : Number(next) })
      .eq("id", chatbotId);
    setSavingBubbles(false);
    if (dbError) {
      setMaxBubbles(prev); // revert
      setError(
        "Couldn't save messages per reply. If this keeps failing, the 2026-11-26 max-bubbles migration hasn't been run yet."
      );
      return;
    }
    router.refresh();
  }

  return (
    <SsCard tone="indigo" className="p-[22px]">
      <div className="ss-eyebrow tracking-[0.14em] text-ss-indigo-600">
        Admin · cost controls
      </div>

      {/* Reply model override */}
      <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <Label
            htmlFor="reply-model"
            className="font-display text-[15px] font-bold text-ss-ink"
          >
            Reply model
          </Label>
          <p className="mt-1 text-[13px] leading-snug text-ss-muted">
            The model this bot uses to write DM replies. Leave on the default
            unless you&rsquo;re tuning cost or quality for this bot specifically.
          </p>
        </div>
        <select
          id="reply-model"
          value={replyModel}
          disabled={savingModel}
          onChange={(e) => saveModel(e.target.value)}
          className={cn(
            "flex h-10 min-w-[180px] rounded-md border border-input bg-background px-3 py-2 text-sm",
            "ring-offset-background",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
            "cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
          )}
          aria-label="Reply model"
        >
          <option value="">Use default</option>
          {ALLOWED_REPLY_MODELS.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
      </div>

      <div className="my-4 h-px bg-ss-rule-indigo" />

      {/* Force retrieval */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <Label
            htmlFor="force-retrieval"
            className="font-display text-[15px] font-bold text-ss-ink"
          >
            Force KB retrieval
          </Label>
          <p className="mt-1 text-[13px] leading-snug text-ss-muted">
            Send only the most relevant knowledge-base chunks each reply instead
            of the whole KB - big token savings on large or busy bots. Reindex
            this bot&rsquo;s knowledge base first; until then it safely keeps
            using the full KB.
          </p>
        </div>
        <Switch
          id="force-retrieval"
          checked={forceRetrieval}
          disabled={savingRetrieval}
          onCheckedChange={saveRetrieval}
        />
      </div>

      {initialMaxBubbles !== undefined && (
      <>
      <div className="my-4 h-px bg-ss-rule-indigo" />

      {/* Messages per reply */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <Label
            htmlFor="max-bubbles"
            className="font-display text-[15px] font-bold text-ss-ink"
          >
            Messages per reply
          </Label>
          <p className="mt-1 text-[13px] leading-snug text-ss-muted">
            How many separate DMs one reply can be split into. Later parts go out
            10&ndash;30 seconds apart, so leads often type in between. Pick 1 to
            send every reply as a single message.
          </p>
        </div>
        <select
          id="max-bubbles"
          value={maxBubbles}
          disabled={savingBubbles}
          onChange={(e) => saveBubbles(e.target.value)}
          className={cn(
            "flex h-10 min-w-[180px] rounded-md border border-input bg-background px-3 py-2 text-sm",
            "ring-offset-background",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
            "cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
          )}
          aria-label="Messages per reply"
        >
          <option value="">Use default</option>
          {MAX_BUBBLES_CHOICES.map((n) => (
            <option key={n} value={String(n)}>
              {n === 1 ? "1 (one message)" : `Up to ${n}`}
            </option>
          ))}
        </select>
      </div>
      </>
      )}

      {error && (
        <p role="status" className="mt-3 text-[13px] font-semibold text-ss-rose-ink">
          {error}
        </p>
      )}
    </SsCard>
  );
}
