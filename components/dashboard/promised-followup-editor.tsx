"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, Check, Pencil, X } from "lucide-react";
import { SsButton } from "@/components/ss/controls";
import { followUpDateLabel } from "@/lib/promised-followups";

/**
 * The conversation page's follow-up date: shows the day this lead promised (set
 * by the bot or by a person), and lets you add, change, dismiss or remove it.
 * Saved through /api/conversations/[id]/follow-up.
 */
export function PromisedFollowupEditor({
  conversationId,
  on,
  note,
  done,
}: {
  conversationId: string;
  on: string | null;
  note: string | null;
  /** True once someone pressed Done - the date is kept but off the lists. */
  done: boolean;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [date, setDate] = useState(on ?? "");
  const [text, setText] = useState(note ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(body: Record<string, unknown>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/conversations/${conversationId}/follow-up`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        setError(data?.error ?? "Couldn't save. Try again.");
        return;
      }
      setEditing(false);
      router.refresh();
    } catch {
      setError("Couldn't save. Check your connection.");
    } finally {
      setBusy(false);
    }
  }

  if (editing) {
    return (
      <form
        className="mt-2 flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void send({ action: "set", on: date, note: text });
        }}
      >
        <label className="flex flex-col gap-1 text-[11px] font-semibold uppercase tracking-wide text-ss-muted">
          Follow up on
          <input
            id={`fu-date-${conversationId}`}
            type="date"
            required
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="rounded-ctl border border-ss-line bg-ss-surface px-2.5 py-1.5 text-[13px] font-normal normal-case tracking-normal text-ss-ink"
          />
        </label>
        <label className="flex min-w-[12rem] flex-1 flex-col gap-1 text-[11px] font-semibold uppercase tracking-wide text-ss-muted">
          Why (optional)
          <input
            id={`fu-note-${conversationId}`}
            type="text"
            maxLength={80}
            placeholder="payday, retirement deposit…"
            value={text}
            onChange={(e) => setText(e.target.value)}
            className="rounded-ctl border border-ss-line bg-ss-surface px-2.5 py-1.5 text-[13px] font-normal normal-case tracking-normal text-ss-ink"
          />
        </label>
        <SsButton type="submit" size="sm" disabled={busy || !date}>
          {busy ? "Saving…" : "Save"}
        </SsButton>
        <SsButton type="button" size="sm" variant="ghost" onClick={() => setEditing(false)} disabled={busy}>
          Cancel
        </SsButton>
        {error ? <p className="w-full text-[11.5px] text-ss-rose-ink">{error}</p> : null}
      </form>
    );
  }

  if (!on) {
    return (
      <div className="mt-2">
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="inline-flex items-center gap-1.5 rounded-ctl px-1 py-0.5 text-[12px] font-semibold text-ss-indigo-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ss-indigo"
        >
          <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
          Add follow-up date
        </button>
      </div>
    );
  }

  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px]">
      <CalendarClock className="h-3.5 w-3.5 text-ss-indigo-600" aria-hidden="true" />
      <span className={done ? "text-ss-muted line-through" : "font-semibold text-ss-ink"}>
        Follow up {followUpDateLabel(on)}
        {note ? ` · ${note}` : ""}
      </span>
      {done ? <span className="text-ss-muted">done</span> : null}
      <span className="flex items-center gap-1">
        {!done ? (
          <SsButton type="button" size="sm" variant="ghost" onClick={() => send({ action: "done" })} disabled={busy}>
            <Check className="h-3.5 w-3.5" aria-hidden="true" /> Done
          </SsButton>
        ) : null}
        <SsButton type="button" size="sm" variant="ghost" onClick={() => setEditing(true)} disabled={busy}>
          <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Change
        </SsButton>
        <SsButton
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => send({ action: "clear" })}
          disabled={busy}
          aria-label="Remove the follow-up date"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" /> Remove
        </SsButton>
      </span>
      {error ? <p className="w-full text-[11.5px] text-ss-rose-ink">{error}</p> : null}
    </div>
  );
}
