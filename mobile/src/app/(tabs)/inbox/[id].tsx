import { Image } from 'expo-image';
import { Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, FlatList, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Chip, ScreenMessage } from '@/components/ui';
import { Radius, useTheme } from '@/constants/theme';
import {
  aiState,
  botName,
  CONVERSATION_COLUMNS,
  setPaused,
  unmute,
  type ConversationRow,
  type MessageRow,
} from '@/lib/conversations';
import { clockTime, contactHandle, contactName, dayLabel, platformLabel, TAG_LABEL } from '@/lib/format';
import { useUserId } from '@/lib/session';
import { supabase } from '@/lib/supabase';

const POLL_MS = 10_000;
const MESSAGE_LIMIT = 300;
const UPLOAD_BUCKET = 'request-uploads';

interface Thread {
  conversation: ConversationRow;
  /** Newest first, for the inverted list. */
  messages: MessageRow[];
  mediaUrls: Map<string, string>;
}

async function loadThread(id: string, userId: string): Promise<Thread | null> {
  const { data: conversation, error } = await supabase
    .from('conversations')
    .select(CONVERSATION_COLUMNS)
    .eq('id', id)
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;
  if (!conversation) return null;

  const { data: messages, error: msgErr } = await supabase
    .from('messages')
    .select('id, role, content, media_url, media_type, created_at')
    .eq('conversation_id', id)
    .order('created_at', { ascending: false })
    .limit(MESSAGE_LIMIT);
  if (msgErr) throw msgErr;

  // Attachments live in a private bucket: sign each image for an hour.
  const mediaUrls = new Map<string, string>();
  await Promise.all(
    (messages ?? [])
      .filter((m) => m.media_url && (m.media_type ?? '').startsWith('image/'))
      .map(async (m) => {
        if (/^https?:\/\//.test(m.media_url!)) {
          mediaUrls.set(m.id, m.media_url!);
          return;
        }
        const { data } = await supabase.storage.from(UPLOAD_BUCKET).createSignedUrl(m.media_url!, 3600);
        if (data?.signedUrl) mediaUrls.set(m.id, data.signedUrl);
      }),
  );

  if ((conversation as unknown as ConversationRow).unread_count > 0) {
    await supabase.from('conversations').update({ unread_count: 0 }).eq('id', id);
  }

  return {
    conversation: conversation as unknown as ConversationRow,
    messages: (messages ?? []) as MessageRow[],
    mediaUrls,
  };
}

