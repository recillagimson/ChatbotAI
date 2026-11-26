"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { SsButton } from "@/components/ss/controls";

/**
 * "Done" on a promised follow-up: you've reached out, so it leaves the list.
 * The same date is never re-added by the bot; a different date the lead names
 * later brings it back.
 */
export function PromisedFollowupDone({ conversationId, name }: { conversationId: string; name: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function markDone() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/conversations/${conversationId}/follow-up`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "done" }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        setError(data?.error ?? "Couldn't mark this done. Try again.");
        setBusy(false);
        return;
      }
      router.refresh();
    } catch {
      setError("Couldn't mark this done. Check your connection.");
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <SsButton
        type="button"
        variant="outline"
        size="sm"
        onClick={markDone}
        disabled={busy}
        aria-label={`Mark the follow-up with ${name} done`}
      >
        <Check className="h-3.5 w-3.5" aria-hidden="true" />
        {busy ? "Saving…" : "Done"}
      </SsButton>
      {error ? <p className="max-w-[16rem] text-right text-[11px] text-ss-rose-ink">{error}</p> : null}
    </div>
  );
}
