import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import { ConversationRow } from '@/components/conversation-row';
import { Card, ScreenMessage, SectionTitle } from '@/components/ui';
import { useTheme } from '@/constants/theme';
import { CONVERSATION_COLUMNS, loadPreviews, type ConversationRow as Row } from '@/lib/conversations';
import { longDate } from '@/lib/format';
import { useUserId } from '@/lib/session';
import { supabase } from '@/lib/supabase';

interface Bot {
  id: string;
  name: string;
  is_active: boolean;
  instagram_username: string | null;
}

interface DashboardData {
  bots: Bot[];
  needsCount: number;
  pausedCount: number;
  unreadCount: number;
  repliesThisMonth: number;
  attention: Row[];
  previews: Map<string, string>;
}

async function loadDashboard(userId: string): Promise<DashboardData> {
  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);

  // Every query names the user: a SpeedSettr team account can read other
  // workspaces, and the app must only ever show the signed-in client's own.
  const [bots, needs, paused, unread, replies, attention] = await Promise.all([
    supabase
      .from('chatbots')
      .select('id, name, is_active, instagram_username')
      .eq('user_id', userId)
      .order('created_at', { ascending: true }),
    supabase
      .from('conversations')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('tag', 'needs_human'),
    supabase
      .from('conversations')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('status', 'ai_paused'),
    supabase
      .from('conversations')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .gt('unread_count', 0),
    supabase
      .from('usage_log')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('event_type', 'ai_reply')
      .gte('created_at', monthStart.toISOString()),
    supabase
      .from('conversations')
      .select(CONVERSATION_COLUMNS)
      .eq('user_id', userId)
      .eq('tag', 'needs_human')
      .order('last_message_at', { ascending: false })
      .limit(5),
  ]);

  const failed = [bots, needs, paused, unread, replies, attention].find((r) => r.error);
  if (failed?.error) throw failed.error;

  const attentionRows = (attention.data ?? []) as unknown as Row[];
  return {
    bots: (bots.data ?? []) as Bot[],
    needsCount: needs.count ?? 0,
    pausedCount: paused.count ?? 0,
    unreadCount: unread.count ?? 0,
    repliesThisMonth: replies.count ?? 0,
    attention: attentionRows,
    previews: await loadPreviews(attentionRows.map((c) => c.id)),
  };
}

export default function DashboardScreen() {
  const t = useTheme();
  const userId = useUserId();
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await loadDashboard(userId));
      setError(false);
    } catch {
      setError(true);
    }
  }, [userId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  async function refresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

  function confirmSignOut() {
    Alert.alert('Sign out?', 'You can sign back in any time with your email and password.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => supabase.auth.signOut() },
    ]);
  }

  async function writeActive(bot: Bot, next: boolean) {
    setData((d) => d && { ...d, bots: d.bots.map((b) => (b.id === bot.id ? { ...b, is_active: next } : b)) });
    const { error: err } = await supabase.from('chatbots').update({ is_active: next }).eq('id', bot.id);
    if (err) {
      setData((d) => d && { ...d, bots: d.bots.map((b) => (b.id === bot.id ? { ...b, is_active: !next } : b)) });
      Alert.alert("Couldn't save", 'The change did not go through. Check your connection and try again.');
    }
  }

  function toggleBot(bot: Bot, next: boolean) {
    if (next) {
      writeActive(bot, true);
      return;
    }
    Alert.alert(
      `Turn off ${bot.name}?`,
      'It stops replying to everyone on every conversation until you turn it back on.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Turn off', style: 'destructive', onPress: () => writeActive(bot, false) },
      ],
    );
  }

  const header = (
    <Stack.Screen
      options={{
        headerRight: () => (
          <Pressable onPress={confirmSignOut} hitSlop={10} accessibilityRole="button">
            <Text style={{ color: t.primary, fontSize: 16 }}>Sign out</Text>
          </Pressable>
        ),
      }}
    />
  );

  if (!data) {
    return (
      <>
        {header}
        {error ? (
          <ScreenMessage
            title="Couldn't load your dashboard"
            body="Check your connection and try again."
            action={{ label: 'Try again', onPress: load }}
          />
        ) : (
          <ScreenMessage loading />
        )}
      </>
    );
  }

  const stats: { label: string; value: number; tone?: 'danger' }[] = [
    { label: 'Needs attention', value: data.needsCount, tone: data.needsCount > 0 ? 'danger' : undefined },
    { label: 'Unread chats', value: data.unreadCount },
    { label: 'AI paused', value: data.pausedCount },
    { label: 'AI replies this month', value: data.repliesThisMonth },
  ];

  return (
    <>
      {header}
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        style={{ backgroundColor: t.background }}
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}>
        <Text style={[styles.date, { color: t.muted }]}>{longDate()}</Text>

        <View style={styles.grid}>
          {stats.map((s) => (
            <Card key={s.label} style={styles.stat}>
              <Text style={[styles.statValue, { color: s.tone === 'danger' ? t.danger : t.text }]}>
                {s.value.toLocaleString()}
              </Text>
              <Text style={[styles.statLabel, { color: t.muted }]}>{s.label}</Text>
            </Card>
          ))}
        </View>

        <SectionTitle>Needs attention</SectionTitle>
        {data.attention.length === 0 ? (
          <Card>
            <Text style={{ color: t.muted, fontSize: 15 }}>Nothing flagged right now.</Text>
          </Card>
        ) : (
          <View style={[styles.list, { borderColor: t.border }]}>
            {data.attention.map((c, i) => (
              <View key={c.id}>
                {i > 0 ? <View style={[styles.divider, { backgroundColor: t.border }]} /> : null}
                <ConversationRow
                  conversation={c}
                  preview={data.previews.get(c.id)}
                  onPress={() => router.push(`/inbox/${c.id}`)}
                />
              </View>
            ))}
          </View>
        )}

        <SectionTitle>Your chatbots</SectionTitle>
        {data.bots.length === 0 ? (
          <Card>
            <Text style={{ color: t.muted, fontSize: 15 }}>
              No chatbots yet. Set one up on speedsettr.com and it will show here.
            </Text>
          </Card>
        ) : (
          <View style={{ gap: 10 }}>
            {data.bots.map((bot) => (
              <Card key={bot.id} style={styles.botCard}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text numberOfLines={1} style={[styles.botName, { color: t.text }]}>
                    {bot.name}
                  </Text>
                  <Text style={[styles.botMeta, { color: bot.is_active ? t.success : t.muted }]}>
                    {bot.is_active ? 'Replying to messages' : 'Off: not replying'}
                    {bot.instagram_username ? `  ·  @${bot.instagram_username.replace(/^@/, '')}` : ''}
                  </Text>
                </View>
                <Switch
                  value={bot.is_active}
                  onValueChange={(v) => toggleBot(bot, v)}
                  trackColor={{ true: t.primary }}
                  accessibilityLabel={`${bot.name} replies`}
                />
              </Card>
            ))}
          </View>
        )}
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 48 },
  date: { fontSize: 15, marginBottom: 12, marginHorizontal: 4 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  stat: { flexBasis: '47%', flexGrow: 1, paddingVertical: 14 },
  statValue: { fontSize: 28, fontWeight: '800', letterSpacing: -0.5 },
  statLabel: { fontSize: 13, marginTop: 2 },
  list: { borderRadius: 16, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth },
  divider: { height: StyleSheet.hairlineWidth, marginLeft: 72 },
  botCard: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  botName: { fontSize: 16, fontWeight: '700' },
  botMeta: { fontSize: 13, marginTop: 3 },
});
