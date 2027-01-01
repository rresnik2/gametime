import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { GameChip } from '@/components/ui/game-chip';
import type { StreamAction } from '@/features/auth/sign-up-prompt';
import { ChatOverlay } from '@/features/chat/chat-overlay';
import { ChatPanel, type ChatPanelProps, type ChatState } from '@/features/chat/chat-panel';
import { StreamPlayer } from '@/features/player/stream-player';
import type { PlayerPhase } from '@/features/player/player-state';
import { DoubleTapArea, HeartButton, HeartLayer, type HeartLayerHandle } from '@/features/reactions/hearts';
import type { Reactions } from '@/features/reactions/use-reactions';
import { GameActions } from '@/features/viewer-actions/game-actions';
import { colors, minTouchTarget, spacing } from '@/theme/tokens';

import { isLandscape, type FeedItem } from './feed-list';

export const ENDED_ADVANCE_SECONDS = 5;

type Props = {
  item: FeedItem;
  height: number;
  /** On screen: plays (when playback is allowed). */
  active: boolean;
  /** Mounted with a player: the visible card and its neighbours (preloading). */
  mounted: boolean;
  playbackAllowed: boolean;
  muted: boolean;
  onMutedChange: (muted: boolean) => void;
  /** Space above the bottom of the card that the tab bar covers. */
  bottomInset: number;
  reducedMotion: boolean;
  onFollow: (item: FeedItem) => void;
  /** Tap on the streamer's avatar or name: the mini-profile (W4). */
  onOpenProfile: (item: FeedItem) => void;
  onEnded: (streamId: string) => void;
  /** The on-screen card's video is playing (the feed's dev-only first-frame timing, #25). */
  onPlaying?: (streamId: string) => void;
  onAdvance: () => void;
  /** The on-screen card's chat (P3-APP-05); other cards have none. */
  chat?: ChatState & { arrivedAt: ReadonlyMap<number, number> };
  /** Chat is expanded over this card (W2). */
  chatOpen?: boolean;
  /** Chat is docked beside the feed (wide screens), so the card shows no chat of its own. */
  chatDocked?: boolean;
  onChatOpenChange?: (open: boolean) => void;
  onChatSignUp?: () => void;
  /** Opens the keyboard with the chat. */
  chatAutoFocus?: boolean;
  /** What the viewer tapped before signing up, to finish now (P3-APP-14). `onResumed` clears it. */
  resume?: StreamAction;
  onResumed?: () => void;
  /** The on-screen card's hearts (P3-APP-06); other cards have none. */
  reactions?: Reactions;
  /** Offers the game's own actions on the rail (Raid or Omen): the on-screen card, while it's live. */
  gameActions?: boolean;
  /** The rail's ⋯: report or block the streamer (W4, P3-APP-11). Left out for your own stream. */
  onMore?: (item: FeedItem) => void;
  /** Long-press on a chat message: report or block its author (R0). */
  onMessageActions?: ChatPanelProps['onMessageActions'];
};

/**
 * One full-screen stream in the feed (P2-APP-04, wireframe W1). Portrait streams fill the card;
 * landscape ones play fitted to width over the game's color (decision 011: nothing is cropped,
 * the feed stays portrait). Ended streams show "Stream ended" and move on (P2-VID-03).
 */
