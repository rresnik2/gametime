import Ionicons from '@expo/vector-icons/Ionicons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { LivePill } from '@/components/ui/live-pill';
import { useAuth } from '@/features/auth/session';
import { ChatPanel, type ChatPanelHandle } from '@/features/chat/chat-panel';
import { useChat } from '@/features/chat/use-chat';
import { MiniProfileSheet } from '@/features/profile/mini-profile-sheet';
import type { ChatMessage } from '@/features/chat/chat-list';
import { onBlockChange } from '@/features/safety/api';
import { useSafety } from '@/features/safety/safety-provider';
import { useReactions } from '@/features/reactions/use-reactions';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { colors, minTouchTarget, radius, sidebarBreakpoint, spacing } from '@/theme/tokens';

import { fetchFeedRow } from './api';
import { EndCard, NobodyLive } from './cold-start';
import { focusCard, useFeedControls, type FeedStep, type Shortcut } from './feed-controls';
import type { FeedItem, FeedMode } from './feed-list';
import { toggleFollow } from './follow';
import { createFirstFrameTimer, summarize } from './first-frame-timer';
import { stageFits } from './stage-layout';
import { StreamCard } from './stream-card';
import { useFeed } from './use-feed';
import { usePlaybackAllowed } from './use-playback-allowed';
import { useUsuallyLive, type UsuallyLiveRow } from './usually-live';
import { useViewerHeartbeat } from './viewer-heartbeat';

// Dev only (P2-VID-02, #25): time from a swipe settling to the new card's video playing. Logged as
// "[feed] first frame N ms" and readable as `globalThis.__feedFirstFrame.summary()`. One timer for
// every feed: only one card plays at a time.
const firstFrame = __DEV__ ? createFirstFrameTimer(() => performance.now()) : undefined;
if (firstFrame) {
  (globalThis as { __feedFirstFrame?: unknown }).__feedFirstFrame = {
    samples: firstFrame.samples,
    reset: firstFrame.reset,
    summary: () => summarize(firstFrame.samples()),
  };
}

const HINT_KEY = 'gametime.swipeHintSeen';

/** From this window width chat is a column beside the stream instead of an overlay (web, tablets). */
export const CHAT_DOCK_MIN_WIDTH = 1024;
/** The docked chat column's width. */
const CHAT_DOCK_WIDTH = 360;

/** The one game a feed is filtered to. */
export type FeedGame = { id: string; name: string; slug: string };

/**
 * The Live tab (P2-APP-04): a full-screen, vertically paging feed of live streams. Only the
 * visible card plays; its neighbours mount their players paused so the next swipe starts fast,
 * and everything further away has no player at all (P2-VID-02).
 *
 * With a `game`, the same feed over that game's page (P3-APP-09, D4): only its streams, a way back
 * in place of the Following / For You toggle, and an end card after the last one.
 */
