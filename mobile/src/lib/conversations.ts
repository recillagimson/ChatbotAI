import { supabase } from '@/lib/supabase';

/** The conversation columns the app reads (never `*`: the row carries large AI memory blobs). */
export const CONVERSATION_COLUMNS =
  'id, chatbot_id, contact_name, contact_username, platform, last_message_at, unread_count, status, tag, user_muted_at, bot_off_at, confirmed_at, created_at, chatbots(name)';

export interface ConversationRow {
  id: string;
  chatbot_id: string;
  contact_name: string | null;
  contact_username: string | null;
  platform: string | null;
  last_message_at: string;
  unread_count: number;
  status: 'active' | 'ai_paused' | 'closed';
  tag: string | null;
  user_muted_at: string | null;
  bot_off_at: string | null;
  confirmed_at: string | null;
  created_at: string;
  chatbots: { name: string } | { name: string }[] | null;
}

export interface MessageRow {
  id: string;
  role: 'user' | 'assistant' | 'human_agent';
  content: string | null;
  media_url: string | null;
  media_type: string | null;
  created_at: string;
}

export function botName(c: Pick<ConversationRow, 'chatbots'>): string | null {
  const rel = Array.isArray(c.chatbots) ? c.chatbots[0] : c.chatbots;
  return rel?.name ?? null;
}

/**
 * Why the AI is or isn't replying on this thread, in the owner's words. Order
 * matches the webhook's gates: a human takeover wins, then the lead's own
 * opt-out, then the ManyChat BOT_OFF tag.
 */
export function aiState(c: Pick<ConversationRow, 'status' | 'user_muted_at' | 'bot_off_at'>):
  | 'paused'
  | 'muted'
  | 'bot_off'
  | 'on' {
  if (c.status === 'ai_paused') return 'paused';
  if (c.user_muted_at) return 'muted';
  if (c.bot_off_at) return 'bot_off';
  return 'on';
}

/**
 * Keep ManyChat's "stop follow-up" tag in step after a pause, resume or
 * un-mute, the same call the website makes. Best-effort: a failure here never
 * undoes the change the owner just made.
 */
export async function syncFollowupFlag(conversationId: string): Promise<void> {
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    const api = process.env.EXPO_PUBLIC_API_URL;
    if (!token || !api) return;
    await fetch(`${api}/api/mobile/conversations/${conversationId}/followup-flag`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    // Best-effort, as on the website.
  }
}

/** Pause the AI on one thread (a person takes over) or hand it back. */
export async function setPaused(conversationId: string, paused: boolean) {
  const { error } = await supabase
    .from('conversations')
    .update({ status: paused ? 'ai_paused' : 'active' })
    .eq('id', conversationId);
  if (!error) void syncFollowupFlag(conversationId);
  return error;
}

/** Clear a lead's own "stopmessage" opt-out, so the AI answers them again. */
export async function unmute(conversationId: string) {
  const { error } = await supabase
    .from('conversations')
    .update({ user_muted_at: null, reply_claimed_for: null })
    .eq('id', conversationId);
  if (!error) void syncFollowupFlag(conversationId);
  return error;
}

/** Latest message text per thread, for the inbox row preview. */
export async function loadPreviews(ids: string[]): Promise<Map<string, string>> {
  const previews = new Map<string, string>();
  if (!ids.length) return previews;
  const { data } = await supabase
    .from('messages')
    .select('conversation_id, content, media_url, role, created_at')
    .in('conversation_id', ids)
    .order('created_at', { ascending: false })
    .limit(Math.min(ids.length * 6, 300));
  for (const m of data ?? []) {
    if (previews.has(m.conversation_id)) continue;
    const text = (m.content ?? '').trim();
    const body = text && text !== '(media message)' ? text : m.media_url ? 'Sent an attachment' : '';
    if (!body) continue;
    const who = m.role === 'user' ? '' : m.role === 'human_agent' ? 'You: ' : 'AI: ';
    previews.set(m.conversation_id, who + body.replace(/\s+/g, ' '));
  }
  return previews;
}