export function StreamCard({
  item,
  height,
  active,
  mounted,
  playbackAllowed,
  muted,
  onMutedChange,
  bottomInset,
  reducedMotion,
  onFollow,
  onOpenProfile,
  onEnded,
  onPlaying,
  onAdvance,
  chat,
  chatOpen = false,
  chatDocked = false,
  onChatOpenChange,
  onChatSignUp,
  chatAutoFocus,
  resume,
  onResumed,
  reactions,
  gameActions = false,
  onMore,
  onMessageActions,
}: Props) {
  const [aspect, setAspect] = useState<number | undefined>(undefined);
  const landscape = isLandscape(item.orientation, aspect);
  const hearts = useRef<HeartLayerHandle>(null);
  const sendHeart = (from: Parameters<HeartLayerHandle['float']>[0]) => {
    if (reactions?.react()) hearts.current?.float(from);
  };
  const resumeHeart = useRef(() => sendHeart('rail'));
  useEffect(() => {
    resumeHeart.current = () => sendHeart('rail');
  });
  const heartResumed = resume === 'heart' && !!reactions?.signedIn;
  useEffect(() => {
    if (!heartResumed) return;
    onResumed?.();
    resumeHeart.current();
  }, [heartResumed, onResumed]);

  return (
    <View style={[styles.card, { height, backgroundColor: landscape ? `${item.game_color}26` : colors.surface }]}>
      {mounted && item.playback_url && !item.ended ? (
        <DoubleTapArea onDoubleTap={sendHeart}>
          <StreamPlayer
            uri={item.playback_url}
            active={active && playbackAllowed}
            muted={muted}
            onMutedChange={onMutedChange}
            contentFit={landscape ? 'contain' : 'cover'}
            onAspectRatio={setAspect}
            showMuteControl={false}
            onPhaseChange={(phase: PlayerPhase) => {
              if (phase === 'ended') onEnded(item.stream_id);
              if (phase === 'playing' && active) onPlaying?.(item.stream_id);
            }}
            style={StyleSheet.absoluteFill}
          />
        </DoubleTapArea>
      ) : null}

      {/* Bottom scrim so the text reads over any video. */}
      <View pointerEvents="none" style={[styles.scrim, { height: 220 + bottomInset }]}>
        <View style={[styles.scrimBand, { opacity: 0.15 }]} />
        <View style={[styles.scrimBand, { opacity: 0.35 }]} />
        <View style={[styles.scrimBand, { opacity: 0.55, flex: 2 + bottomInset / 60 }]} />
      </View>

      {/* Under the "Stream ended" overlay these are covered, so screen readers skip them too
          (the overlay has its own Follow button). */}
      <View
        pointerEvents="box-none"
        aria-hidden={!!item.ended}
        style={[styles.bottom, { paddingBottom: spacing.lg + bottomInset }]}>
        <View style={styles.meta} pointerEvents="box-none">
          {chat && !chatDocked && !chatOpen ? (
            <ChatOverlay
              messages={chat.messages}
              arrivedAt={chat.arrivedAt}
              streamerId={item.streamer_id}
              reducedMotion={reducedMotion}
              onOpen={() => onChatOpenChange?.(true)}
            />
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${item.streamer_username}'s profile`}
            onPress={() => onOpenProfile(item)}
            hitSlop={spacing.xs}
            style={styles.streamer}>
            <Avatar username={item.streamer_username} uri={item.streamer_avatar_url} size={36} />
            <AppText variant="bodyStrong" numberOfLines={1}>
              {item.streamer_username}
            </AppText>
          </Pressable>
          <AppText numberOfLines={2}>{item.title}</AppText>
          <GameChip name={item.game_name} color={item.game_color} />
        </View>
        <View style={styles.rail}>
          {gameActions && !item.ended ? (
            <GameActions
              streamId={item.stream_id}
              streamerName={item.streamer_username}
              reducedMotion={reducedMotion}
              resume={resume}
              onResumed={onResumed}
            />
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={item.is_followed ? `Following ${item.streamer_username}` : `Follow ${item.streamer_username}`}
            accessibilityState={{ selected: item.is_followed }}
            onPress={() => onFollow(item)}
            style={styles.railButton}>
            <Ionicons name={item.is_followed ? 'person' : 'person-add-outline'} size={28} color={colors.text} />
            <AppText variant="caption">{item.is_followed ? 'Following' : 'Follow'}</AppText>
          </Pressable>
          {reactions ? <HeartButton reactions={reactions} onSend={() => sendHeart('rail')} /> : null}
          {chat && !chatDocked ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Chat"
              accessibilityHint="Shows every message and the message box"
              onPress={() => onChatOpenChange?.(true)}
              style={styles.railButton}>
              <Ionicons name="chatbubble-ellipses-outline" size={28} color={colors.text} />
              <AppText variant="caption">Chat</AppText>
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={muted ? 'Turn sound on' : 'Mute'}
            onPress={() => onMutedChange(!muted)}
            style={styles.railButton}>
            <Ionicons name={muted ? 'volume-mute' : 'volume-high'} size={28} color={colors.text} />
            <AppText variant="caption">{muted ? 'Sound off' : 'Sound on'}</AppText>
          </Pressable>
          {onMore ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="More"
              accessibilityHint={`Report or block ${item.streamer_username}`}
              onPress={() => onMore(item)}
              style={styles.railButton}>
              <Ionicons name="ellipsis-horizontal" size={28} color={colors.text} />
              <AppText variant="caption">More</AppText>
            </Pressable>
          ) : null}
        </View>
      </View>

      {reactions && !item.ended ? (
        <HeartLayer ref={hearts} onHeart={reactions.onHeart} reducedMotion={reducedMotion} bottomInset={bottomInset} />
      ) : null}

      {item.ended ? (
        <EndedOverlay
          item={item}
          active={active}
          reducedMotion={reducedMotion}
          onFollow={onFollow}
          onAdvance={onAdvance}
        />
      ) : null}

      {chat && chatOpen && !chatDocked ? (
        <ChatPanel
          chat={chat}
          streamerId={item.streamer_id}
          readOnly={!!item.ended}
          variant="sheet"
          onClose={() => onChatOpenChange?.(false)}
          onSignUp={onChatSignUp}
          autoFocus={chatAutoFocus}
          onMessageActions={onMessageActions}
        />
      ) : null}
    </View>
  );
}

function EndedOverlay({
  item,
  active,
  reducedMotion,
  onFollow,
  onAdvance,
}: {
  item: FeedItem;
  active: boolean;
  reducedMotion: boolean;
  onFollow: (item: FeedItem) => void;
  onAdvance: () => void;
}) {
  const [secondsLeft, setSecondsLeft] = useState(ENDED_ADVANCE_SECONDS);
  const autoAdvance = active && !reducedMotion;
  // The latest onAdvance, so a new callback (every viewer-count update re-renders the feed)
  // neither restarts the 1 s tick nor calls it again.
  const onAdvanceRef = useRef(onAdvance);
  useEffect(() => {
    onAdvanceRef.current = onAdvance;
  }, [onAdvance]);
  // Moves on once per countdown, even if the next stream fails to load.
  const advanced = useRef(false);

  useEffect(() => {
    if (!autoAdvance || advanced.current) return;
    if (secondsLeft <= 0) {
      advanced.current = true;
      onAdvanceRef.current();
      return;
    }
    const timer = setTimeout(() => setSecondsLeft((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [autoAdvance, secondsLeft]);

  return (
    <View style={styles.ended} accessibilityLiveRegion="polite">
      <Ionicons name="radio-outline" size={40} color={colors.textSecondary} />
      <AppText variant="title">Stream ended</AppText>
      <AppText color="textSecondary">
        {item.streamer_username} is offline now.
        {autoAdvance ? ` Next stream in ${secondsLeft} s.` : ''}
      </AppText>
      <View style={styles.endedActions}>
        <Button
          label={item.is_followed ? 'Following' : `Follow ${item.streamer_username}`}
          variant={item.is_followed ? 'secondary' : 'primary'}
          onPress={() => onFollow(item)}
        />
        <Button label="Next stream" variant="secondary" onPress={onAdvance} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { width: '100%', overflow: 'hidden' },
  scrim: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  scrimBand: { flex: 1, backgroundColor: colors.background },
  bottom: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: spacing.lg,
    paddingHorizontal: spacing.lg,
  },
  meta: { flex: 1, gap: spacing.sm },
  rail: { gap: spacing.md, alignItems: 'center' },
  streamer: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  railButton: {
    minWidth: minTouchTarget,
    minHeight: minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xxs,
  },
  ended: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.scrim,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    padding: spacing.xl,
  },
  endedActions: { gap: spacing.sm, maxWidth: 360, width: '100%', alignSelf: 'center' },
});
