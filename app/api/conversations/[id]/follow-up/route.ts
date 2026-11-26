import { NextResponse, type NextRequest } from "next/server";
import { createClient, getCurrentUser } from "@/lib/supabase/server";
import { requireSuperadmin } from "@/lib/admin";
import { todayIso, validateManualFollowUp } from "@/lib/promised-followups";

export const runtime = "nodejs";

/**
 * Set, dismiss or clear a conversation's promised follow-up date
 * (lib/promised-followups.ts).
 *
 * Body: { action: "set", on: "YYYY-MM-DD", note?: string }
 *     | { action: "done" }   - followed up; hides it from the Follow-ups lists
 *     | { action: "clear" }  - remove the date entirely
 *
 * A client may change only their own conversations (impersonation-aware, so an
 * admin "viewing as" a client acts as that client). A superadmin on the admin
 * Follow-ups page acts on any tenant through the RLS overlay, so the owner filter
 * is skipped for them. A miss is a 404, never a silent no-op.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const [user, admin] = await Promise.all([getCurrentUser(), requireSuperadmin()]);
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  let body: { action?: unknown; on?: unknown; note?: unknown };
  try {
    body = (await request.json()) ?? {};
  } catch {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }

  let patch: Record<string, unknown>;
  if (body.action === "done") {
    patch = { follow_up_done_at: new Date().toISOString() };
  } else if (body.action === "clear") {
    patch = { follow_up_on: null, follow_up_note: null, follow_up_done_at: null };
  } else if (body.action === "set") {
    const v = validateManualFollowUp({ on: body.on, note: body.note }, todayIso());
    if (!v.ok) return NextResponse.json({ error: v.error }, { status: 400 });
    patch = { ...v.patch };
  } else {
    return NextResponse.json({ error: "unknown action" }, { status: 400 });
  }

  const supabase = await createClient();
  let q = supabase.from("conversations").update(patch).eq("id", id);
  if (!admin) q = q.eq("user_id", user.id);
  const { data, error } = await q.select("id").maybeSingle();
  if (error?.code === "42703") {
    return NextResponse.json(
      { error: "Follow-up dates aren't switched on yet. Apply the 2026-10-20 migration." },
      { status: 503 }
    );
  }
  if (error || !data) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
