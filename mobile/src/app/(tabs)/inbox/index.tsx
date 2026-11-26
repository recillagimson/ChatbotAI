import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { ConversationRow } from '@/components/conversation-row';
import { ScreenMessage } from '@/components/ui';
import { Radius, useTheme } from '@/constants/theme';
import { CONVERSATION_COLUMNS, loadPreviews, type ConversationRow as Row } from '@/lib/conversations';
import { useUserId } from '@/lib/session';
import { supabase } from '@/lib/supabase';

const PAGE = 30;
const POLL_MS = 20_000;

type Filter = 'all' | 'unread' | 'needs_human' | 'paused';
const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'unread', label: 'Unread' },
  { key: 'needs_human', label: 'Needs attention' },
  { key: 'paused', label: 'AI paused' },
];

async function fetchPage(userId: string, filter: Filter, search: string, offset: number) {
  let q = supabase.from('conversations').select(CONVERSATION_COLUMNS).eq('user_id', userId);
  if (filter === 'unread') q = q.gt('unread_count', 0);
  if (filter === 'needs_human') q = q.eq('tag', 'needs_human');
  if (filter === 'paused') q = q.eq('status', 'ai_paused');
  // `%`, `,` and parens are PostgREST separators inside .or(): strip them so a
  // search can't break out of its pattern (same rule as the website inbox).
  const term = search.trim().replace(/[%,()]/g, ' ');
  if (term.length >= 2) q = q.or(`contact_name.ilike.%${term}%,contact_username.ilike.%${term}%`);
  const { data, error } = await q
    .order('last_message_at', { ascending: false })
    .range(offset, offset + PAGE - 1);
  if (error) throw error;
  return (data ?? []) as unknown as Row[];
}

export default function InboxScreen() {
  const t = useTheme();
  const userId = useUserId();
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [previews, setPreviews] = useState<Map<string, string>>(new Map());
  const [error, setError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const loadingMore = useRef(false);
  // Drops a response that lands after the filter or search changed.
  const requestId = useRef(0);

  /** Reload from the top, keeping as many rows as are already on screen. */
  const reload = useCallback(
    async (keep = PAGE) => {
      const id = ++requestId.current;
      try {
        const page = await fetchPage(userId, filter, search, 0);
        const extra = keep > PAGE ? await fetchPage(userId, filter, search, PAGE).catch(() => []) : [];
        const all = [...page, ...extra];
        const p = await loadPreviews(all.map((c) => c.id));
        if (id !== requestId.current) return;
        setRows(all);
        setPreviews(p);
        setHasMore(page.length === PAGE);
        setError(false);
      } catch {
        if (id === requestId.current) setError(true);
      }
    },
    [userId, filter, search],
  );

  // Refetch when the filter changes, and shortly after typing stops.
  useEffect(() => {
    const timer = setTimeout(() => reload(), search ? 300 : 0);
    return () => clearTimeout(timer);
  }, [reload, search]);

  // While the inbox is on screen, refresh it every 20 seconds (and on return
  // from a thread, so a pause or a read shows straight away).
  const rowCount = useRef(0);
  useEffect(() => {
    rowCount.current = rows?.length ?? 0;
  }, [rows]);
  useFocusEffect(
    useCallback(() => {
      if (rowCount.current) reload(rowCount.current);
      const timer = setInterval(() => reload(rowCount.current), POLL_MS);
      return () => clearInterval(timer);
    }, [reload]),
  );

  async function refresh() {
    setRefreshing(true);
    await reload();
    setRefreshing(false);
  }

  async function loadMore() {
    if (!rows || !hasMore || loadingMore.current) return;
    loadingMore.current = true;
    const id = requestId.current;
    try {
      const page = await fetchPage(userId, filter, search, rows.length);
      const p = await loadPreviews(page.map((c) => c.id));
      if (id !== requestId.current) return;
      setRows((r) => [...(r ?? []), ...page.filter((c) => !(r ?? []).some((x) => x.id === c.id))]);
      setPreviews((old) => new Map([...old, ...p]));
      setHasMore(page.length === PAGE);
    } catch {
      // The next scroll tries again.
    } finally {
      loadingMore.current = false;
    }
  }

  const header = (
    <View style={styles.header}>
      <TextInput
        value={search}
        onChangeText={setSearch}
        placeholder="Search by name or @handle"
        placeholderTextColor={t.muted}
        autoCapitalize="none"
        autoCorrect={false}
        clearButtonMode="while-editing"
        returnKeyType="search"
        style={[styles.search, { backgroundColor: t.neutralSoft, color: t.text }]}
      />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
        {FILTERS.map((f) => {
          const on = f.key === filter;
          return (
            <Pressable
              key={f.key}
              onPress={() => setFilter(f.key)}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              style={[
                styles.filter,
                { backgroundColor: on ? t.primary : t.card, borderColor: on ? t.primary : t.border },
              ]}>
              <Text style={{ color: on ? t.primaryText : t.text, fontWeight: '600', fontSize: 14 }}>{f.label}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );

  return (
    <FlatList
      contentInsetAdjustmentBehavior="automatic"
      style={{ backgroundColor: t.background }}
      data={rows ?? []}
      keyExtractor={(c) => c.id}
      ListHeaderComponent={header}
      renderItem={({ item }) => (
        <ConversationRow
          conversation={item}
          preview={previews.get(item.id)}
          onPress={() => router.push(`/inbox/${item.id}`)}
        />
      )}
      ItemSeparatorComponent={() => <View style={[styles.divider, { backgroundColor: t.border }]} />}
      ListEmptyComponent={
        rows === null ? (
          error ? (
            <ScreenMessage
              title="Couldn't load your inbox"
              body="Check your connection and try again."
              action={{ label: 'Try again', onPress: () => reload() }}
            />
          ) : (
            <ScreenMessage loading />
          )
        ) : (
          <ScreenMessage
            title={search ? 'No matches' : filter === 'all' ? 'No conversations yet' : 'Nothing here'}
            body={
              search
                ? 'No conversation matches that name or handle.'
                : filter === 'all'
                  ? 'When leads message your chatbot, their conversations show up here.'
                  : 'No conversations match this filter right now.'
            }
          />
        )
      }
      onEndReached={loadMore}
      onEndReachedThreshold={0.5}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
      keyboardDismissMode="on-drag"
    />
  );
}

const styles = StyleSheet.create({
  header: { paddingTop: 4, paddingBottom: 8, gap: 10 },
  search: { marginHorizontal: 16, minHeight: 40, borderRadius: Radius.md, paddingHorizontal: 12, fontSize: 16 },
  filters: { paddingHorizontal: 16, gap: 8 },
  filter: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: Radius.pill, borderWidth: 1 },
  divider: { height: StyleSheet.hairlineWidth, marginLeft: 72 },
});