export default function ConversationScreen() {
  const t = useTheme();
  const userId = useUserId();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [thread, setThread] = useState<Thread | null | undefined>(undefined);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setThread(await loadThread(id, userId));
      setError(false);
    } catch {
      setError(true);
    }
  }, [id, userId]);

  // Load on open and refresh every 10 seconds while the thread is on screen.
  useFocusEffect(
    useCallback(() => {
      load();
      const timer = setInterval(load, POLL_MS);
      return () => clearInterval(timer);
    }, [load]),
  );

  if (thread === undefined) {
    return error ? (
      <ScreenMessage
        title="Couldn't load this conversation"
        body="Check your connection and try again."
        action={{ label: 'Try again', onPress: load }}
      />
    ) : (
      <ScreenMessage loading />
    );
  }
  if (thread === null) {
    return <ScreenMessage title="Conversation not found" body="It may have been reset or removed." />;
  }

  const c = thread.conversation;
  const name = contactName(c.contact_name, c.contact_username);
  const handle = contactHandle(c.contact_username);
  const state = aiState(c);
  const subtitle = [botName(c), platformLabel(c.platform)].filter(Boolean).join(' · ');

  async function changePaused(next: boolean) {
    setBusy(true);
    setThread((th) => th && { ...th, conversation: { ...th.conversation, status: next ? 'ai_paused' : 'active' } });
    const err = await setPaused(c.id, next);
    setBusy(false);
    if (err) {
      setThread((th) => th && { ...th, conversation: { ...th.conversation, status: c.status } });
      Alert.alert("Couldn't save", 'The change did not go through. Check your connection and try again.');
    }
  }

  async function clearMute() {
    setBusy(true);
    const err = await unmute(c.id);
    setBusy(false);
    if (err) {
      Alert.alert("Couldn't save", 'The change did not go through. Check your connection and try again.');
      return;
    }
    setThread((th) => th && { ...th, conversation: { ...th.conversation, user_muted_at: null } });
  }

  function confirmUnmute() {
    Alert.alert(
      'Turn the AI back on for this lead?',
      'This lead asked the AI to stop messaging them. Only turn it back on if they asked you to.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Turn back on', onPress: clearMute },
      ],
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: t.background }}>
      <Stack.Screen
        options={{
          headerTitle: () => (
            <View style={{ alignItems: 'center' }}>
              <Text numberOfLines={1} style={{ color: t.text, fontSize: 16, fontWeight: '700' }}>
                {name}
              </Text>
              <Text numberOfLines={1} style={{ color: t.muted, fontSize: 12 }}>
                {handle && handle !== name ? `@${handle.replace(/^@/, '')} · ` : ''}
                {subtitle}
              </Text>
            </View>
          ),
        }}
      />

      <FlatList
        inverted
        data={thread.messages}
        keyExtractor={(m) => m.id}
        contentContainerStyle={styles.messages}
        ListEmptyComponent={
          <View style={{ transform: [{ scaleY: -1 }] }}>
            <ScreenMessage title="No messages yet" body="Messages on this conversation show up here." />
          </View>
        }
        renderItem={({ item, index }) => {
          const older = thread.messages[index + 1];
          const newDay =
            !older || new Date(older.created_at).toDateString() !== new Date(item.created_at).toDateString();
          return (
            <View>
              {newDay ? <Text style={[styles.day, { color: t.muted }]}>{dayLabel(item.created_at)}</Text> : null}
              <Bubble message={item} imageUrl={thread.mediaUrls.get(item.id)} />
            </View>
          );
        }}
      />

      <SafeAreaView edges={['bottom']} style={[styles.bar, { backgroundColor: t.card, borderTopColor: t.border }]}>
        <View style={styles.barRow}>
          <View style={{ flex: 1, gap: 4 }}>
            <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
              {state === 'on' ? <Chip label="AI is replying" tone="success" /> : null}
              {state === 'paused' ? <Chip label="AI paused" tone="warning" /> : null}
              {state === 'muted' ? <Chip label="Muted by lead" tone="warning" /> : null}
              {state === 'bot_off' ? <Chip label="Bot off (ManyChat tag)" tone="neutral" /> : null}
              {c.tag && c.tag !== 'lead' ? (
                <Chip
                  label={TAG_LABEL[c.tag] ?? c.tag}
                  tone={c.tag === 'needs_human' ? 'danger' : c.tag === 'subscribed' ? 'success' : 'neutral'}
                />
              ) : null}
            </View>
            <Text style={{ color: t.muted, fontSize: 13, lineHeight: 18 }}>
              {state === 'paused'
                ? "You've taken over. The AI won't reply to this lead until you resume it."
                : state === 'muted'
                  ? 'The lead texted a stop word, so the AI is holding off.'
                  : state === 'bot_off'
                    ? 'A BOT_OFF tag in ManyChat is keeping the AI quiet here.'
                    : 'Pause to take over this conversation yourself.'}
            </Text>
          </View>
        </View>
        <View style={{ gap: 8 }}>
          {state === 'paused' ? (
            <Button label="Resume AI" onPress={() => changePaused(false)} loading={busy} />
          ) : (
            <Button label="Pause AI for this lead" variant="outline" onPress={() => changePaused(true)} loading={busy} />
          )}
          {c.user_muted_at && state !== 'paused' ? (
            <Button label="Un-mute (re-enable AI)" variant="outline" onPress={confirmUnmute} disabled={busy} />
          ) : null}
        </View>
      </SafeAreaView>
    </View>
  );
}

function Bubble({ message: m, imageUrl }: { message: MessageRow; imageUrl?: string }) {
  const t = useTheme();
  const fromLead = m.role === 'user';
  const fromYou = m.role === 'human_agent';
  const bg = fromLead ? t.bubbleLead : fromYou ? t.bubbleHuman : t.bubbleBot;
  const fg = fromLead ? t.bubbleLeadText : fromYou ? t.bubbleHumanText : t.bubbleBotText;
  const text = m.content && m.content !== '(media message)' ? m.content : '';
  const attachmentOnly = !!m.media_url && !imageUrl;

  return (
    <View style={[styles.bubbleWrap, { alignItems: fromLead ? 'flex-start' : 'flex-end' }]}>
      <View
        style={[
          styles.bubble,
          {
            backgroundColor: bg,
            borderColor: fromLead ? t.border : bg,
            borderBottomLeftRadius: fromLead ? 4 : Radius.lg,
            borderBottomRightRadius: fromLead ? Radius.lg : 4,
          },
        ]}>
        {imageUrl ? (
          <Image source={{ uri: imageUrl }} style={styles.image} contentFit="cover" accessibilityLabel="Attachment" />
        ) : null}
        {attachmentOnly ? <Text style={{ color: fg, fontStyle: 'italic', fontSize: 15 }}>Attachment</Text> : null}
        {text ? <Text style={{ color: fg, fontSize: 15.5, lineHeight: 21 }}>{text}</Text> : null}
      </View>
      <Text style={[styles.meta, { color: t.muted }]}>
        {fromLead ? '' : fromYou ? 'You · ' : 'AI · '}
        {clockTime(m.created_at)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  messages: { paddingHorizontal: 12, paddingVertical: 16, gap: 4 },
  day: { textAlign: 'center', fontSize: 12, fontWeight: '600', marginVertical: 12 },
  bubbleWrap: { marginVertical: 3 },
  bubble: {
    maxWidth: '82%',
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 6,
  },
  image: { width: 220, height: 220, borderRadius: 10 },
  meta: { fontSize: 11, marginTop: 3, marginHorizontal: 6 },
  bar: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8, gap: 12 },
  barRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
});
