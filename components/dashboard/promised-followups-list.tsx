import Link from "next/link";
import { CalendarClock, ExternalLink } from "lucide-react";
import { cn } from "@/lib/utils";
import { SsAvatar, SsChip, ssButton } from "@/components/ss/controls";
import { ChannelChip } from "@/components/ss/channel";
import { EmptyState } from "@/components/ss/page";
import {
  followUpDateLabel,
  followUpRelative,
  followUpWhen,
  type FollowUpStatus,
} from "@/lib/promised-followups";
import type { PromisedFollowupItem } from "@/lib/promised-followups-server";
import { PromisedFollowupDone } from "@/components/dashboard/promised-followup-done";

const GROUPS: { status: FollowUpStatus; title: string; hint: string }[] = [
  { status: "overdue", title: "Overdue", hint: "the day they promised has passed" },
  { status: "today", title: "Today", hint: "follow up today" },
  { status: "upcoming", title: "Coming up", hint: "" },
];

const DATE_TONE: Record<FollowUpStatus, string> = {
  overdue: "text-ss-rose-ink",
  today: "text-ss-amber-ink",
  upcoming: "text-ss-ink",
};

const EDGE: Record<FollowUpStatus, string> = {
  overdue: "border-l-ss-rose",
  today: "border-l-ss-amber",
  upcoming: "border-l-ss-indigo",
};

/**
 * Leads who promised a day to pay, join or get back in touch, grouped into
 * overdue / today / coming up. Shared by Admin > Follow-ups (every client, bot
 * shown) and the client's Follow-ups page (their own, with a link into the
 * conversation). The list never sends anything: you follow up in ManyChat or the
 * app, then press Done.
 */
export function PromisedFollowupsList({
  items,
  today,
  showBot,
  conversationLinks,
  emptyText,
}: {
  items: PromisedFollowupItem[];
  today: string;
  /** Show which chatbot each lead came in on (the admin list spans clients). */
  showBot?: boolean;
  /** Link each row to /conversations/[id] (the client's own inbox). */
  conversationLinks?: boolean;
  emptyText: string;
}) {
  if (!items.length) {
    return (
      <EmptyState
        variant="inline"
        icon={<CalendarClock className="h-4 w-4" aria-hidden="true" />}
        title="No promised dates right now"
      >
        {emptyText}
      </EmptyState>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {GROUPS.map((g) => {
        const rows = items.filter((i) => followUpWhen(i.on, today).status === g.status);
        if (!rows.length) return null;
        return (
          <section key={g.status} aria-labelledby={`pf-${g.status}`} className="flex flex-col gap-2.5">
            <h3 id={`pf-${g.status}`} className="flex items-baseline gap-2 font-display text-[14px] font-bold text-ss-ink">
              {g.title}
              <span className="font-sans text-[12px] font-medium text-ss-muted">
                {rows.length}
                {g.hint ? ` · ${g.hint}` : ""}
              </span>
            </h3>
            <ul className="flex flex-col gap-2.5">
              {rows.map((item) => (
                <li
                  key={item.id}
                  className={cn(
                    "grid grid-cols-1 gap-3 rounded-card border border-l-[3px] border-ss-line bg-ss-surface px-4 py-3.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center",
                    EDGE[g.status]
                  )}
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <SsAvatar name={item.name} size={36} tone={g.status === "overdue" ? "rose" : "indigo"} />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate font-display text-[14px] font-bold text-ss-ink">{item.name}</span>
                        {item.handle ? <span className="text-[12px] text-ss-muted">@{item.handle}</span> : null}
                        <ChannelChip platform={item.platform} />
                        {showBot && item.botName ? <SsChip tone="neutral">{item.botName}</SsChip> : null}
                      </div>
                      <p className="mt-1 text-[13px] leading-snug">
                        <span className={cn("font-semibold tabular-nums", DATE_TONE[g.status])}>
                          {followUpDateLabel(item.on)} · {followUpRelative(item.on, today)}
                        </span>
                        {item.note ? <span className="text-ss-body"> · {item.note}</span> : null}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                    {conversationLinks ? (
                      <Link href={`/conversations/${item.id}`} className={ssButton({ variant: "ghost", size: "sm" })}>
                        Conversation
                      </Link>
                    ) : null}
                    <a
                      href={item.manychatUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={ssButton({ variant: "soft", size: "sm" })}
                    >
                      Open in ManyChat
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                    <PromisedFollowupDone conversationId={item.id} name={item.name} />
                  </div>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
