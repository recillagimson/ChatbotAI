import { NextResponse, type NextRequest } from "next/server";
import { bearerClient } from "@/lib/supabase/bearer";
import { syncNoFollowupFlag } from "@/lib/followup-flag";

export const runtime = "nodejs";

/**
 * The iOS app's twin of /api/conversations/[id]/followup-flag. After the app
 * pauses, resumes or un-mutes a thread (its own RLS write), it posts here so the
 * ManyChat `ss_no_followup` tag follows, exactly as the website does. Auth is the
 * app's Supabase access token (Bearer), not a cookie. Best-effort: the sync reads
 * DB truth and never throws.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  const auth = await bearerClient(request);
  if (!auth) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const { data: convo, error } = await auth.supabase
    .from("conversations")
    .select("id")
    .eq("id", id)
    .eq("user_id", auth.userId)
    .single();
  if (error || !convo) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }

  await syncNoFollowupFlag(auth.supabase, id);
  return NextResponse.json({ ok: true });
}
