import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Avatar, Chip } from '@/components/ui';
import { useTheme } from '@/constants/theme';
import { aiState, botName, type ConversationRow as Row } from '@/lib/conversations';
import { contactName, platformLabel, TAG_LABEL, timeAgo } from '@/lib/format';

export function ConversationRow({
  conversation: c,
  preview,
  onPress,
}: {
  conversation: Row;
  preview?: string;
  onPress: () => void;
}) {
  const t = useTheme();
  const name = contactName(c.contact_name, c.contact_username);
  const urgent = c.tag === 'needs_human';
  const unread = c.unread_count > 0;
  const state = aiState(c);
  const meta = [botName(c), platformLabel(c.platform)].filter(Boolean).join(' · ');

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${name}${unread ? `, ${c.unread_count} unread` : ''}`}
      style={({ pressed }) => [styles.row, { backgroundColor: pressed ? t.neutralSoft : t.card }]}
    >
      <Avatar name={name} urgent={urgent} />
      <View style={styles.body}>
        <View style={styles.top}>
          <Text numberOfLines={1} style={[styles.name, { color: t.text, fontWeight: unread ? '700' : '600' }]}>
            {name}
          </Text>
          <Text style={[styles.time, { color: unread ? t.primary : t.muted }]}>{timeAgo(c.last_message_at)}</Text>
        </View>
        <Text numberOfLines={1} style={[styles.meta, { color: t.muted }]}>
          {meta}
        </Text>
        {preview ? (
          <Text numberOfLines={2} style={[styles.preview, { color: unread ? t.text : t.muted }]}>
            {preview}
          </Text>
        ) : null}
        {state !== 'on' || (c.tag && c.tag !== 'lead') ? (
          <View style={styles.chips}>
            {state === 'paused' ? <Chip label="AI paused" tone="warning" /> : null}
            {state === 'muted' ? <Chip label="Muted by lead" tone="warning" /> : null}
            {state === 'bot_off' ? <Chip label="Bot off" tone="neutral" /> : null}
            {c.tag && c.tag !== 'lead' ? (
              <Chip
                label={TAG_LABEL[c.tag] ?? c.tag}
                tone={urgent ? 'danger' : c.tag === 'subscribed' ? 'success' : 'neutral'}
              />
            ) : null}
          </View>
        ) : null}
      </View>
      {unread ? (
        <View style={[styles.badge, { backgroundColor: t.primary }]}>
          <Text style={[styles.badgeText, { color: t.primaryText }]}>
            {c.unread_count > 99 ? '99+' : c.unread_count}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  body: { flex: 1, minWidth: 0, gap: 2 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { flex: 1, fontSize: 16 },
  time: { fontSize: 13 },
  meta: { fontSize: 12.5 },
  preview: { fontSize: 14, lineHeight: 19, marginTop: 2 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  badge: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
  },
  badgeText: { fontSize: 12, fontWeight: '700' },
});