export function LiveFeed({ game }: { game?: FeedGame } = {}) {
  const { session } = useAuth();
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const playbackAllowed = usePlaybackAllowed();
  const [mode, setMode] = useState<FeedMode>('for_you');
  const gameId = game?.id;
  const feed = useFeed(mode, playbackAllowed, gameId);
  const { items, pruneEnded, setFollowed, markEnded, showStream } = feed;
  // `/?stream=<id>` (a profile's LIVE badge or "Watch live") opens the feed at that stream.
  const { stream: streamParam } = useLocalSearchParams<{ stream?: string }>();
  // The streamer whose mini-profile (W4) is open over the feed.
  const [sheetFor, setSheetFor] = useState<string | null>(null);
  const [height, setHeight] = useState(0);
  // The card on screen, remembered with the load it belongs to: after a full reload (log in or
  // out, retry) the new list starts at the top, so an older choice no longer applies.
  const [selected, setSelected] = useState<{ id: string; listKey: number } | undefined>(undefined);
  const activeId = selected?.listKey === feed.listKey ? selected.id : undefined;
  const { listKey } = feed;
  const setActiveId = useCallback(
    (id: string | undefined) => setSelected(id ? { id, listKey } : undefined),
    [listKey],
  );
  const [muted, setMuted] = useState(true);
  const [hint, setHint] = useState(false);
  const [onEndCard, setOnEndCard] = useState(false);
  const listRef = useRef<FlatList<FeedItem>>(null);

  const found = items.findIndex((i) => i.stream_id === activeId);
  const activeIndex = found === -1 ? 0 : found;
  const active = onEndCard ? undefined : items[activeIndex];
  // Chat for the card on screen (P3-APP-05): one Realtime channel, closed while the tab is away.
  const { width } = useWindowDimensions();
  const chatDocked = width >= CHAT_DOCK_MIN_WIDTH;
  const wide = width >= sidebarBreakpoint;
  // The desktop layout (hi-fi X1), when the feed's column has room for it beside chat.
  const [column, setColumn] = useState(0);
  const stage = chatDocked && stageFits(column, height) ? { width: column, topInset: insets.top } : undefined;
  const mouseLikely = wide && Platform.OS === 'web';
  const chat = useChat(active?.stream_id ?? '', !!active && playbackAllowed);
  const [chatOpenFor, setChatOpenFor] = useState<string | null>(null);
  const chatOpen = !chatDocked && !!active && chatOpenFor === active.stream_id;
  const setChatOpen = useCallback(
    (open: boolean) => setChatOpenFor(open && active ? active.stream_id : null),
    [active],
  );
  // Docked chat can be collapsed to give the video more room (hi-fi X1), for this visit to the app.
  const [chatCollapsed, setChatCollapsed] = useState(false);
  const chatPanel = useRef<ChatPanelHandle>(null);
  const [chatFocus, setChatFocus] = useState<{ where: 'box' | 'header' } | null>(null);
  const expandChat = useCallback((where: 'box' | 'header') => {
    setChatCollapsed(false);
    setChatFocus({ where });
  }, []);
  // After the render that shows the panel: a hidden one can't scroll or take focus.
  useEffect(() => {
    if (!chatCollapsed) chatPanel.current?.showNewest();
  }, [chatCollapsed]);
  useEffect(() => {
    if (chatFocus) chatPanel.current?.focus(chatFocus.where);
  }, [chatFocus]);
  // Hearts for the card on screen (P3-APP-06), on their own Realtime channel like chat.
  const reactions = useReactions(active?.stream_id ?? '', !!active && !active.ended && playbackAllowed);
  // Counts this viewer on the stream they're watching (P2-DATA-06, decision 027).
  useViewerHeartbeat(active && !active.ended && playbackAllowed ? active.stream_id : undefined);

  // Dev-only first-frame timing (#25): the clock starts when a card is on screen and may play.
  const activeStreamId = active?.stream_id;
  const activeEnded = !!active?.ended;
  useEffect(() => {
    if (firstFrame && activeStreamId && !activeEnded && playbackAllowed) firstFrame.start(activeStreamId);
  }, [activeStreamId, activeEnded, playbackAllowed]);
  const onPlaying = useCallback(
    (streamId: string) => {
      const ms = firstFrame?.playing(streamId);
      if (ms !== undefined) console.log(`[feed] first frame ${Math.round(ms)} ms`);
    },
    [],
  );
  // Cold start (P2-APP-08): with 0–2 streams live, For You ends with "Usually live" streamers
  // and the Go Live call to action instead of a blank screen or a loop.
  const coldStart = !game && mode === 'for_you' && feed.status === 'ready' && items.length <= 2;
  const usuallyLive = useUsuallyLive(coldStart);
  const gameEnd = !!game && feed.status === 'ready' && !feed.hasMore && items.length > 0;

  useEffect(() => {
    AsyncStorage.getItem(HINT_KEY)
      .then((seen) => setHint(!seen))
      .catch(() => undefined);
  }, []);

  const dismissHint = useCallback(() => {
    setHint(false);
    AsyncStorage.setItem(HINT_KEY, '1').catch(() => undefined);
  }, []);

  // A stream asked for in the URL: use it if it's loaded, or fetch it and put it on top. The
  // jump happens once the stream is in the list and the list is laid out.
  const pendingJump = useRef<string | undefined>(undefined);
  const jumpToStream = useCallback(
    (streamId: string, index: number) => {
      requestAnimationFrame(() => {
        setActiveId(streamId);
        setOnEndCard(false);
        listRef.current?.scrollToOffset({ offset: index * height, animated: false });
      });
    },
    [height, setActiveId],
  );
  useEffect(() => {
    if (!streamParam || feed.status === 'loading' || !height) return;
    router.setParams({ stream: undefined });
    const loaded = items.findIndex((i) => i.stream_id === streamParam);
    if (loaded !== -1) {
      jumpToStream(streamParam, loaded);
      return;
    }
    pendingJump.current = streamParam;
    fetchFeedRow(streamParam, session?.user.id)
      .then((row) => {
        // A filtered feed never shows another game's stream, whatever the link says.
        if (row && (!gameId || row.game_id === gameId)) showStream(row);
        else pendingJump.current = undefined;
      })
      .catch((error) => console.warn('Opening the stream failed', error));
  }, [streamParam, feed.status, height, items, session, showStream, jumpToStream, gameId]);

  useEffect(() => {
    const target = pendingJump.current;
    if (!target || !height) return;
    const index = items.findIndex((i) => i.stream_id === target);
    if (index === -1) return;
    pendingJump.current = undefined;
    jumpToStream(target, index);
  }, [items, height, jumpToStream]);

  const closeSheet = useCallback(() => setSheetFor(null), []);
  const openProfile = useCallback((item: FeedItem) => setSheetFor(item.streamer_id), []);

  // Report and block (P3-APP-11): the rail's ⋯ (W4) and a long-press on a chat message (R0).
  const safety = useSafety();
  const viewerId = session?.user.id;
  const openStreamActions = useCallback(
    (item: FeedItem) =>
      safety.openActions(
        { type: 'stream', streamId: item.stream_id, user: { id: item.streamer_id, username: item.streamer_username } },
        { onViewProfile: () => openProfile(item) },
      ),
    [safety, openProfile],
  );
  const openMessageActions = useCallback(
    (m: ChatMessage) =>
      safety.openActions(
        { type: 'chat_message', messageId: m.id, user: { id: m.user_id, username: m.username } },
        { onViewProfile: () => router.push({ pathname: '/u/[username]', params: { username: m.username } }) },
      ),
    [safety],
  );

  // The list as last rendered, for work that runs after a delay (settle).
  const itemsRef = useRef(items);
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  // Blocking a streamer takes their cards out of the list (useFeed). If theirs was on screen, the
  // next card that's left takes its place; either way the list moves so the card that's active is
  // the one in view, or chat and the viewer count would follow a card nobody sees.
  useEffect(
    () =>
      onBlockChange((userId, blocked) => {
        const before = itemsRef.current;
        if (!blocked || !before.some((i) => i.streamer_id === userId)) return;
        const left = before.filter((i) => i.streamer_id !== userId);
        const next = before.slice(activeIndex).find((i) => i.streamer_id !== userId) ?? left.at(-1);
        if (!next) {
          setOnEndCard(false);
          return;
        }
        setActiveId(next.stream_id);
        const index = onEndCard ? left.length : left.indexOf(next);
        requestAnimationFrame(() => listRef.current?.scrollToOffset({ offset: index * height, animated: false }));
      }),
    [activeIndex, onEndCard, height, setActiveId],
  );

  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (settleTimer.current) clearTimeout(settleTimer.current);
  }, []);

  /**
   * Once scrolling stops, ended streams that scrolled away drop out of the list (P2-VID-03),
   * and the list is moved so the visible card stays put. Never mid-swipe.
   */
  const settle = useCallback(
    (onScreenId: string | undefined) => {
      // Read the list now, not as it was when scrolling stopped: Realtime may have changed it.
      const items = itemsRef.current;
      const index = items.findIndex((i) => i.stream_id === onScreenId);
      if (index === -1 || !items.some((i) => i.ended && i.stream_id !== onScreenId)) return;
      const removedBefore = items.slice(0, index).filter((i) => i.ended).length;
      pruneEnded(onScreenId);
      if (removedBefore > 0) {
        requestAnimationFrame(() =>
          listRef.current?.scrollToOffset({ offset: (index - removedBefore) * height, animated: false }),
        );
      }
    },
    [height, pruneEnded],
  );

  function onLayout(e: LayoutChangeEvent) {
    setHeight(Math.round(e.nativeEvent.layout.height));
  }

  function onScroll(e: NativeSyntheticEvent<NativeScrollEvent>) {
    if (!height) return;
    const raw = Math.max(0, Math.round(e.nativeEvent.contentOffset.y / height));
    setOnEndCard((coldStart || gameEnd) && raw >= items.length);
    const index = Math.min(items.length - 1, raw);
    const next = items[index];
    if (settleTimer.current) clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(() => settle(next?.stream_id), 300);
    if (!next || next.stream_id === active?.stream_id) return;
    setActiveId(next.stream_id);
    if (hint) dismissHint();
    if (Platform.OS !== 'web') Haptics.selectionAsync().catch(() => undefined);
  }

  /**
   * Reloads the first page and starts again at its top. The card that was playing may not be in
   * the new list, so the list goes back to card 0 rather than leaving the viewer on an index
   * whose card can't play while card 0 plays out of sight.
   */
  const { refresh: refreshFeed } = feed;
  const refresh = useCallback(async () => {
    if (!(await refreshFeed())) return;
    setActiveId(undefined);
    setOnEndCard(false);
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
  }, [refreshFeed, setActiveId]);

  const advance = useCallback(() => {
    const next = items[activeIndex + 1];
    if (next) listRef.current?.scrollToIndex({ index: activeIndex + 1, animated: !reducedMotion });
    else if (gameEnd) listRef.current?.scrollToEnd({ animated: !reducedMotion });
    else refresh();
  }, [items, activeIndex, reducedMotion, refresh, gameEnd]);

  const follow = useCallback(
    (item: FeedItem) => {
      if (!session) {
        router.push('/auth/sign-up');
        return;
      }
      toggleFollow(session.user.id, item.streamer_id, !item.is_followed, (followed) =>
        setFollowed(item.streamer_id, followed),
      );
    },
    [session, setFollowed],
  );

  const followUsuallyLive = useCallback(
    (row: UsuallyLiveRow) => {
      if (!session) {
        router.push('/auth/sign-up');
        return;
      }
      toggleFollow(session.user.id, row.streamer_id, !row.is_followed, (followed) =>
        usuallyLive.setFollowed(row.streamer_id, followed),
      );
    },
    [session, usuallyLive],
  );

  // Web: the arrow keys and the wheel (P2-APP-09). A second press while the list is still moving
  // counts from where it's going.
  const stepping = useRef({ to: 0, until: 0 });
  const step = useCallback(
    (by: FeedStep) => {
      // Paused while chat is open, like swiping (W2).
      if (chatOpen) return undefined;
      const now = Date.now();
      const from = now < stepping.current.until ? stepping.current.to : onEndCard ? items.length : activeIndex;
      const last = coldStart || gameEnd ? items.length : items.length - 1;
      const to = Math.max(0, Math.min(last, from + by));
      if (to === from) return undefined;
      stepping.current = { to, until: now + 400 };
      listRef.current?.scrollToOffset({ offset: to * height, animated: !reducedMotion });
      return items[to]?.stream_id;
    },
    [items, activeIndex, onEndCard, coldStart, gameEnd, height, reducedMotion, chatOpen],
  );
  const onShortcut = useCallback(
    (shortcut: Shortcut) => {
      // Nothing to hear or chat in on the end card.
      if (!activeStreamId) return;
      if (shortcut === 'sound') setMuted((m) => !m);
      else if (chatDocked) expandChat('box');
    },
    [activeStreamId, chatDocked, expandChat],
  );
  useFeedControls(listRef, playbackAllowed && items.length > 0, step, onShortcut);

  const jumpTo = useCallback(
    (index: number) => listRef.current?.scrollToIndex({ index, animated: !reducedMotion }),
    [reducedMotion],
  );

  // Live and where you are in the feed: first on a phone, after the toggle on desktop.
  const pill = (
    <View style={styles.pill}>
      {active && !active.ended ? (
        <View style={styles.pillRow}>
          {stage ? null : <LivePill viewerCount={active.viewer_count} />}
          {coldStart ? (
            <AppText variant="caption" style={styles.counter}>
              {activeIndex + 1} of {items.length} live
            </AppText>
          ) : null}
        </View>
      ) : null}
    </View>
  );

  return (
    <View style={styles.row}>
      <View style={styles.root} onLayout={onLayout}>
        {feed.status === 'loading' || height === 0 ? (
          <SkeletonCard />
        ) : feed.status === 'error' ? (
          <Message title="Couldn't load the feed" body="Check your connection and try again.">
            <Button label="Try again" onPress={feed.retry} />
          </Message>
        ) : feed.status === 'signed-out' ? (
          <Message title="Follow streamers to see them here" body="Sign up or log in to see who you follow when they're live.">
            <Button label="Sign up" onPress={() => router.push('/auth/sign-up')} />
            <Button label="Log in" variant="secondary" onPress={() => router.push('/auth/log-in')} />
          </Message>
        ) : items.length === 0 ? (
          game ? (
            <GameEnd game={game} title={`Nobody's playing ${game.name} right now`} />
          ) : mode === 'following' ? (
            <Message title="Nobody you follow is live" body="We'll show them here when they go live.">
              <Button label="Watch For You" onPress={() => setMode('for_you')} />
            </Message>
          ) : (
            <ScrollView
              contentContainerStyle={styles.grow}
              refreshControl={<RefreshControl refreshing={feed.refreshing} onRefresh={refresh} tintColor={colors.text} />}>
              <NobodyLive rows={usuallyLive.rows} onFollow={followUsuallyLive} topInset={insets.top + minTouchTarget + spacing.lg} />
            </ScrollView>
          )
        ) : (
          <FlatList
            ref={listRef}
            data={items}
            keyExtractor={(i) => i.stream_id}
            renderItem={({ item, index }) => (
              <StreamCard
                item={item}
                height={height}
                framed={wide}
                stage={stage}
                active={!onEndCard && index === activeIndex}
                mounted={Math.abs(index - activeIndex) <= 1}
                playbackAllowed={playbackAllowed}
                muted={muted}
                onMutedChange={setMuted}
                // The tab bar covers the bottom inset; the filtered feed has no tab bar.
                bottomInset={game ? insets.bottom : 0}
                reducedMotion={reducedMotion}
                onFollow={follow}
                onOpenProfile={openProfile}
                // The player saw the end of the stream before Realtime said so.
                onEnded={markEnded}
                onPlaying={onPlaying}
                onAdvance={advance}
                chat={index === activeIndex && !onEndCard ? chat : undefined}
                chatOpen={index === activeIndex && chatOpen}
                chatDocked={chatDocked}
                onExpandChat={chatDocked && chatCollapsed ? () => expandChat('header') : undefined}
                onChatOpenChange={setChatOpen}
                reactions={index === activeIndex && !onEndCard ? reactions : undefined}
                gameActions={index === activeIndex && !onEndCard && playbackAllowed}
                onMore={item.streamer_id === viewerId ? undefined : openStreamActions}
                onMessageActions={openMessageActions}
              />
            )}
            ListFooterComponent={
              coldStart ? (
                <EndCard
                  height={height}
                  live={items}
                  rows={usuallyLive.rows}
                  onFollow={followUsuallyLive}
                  onJump={jumpTo}
                  topInset={insets.top + minTouchTarget + spacing.lg}
                />
              ) : game && gameEnd ? (
                <View style={{ height }}>
                  <GameEnd game={game} title={`That's everyone playing ${game.name}`} />
                </View>
              ) : undefined
            }
            getItemLayout={(_, index) => ({ length: height, offset: height * index, index })}
            // Swiping to another stream is paused while chat is open (W2).
            scrollEnabled={!chatOpen}
            pagingEnabled
            snapToInterval={height}
            snapToAlignment="start"
            decelerationRate="fast"
            disableIntervalMomentum
            showsVerticalScrollIndicator={false}
            onScroll={onScroll}
            scrollEventThrottle={16}
            onEndReached={feed.loadMore}
            onEndReachedThreshold={2}
            windowSize={3}
            initialNumToRender={2}
            maxToRenderPerBatch={2}
            removeClippedSubviews={Platform.OS === 'android'}
            refreshControl={
              <RefreshControl refreshing={feed.refreshing} onRefresh={refresh} tintColor={colors.text} />
            }
          />
        )}

        <View
          testID="feed-header"
          pointerEvents="box-none"
          // As wide as the column. Covered by another page, it measures 0.
          onLayout={(e) => e.nativeEvent.layout.width && setColumn(Math.round(e.nativeEvent.layout.width))}
          style={[styles.header, { paddingTop: insets.top + spacing.sm }, stage && styles.headerStage]}>
          {stage ? null : pill}
          {game ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Back to ${game.name}`}
              onPress={() => backToGame(game)}
              style={[styles.toggle, styles.gameChip]}>
              <Ionicons name="chevron-back" size={22} color={colors.text} />
              <AppText variant="bodyStrong" numberOfLines={1} style={styles.gameName}>
                {game.name}
              </AppText>
              {active ? (
                <AppText variant="bodyStrong">
                  {/* The total is only known once every page has loaded. */}
                  {feed.hasMore ? `· ${activeIndex + 1}` : `· ${activeIndex + 1} of ${items.length}`}
                </AppText>
              ) : null}
            </Pressable>
          ) : (
            <View style={styles.toggle} accessibilityRole="tablist">
              {(['following', 'for_you'] as const).map((m) => (
                <Pressable
                  key={m}
                  onPress={() => {
                    setActiveId(undefined);
                    setOnEndCard(false);
                    setMode(m);
                  }}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: mode === m }}
                  style={styles.toggleItem}>
                  <AppText variant="bodyStrong" color={mode === m ? 'text' : 'textSecondary'}>
                    {m === 'following' ? 'Following' : 'For You'}
                  </AppText>
                </Pressable>
              ))}
            </View>
          )}
          {stage ? pill : null}
          {stage && items.length > 0 && feed.status === 'ready' ? (
            <View style={styles.arrows}>
              <ArrowButton icon="chevron-up" label="Previous stream" disabled={!onEndCard && activeIndex === 0} onPress={() => step(-1)} />
              <ArrowButton
                icon="chevron-down"
                label="Next stream"
                disabled={coldStart || gameEnd ? onEndCard : activeIndex === items.length - 1}
                onPress={() => step(1)}
              />
            </View>
          ) : null}
        </View>

        {hint && items.length > 1 && feed.status === 'ready' ? (
          <View style={styles.hint} accessibilityLiveRegion="polite">
            <AppText variant="title">{mouseLikely ? '↓' : '↑'}</AppText>
            <AppText variant="bodyStrong">
              {mouseLikely ? 'Scroll or press ↓ for the next live stream' : 'Swipe up for the next live stream'}
            </AppText>
            <Button label="Got it" variant="secondary" onPress={dismissHint} />
          </View>
        ) : null}

        <MiniProfileSheet streamerId={sheetFor} onClose={closeSheet} onFollowChange={setFollowed} />
      </View>
      {chatDocked && active && feed.status === 'ready' ? (
        // Collapsed, it stays mounted to keep a draft.
        <View style={[styles.dock, chatCollapsed && styles.hidden]}>
          {/* Keyed by stream, so a draft, an error or the scroll position never carries over to the next one. */}
          <ChatPanel
            key={active.stream_id}
            chat={chat}
            streamerId={active.streamer_id}
            readOnly={!!active.ended}
            variant="docked"
            ref={chatPanel}
            onClose={() => {
              setChatCollapsed(true);
              focusCard(active.stream_id);
            }}
            onMessageActions={openMessageActions}
          />
        </View>
      ) : null}
    </View>
  );
}

/** ▲ ▼ in the desktop header (hi-fi X1). */
function ArrowButton({ icon, label, disabled, onPress }: { icon: 'chevron-up' | 'chevron-down'; label: string; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      aria-disabled={disabled}
      disabled={disabled}
      onPress={onPress}
      style={[styles.arrow, disabled && styles.arrowDisabled]}>
      <Ionicons name={icon} size={20} color={colors.text} />
    </Pressable>
  );
}

/** The filtered feed sits over its game page; opened from a link, there's nothing to go back to. */
function backToGame(game: FeedGame) {
  if (router.canGoBack()) router.back();
  else router.replace({ pathname: '/game/[slug]', params: { slug: game.slug } });
}

/** D4: after the game's last stream, or when none is live. */
function GameEnd({ game, title }: { game: FeedGame; title: string }) {
  return (
    <Message title={title} body="Go back for more about the game, or watch something else.">
      <Button label={`Back to ${game.name}`} onPress={() => backToGame(game)} />
      <Button label="Watch For You" variant="secondary" onPress={() => router.dismissTo('/')} />
    </Message>
  );
}

function SkeletonCard() {
  return (
    <View style={styles.skeleton} accessibilityLabel="Loading streams">
      <ActivityIndicator color={colors.textSecondary} />
      <View style={styles.skeletonMeta}>
        <View style={[styles.bar, { width: 140 }]} />
        <View style={[styles.bar, { width: 220 }]} />
        <View style={[styles.bar, { width: 90 }]} />
      </View>
    </View>
  );
}

function Message({ title, body, children }: { title: string; body: string; children?: React.ReactNode }) {
  return (
    <View style={styles.message}>
      <AppText variant="title" accessibilityRole="header" style={styles.center}>
        {title}
      </AppText>
      <AppText color="textSecondary" style={styles.center}>
        {body}
      </AppText>
      <View style={styles.messageActions}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flex: 1, flexDirection: 'row', backgroundColor: colors.background },
  root: { flex: 1, backgroundColor: colors.background },
  dock: { width: CHAT_DOCK_WIDTH, paddingTop: spacing.lg },
  grow: { flexGrow: 1 },
  header: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
  },
  headerStage: { justifyContent: 'flex-start', gap: spacing.md, paddingHorizontal: spacing.xxl },
  pill: { minHeight: minTouchTarget, justifyContent: 'center' },
  arrows: { flexDirection: 'row', gap: spacing.sm, marginLeft: 'auto' },
  arrow: {
    width: 52,
    height: minTouchTarget,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceRaised,
  },
  hidden: { display: 'none' },
  arrowDisabled: { opacity: 0.4 },
  pillRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  counter: { backgroundColor: colors.scrim, paddingHorizontal: spacing.sm, paddingVertical: spacing.xxs, borderRadius: radius.sm },
  toggle: { flexDirection: 'row', backgroundColor: colors.scrim, borderRadius: radius.pill, paddingHorizontal: spacing.xs },
  gameChip: { alignItems: 'center', gap: spacing.xs, minHeight: minTouchTarget, paddingRight: spacing.md, flexShrink: 1, marginLeft: spacing.sm },
  gameName: { flexShrink: 1 },
  toggleItem: { minHeight: minTouchTarget, paddingHorizontal: spacing.md, justifyContent: 'center' },
  skeleton: { flex: 1, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  skeletonMeta: { position: 'absolute', left: spacing.lg, bottom: spacing.xl, gap: spacing.sm },
  bar: { height: 14, borderRadius: radius.sm, backgroundColor: colors.surfaceRaised },
  message: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl, gap: spacing.md },
  messageActions: { gap: spacing.sm, width: '100%', maxWidth: 360 },
  center: { textAlign: 'center', maxWidth: 360 },
  hint: {
    position: 'absolute',
    left: spacing.xl,
    right: spacing.xl,
    top: '35%',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.scrim,
  },
});
