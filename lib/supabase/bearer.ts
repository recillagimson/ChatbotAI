import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import type { NextRequest } from "next/server";

/**
 * A Supabase client acting as the user who sent `Authorization: Bearer <jwt>`.
 *
 * The iOS app has no cookies: it signs in with Supabase directly and sends its
 * access token on each request to /api/mobile/*. Every query on this client runs
 * as that user, so RLS scopes it exactly like the website's cookie client. The
 * token is verified with getClaims() before the client is handed out; an
 * invalid or expired token returns null.
 *
 * No impersonation here: "view as client" is a website-only admin tool.
 */
export async function bearerClient(request: NextRequest) {
  const header = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match) return null;
  const token = match[1].trim();

  const supabase = createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    },
  );

  const { data, error } = await supabase.auth.getClaims(token);
  const sub = data?.claims?.sub;
  if (error || typeof sub !== "string") return null;

  return { supabase, userId: sub };
}
