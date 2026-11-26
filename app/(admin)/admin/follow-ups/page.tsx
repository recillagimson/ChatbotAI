import { CalendarClock } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { PageBody, PageHeader, PageShell, EmptyState } from "@/components/ss/page";
import { SsPill } from "@/components/ss/controls";
import { PromisedFollowupsList } from "@/components/dashboard/promised-followups-list";
import { loadPromisedFollowups } from "@/lib/promised-followups-server";
import { followUpWhen, todayIso } from "@/lib/promised-followups";

export const dynamic = "force-dynamic";

/**
 * Admin > Follow-ups - every lead, on every client's bot, who named a day they'd
 * pay, join or get back in touch. The bot records the date as the conversation
 * happens; the team follows up in ManyChat on the day and presses Done. Read
 * through the admin's own session (the superadmin overlay on conversations).
 */
export default async function AdminFollowUpsPage({
  searchParams,
}: {
  searchParams: Promise<{ bot?: string }>;
}) {
  const { bot } = await searchParams;
  const supabase = await createClient();
  const today = todayIso();
  const result = await loadPromisedFollowups(supabase);

  const all = result.ok ? result.items : [];
  // Bot filter pills come from the rows themselves, so only bots with promises show.
  const bots = [...new Map(all.map((i) => [i.botId, i.botName ?? "Unnamed bot"])).entries()].sort(
    (a, b) => a[1].localeCompare(b[1])
  );
  const items = bot ? all.filter((i) => i.botId === bot) : all;
  const due = items.filter((i) => followUpWhen(i.on, today).status !== "upcoming").length;

  return (
    <PageShell>
      <PageHeader
        title="Follow-ups"
        description="Leads who named a day they'd pay, join or get back in touch. Message them on the day from ManyChat, then press Done."
      />
      <PageBody>
        {!result.ok ? (
          <EmptyState icon={<CalendarClock className="h-8 w-8" />} title={result.reason === "setup" ? "Follow-up dates aren't switched on yet" : "Couldn't load follow-ups"}>
            {result.reason === "setup"
              ? "Apply supabase/migrations/2026-10-20-promised-followups.sql in the Supabase SQL editor, then reload."
              : "Reload the page to try again."}
          </EmptyState>
        ) : (
          <>
            {bots.length > 1 ? (
              <nav aria-label="Filter by chatbot" className="flex flex-wrap items-center gap-2">
                <SsPill href="/admin/follow-ups" active={!bot} count={all.length}>
                  All bots
                </SsPill>
                {bots.map(([id, name]) => (
                  <SsPill
                    key={id}
                    href={`/admin/follow-ups?bot=${encodeURIComponent(id)}`}
                    active={bot === id}
                    count={all.filter((i) => i.botId === id).length}
                  >
                    {name}
                  </SsPill>
                ))}
              </nav>
            ) : null}
            {items.length ? (
              <p className="text-[12.5px] text-ss-muted">
                {due} due today or overdue, {items.length - due} coming up. Dates are in UTC.
              </p>
            ) : null}
            <PromisedFollowupsList
              items={items}
              today={today}
              showBot
              emptyText="When a lead tells a bot a day they'll pay or come back, they show up here."
            />
          </>
        )}
      </PageBody>
    </PageShell>
  );
}
