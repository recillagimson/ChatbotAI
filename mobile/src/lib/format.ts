/**
 * Display helpers. The name/tag rules mirror the website (lib/contact.ts,
 * lib/conversation-tags.ts, lib/platforms.ts) so a thread reads the same in
 * both places.
 */

/** Names ManyChat failed to fill arrive as a literal "{{first_name}}". */
function cleanContactField(v?: string | null): string | null {
  const t = (v ?? '').trim();
  if (!t || /\{\{.*\}\}/.test(t)) return null;
  return t;
}

export function contactName(name?: string | null, username?: string | null): string {
  return cleanContactField(name) ?? cleanContactField(username) ?? 'Unknown contact';
}

export function contactHandle(username?: string | null): string | null {
  return cleanContactField(username);
}

export function initials(name: string): string {
  const parts = name.replace(/^@/, '').split(/\s+/).filter(Boolean);
  const letters = parts.length > 1 ? parts[0][0] + parts[1][0] : (parts[0] ?? '?').slice(0, 2);
  return letters.toUpperCase();
}

export const TAG_LABEL: Record<string, string> = {
  lead: 'Lead',
  wants_call: 'Wants a call',
  starting_later: 'Starting later',
  needs_human: 'Needs attention',
  subscribed: 'Subscribed',
  disqualified: 'Disqualified',
  bot: 'Bot / Spam',
};

export const PLATFORM_LABEL: Record<string, string> = {
  instagram: 'Instagram',
  messenger: 'Messenger',
  whatsapp: 'WhatsApp',
  telegram: 'Telegram',
  tiktok: 'TikTok',
};

export function platformLabel(p?: string | null): string {
  return PLATFORM_LABEL[p ?? 'instagram'] ?? 'Instagram';
}

/** "now", "5m", "3h", "Yesterday", "Oct 12". */
export function timeAgo(iso: string): string {
  const then = new Date(iso);
  const secs = Math.max(0, (Date.now() - then.getTime()) / 1000);
  if (secs < 60) return 'now';
  if (secs < 3600) return `${Math.floor(secs / 60)}m`;
  const today = new Date();
  if (then.toDateString() === today.toDateString()) return `${Math.floor(secs / 3600)}h`;
  const yesterday = new Date(today.getTime() - 86_400_000);
  if (then.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return then.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function clockTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

export function dayLabel(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return 'Today';
  const yesterday = new Date(now.getTime() - 86_400_000);
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

export function longDate(): string {
  return new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
}
