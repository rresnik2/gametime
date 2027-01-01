import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useIsFocused } from 'expo-router';
import { memo, useCallback, useEffect, useImperativeHandle, useRef, useState, type ComponentRef, type Ref } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
  type TextInputKeyPressEvent,
} from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { colors, fonts, minTouchTarget, radius, spacing } from '@/theme/tokens';

import { CHAT_MAX_CHARS, charCount, countNewer, draftProblem, type ChatMessage } from './chat-list';
import type { ChatStatus, SendResult } from './use-chat';

/** The character count shows once a draft gets this close to the limit. */
const COUNT_FROM = CHAT_MAX_CHARS - 50;
/** Scrolled up more than this from the newest message: new ones don't scroll the list. */
const AT_END_SLOP = 48;

export type ChatState = {
  messages: ChatMessage[];
  status: ChatStatus;
  signedIn: boolean;
  /** The signed-in viewer: their own messages have no report or block. */
  viewerId?: string | null;
  send: (draft: string) => Promise<SendResult>;
  retry: () => void;
};

export type ChatPanelProps = Props;

export type ChatPanelHandle = {
  /** Moves the keyboard's focus to the message box, or to the header's button when there's none. */
  focus: (where: 'box' | 'header') => void;
  /** After being hidden, which puts a web list back at its top. */
  showNewest: () => void;
};

type Props = {
  chat: ChatState;
  streamerId: string;
  /** The stream ended: the history stays readable, nothing can be sent. */
  readOnly: boolean;
  /**
   * `sheet`: over the lower part of the card on phones, with a close button (W2).
   * `docked`: a column beside the stream on wide screens (P2-APP-09's column).
   */
  variant: 'sheet' | 'docked';
  /** Closes the sheet, or collapses the column. */
  onClose?: () => void;
  ref?: Ref<ChatPanelHandle>;
  /** Long-press (or a screen reader's actions) on someone else's message: report, block (R0, P3-APP-11). */
  onMessageActions?: (message: ChatMessage) => void;
};

/**
 * Web: Enter sends and Shift+Enter starts a new line, as `submitBehavior` does elsewhere
 * (react-native-web ignores it). Not while an input method is open, where Enter picks the word.
 */
function enterSends(e: TextInputKeyPressEvent): boolean {
  if (Platform.OS !== 'web') return false;
  const { key, shiftKey, isComposing } = e.nativeEvent as unknown as KeyboardEvent;
  return key === 'Enter' && !shiftKey && !isComposing;
}

/** Chat, expanded (wireframe W2, P3-APP-05): every loaded message and the message box. */
export function ChatPanel({ chat, streamerId, readOnly, variant, onClose, ref, onMessageActions }: Props) {
  const { messages, status, signedIn } = chat;
  const listRef = useRef<ScrollViewInstance>(null);
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const closeRef = useRef<ComponentRef<typeof View>>(null);
  const focused = useIsFocused();
  // Scrolled up: the newest message there was at that moment. Null while following the newest.
  const [seen, setSeen] = useState<ChatMessage | null>(null);
  const atEnd = !seen;
  const lastY = useRef(0);
  // By message, not by list length: the list stops growing at CHAT_KEEP.
  const unseen = seen ? countNewer(messages, seen) : 0;
  const newest = messages.at(-1);
  const newestId = newest?.id;
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // New messages: follow them when the viewer is at the newest one; otherwise the "↓ N new" pill
  // counts them.
  useEffect(() => {
    if (newestId === undefined || !atEnd) return;
    requestAnimationFrame(() => listRef.current?.scrollToEnd({ animated: true }));
  }, [newestId, atEnd]);

  const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
    const end = contentOffset.y + layoutMeasurement.height >= contentSize.height - AT_END_SLOP;
    // Only moving up leaves the end: the list also grows below while it scrolls there.
    const up = contentOffset.y < lastY.current;
    lastY.current = contentOffset.y;
    if (end) setSeen(null);
    else if (up) setSeen((current) => current ?? newest ?? null);
  }, [newest]);

  const jumpToNewest = useCallback(() => {
    listRef.current?.scrollToEnd({ animated: true });
    setSeen(null);
  }, []);

  useImperativeHandle(ref, () => ({
    focus: (where) => ((where === 'box' && inputRef.current) || closeRef.current)?.focus(),
    showNewest: () => {
      lastY.current = 0;
      setSeen(null);
      listRef.current?.scrollToEnd({ animated: false });
    },
  }));

  // Android's back gesture closes the sheet (W2) instead of leaving the feed. Only while this
  // screen is in front: the sheet stays mounted under a profile or sign-up, which back must close.
  useEffect(() => {
    if (variant !== 'sheet' || !onClose || !focused) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [variant, onClose, focused]);

  const problem = draftProblem(draft);
  const count = charCount(draft.trim());
  const submit = useCallback(async () => {
    if (problem || sending) return;
    setSending(true);
    setError(null);
    const result = await chat.send(draft);
    setSending(false);
    if (result.ok) {
      // Keep anything typed while it was sending.
      setDraft((current) => (current === draft ? '' : current));
      jumpToNewest();
    } else if (result.reason === 'signed-out') router.push('/auth/sign-up');
    else setError(result.message);
  }, [problem, sending, chat, draft, jumpToNewest]);

  const body = (
    <View style={[styles.panel, variant === 'docked' ? styles.docked : styles.sheet]}>
      <View style={styles.header}>
        <View style={styles.headerText}>
          <AppText variant="heading" accessibilityRole="header">
            Chat
          </AppText>
          <AppText variant="caption" color="textSecondary">
            Be kind. Chat is public.
          </AppText>
        </View>
        {onClose ? (
          <Pressable
            ref={closeRef}
            accessibilityRole="button"
            accessibilityLabel={variant === 'docked' ? 'Collapse chat' : 'Close chat'}
            onPress={onClose}
            hitSlop={spacing.sm}
            style={styles.iconButton}>
            <Ionicons name={variant === 'docked' ? 'chevron-forward' : 'chevron-down'} size={26} color={colors.text} />
          </Pressable>
        ) : null}
      </View>

      <View style={styles.listWrap}>
        {status === 'loading' || status === 'idle' ? (
          <View style={styles.center} accessibilityLabel="Loading chat">
            <ActivityIndicator color={colors.textSecondary} />
          </View>
        ) : status === 'error' ? (
          <View style={styles.center}>
            <AppText color="textSecondary">Chat didn&apos;t load.</AppText>
            <Button label="Try again" variant="secondary" onPress={chat.retry} />
          </View>
        ) : messages.length === 0 ? (
          <View style={styles.center}>
            <AppText color="textSecondary">
              {readOnly ? 'Nobody chatted in this stream.' : 'No messages yet. Say hi!'}
            </AppText>
          </View>
        ) : (
          // Not a FlatList: the sheet sits inside the feed's list, where a list of its own can't scroll
          // and stops at its first ten rows. There are never more than CHAT_KEEP messages.
          <ScrollView
            ref={listRef}
            onScroll={onScroll}
            scrollEventThrottle={32}
            onContentSizeChange={() => {
              if (atEnd) listRef.current?.scrollToEnd({ animated: false });
            }}
            contentContainerStyle={styles.list}
            keyboardShouldPersistTaps="handled"
            // Android: scroll inside the feed's list.
            nestedScrollEnabled>
            {messages.map((m) => (
              <Line
                key={m.id}
                message={m}
                streamer={m.user_id === streamerId}
                onMessageActions={m.user_id !== chat.viewerId ? onMessageActions : undefined}
              />
            ))}
          </ScrollView>
        )}
        {unseen > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${unseen} new ${unseen === 1 ? 'message' : 'messages'}, show them`}
            onPress={jumpToNewest}
            style={styles.newPill}>
            <AppText variant="caption">↓ {unseen} new</AppText>
          </Pressable>
        ) : null}
      </View>

      {readOnly ? (
        <AppText color="textSecondary" style={styles.closed}>
          This stream has ended. Chat is closed.
        </AppText>
      ) : !signedIn ? (
        <View style={styles.signedOut}>
          <AppText color="textSecondary" style={styles.flex}>
            Sign up to chat.
          </AppText>
          <Button label="Sign up" onPress={() => router.push('/auth/sign-up')} />
        </View>
      ) : (
        <View>
          {error ? (
            <AppText variant="caption" style={styles.error} accessibilityLiveRegion="polite">
              {error}
            </AppText>
          ) : null}
          <View style={styles.inputRow}>
            <TextInput
              ref={inputRef}
              value={draft}
              onChangeText={(text) => {
                setDraft(text);
                if (error) setError(null);
              }}
              placeholder="Say something…"
              placeholderTextColor={colors.textSecondary}
              selectionColor={colors.primary}
              accessibilityLabel="Message"
              accessibilityHint={`Up to ${CHAT_MAX_CHARS} characters`}
              multiline
              returnKeyType="send"
              submitBehavior="submit"
              onSubmitEditing={submit}
              onKeyPress={(e) => {
                if (!enterSends(e)) return;
                e.preventDefault();
                submit();
              }}
              style={styles.input}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Send"
              accessibilityState={{ disabled: !!problem || sending }}
              disabled={!!problem || sending}
              onPress={submit}
              style={[styles.send, (problem || sending) && styles.sendDisabled]}>
              {sending ? (
                <ActivityIndicator color={colors.text} />
              ) : (
                <Ionicons name="arrow-up" size={22} color={colors.text} />
              )}
            </Pressable>
          </View>
          {count >= COUNT_FROM ? (
            <AppText
              variant="caption"
              color={count > CHAT_MAX_CHARS ? undefined : 'textSecondary'}
              style={[styles.count, count > CHAT_MAX_CHARS && styles.over]}>
              {count > CHAT_MAX_CHARS ? `${count - CHAT_MAX_CHARS} over the limit` : `${CHAT_MAX_CHARS - count} left`}
            </AppText>
          ) : null}
        </View>
      )}
    </View>
  );

  if (variant === 'docked') return body;
  return (
    <KeyboardAvoidingView
      // Android too: the app draws edge to edge, so the window doesn't shrink for the keyboard.
      behavior="padding"
      pointerEvents="box-none"
      style={StyleSheet.absoluteFill}>
      <View pointerEvents="box-none" style={styles.sheetSpacer} />
      {body}
    </KeyboardAvoidingView>
  );
}

type LineProps = { message: ChatMessage; streamer: boolean; onMessageActions?: (message: ChatMessage) => void };

/** Memoized: a new message leaves the others as they are. */
const Line = memo(function Line({ message, streamer, onMessageActions }: LineProps) {
  const onActions = onMessageActions && (() => onMessageActions(message));
  const label = `${message.username}${streamer ? ', streamer' : ''}: ${message.text}`;
  const text = (
    <AppText style={styles.line} accessibilityLabel={onActions ? undefined : label}>
      <AppText variant="bodyStrong" style={streamer ? styles.streamerName : styles.name}>
        {message.username}
        {streamer ? ' · streamer' : ''}
      </AppText>
      {'  '}
      {message.text}
    </AppText>
  );
  if (!onActions) return text;
  // Long-press opens R0's menu. Screen readers get Report and Block as actions instead (hi-fi R0:
  // long-press is never the only way), and the web a ⋯ button that the keyboard reaches; all open
  // the same menu.
  if (Platform.OS === 'web') {
    return (
      <View style={styles.webLine}>
        <Pressable onLongPress={onActions} focusable={false} style={styles.flex}>
          {text}
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Report or block ${message.username}`}
          onPress={onActions}
          hitSlop={spacing.sm}
          style={styles.lineMenu}>
          <Ionicons name="ellipsis-horizontal" size={16} color={colors.textSecondary} />
        </Pressable>
      </View>
    );
  }
  return (
    <Pressable
      onLongPress={onActions}
      accessible
      accessibilityLabel={label}
      accessibilityHint="Long-press for report and block"
      accessibilityActions={[
        { name: 'longpress', label: 'Report or block' },
        { name: 'activate', label: 'Report or block' },
      ]}
      onAccessibilityAction={onActions}>
      {text}
    </Pressable>
  );
});

const styles = StyleSheet.create({
  flex: { flex: 1 },
  sheetSpacer: { flex: 1 },
  panel: {
    backgroundColor: colors.surface,
    padding: spacing.lg,
    gap: spacing.md,
  },
  sheet: {
    height: '60%',
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  docked: {
    flex: 1,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  headerText: { flex: 1, gap: spacing.xxs },
  iconButton: {
    minWidth: minTouchTarget,
    minHeight: minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listWrap: { flex: 1 },
  list: { gap: spacing.sm, paddingBottom: spacing.sm },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
  },
  line: { flexShrink: 1 },
  webLine: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  lineMenu: { minWidth: 24, minHeight: 24, alignItems: 'center', justifyContent: 'center' },
  name: { color: colors.mint },
  streamerName: { color: colors.primaryText },
  newPill: {
    position: 'absolute',
    bottom: spacing.sm,
    alignSelf: 'center',
    minHeight: minTouchTarget,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
  },
  closed: { textAlign: 'center', paddingVertical: spacing.sm },
  signedOut: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  error: { color: colors.live, marginBottom: spacing.xs },
  inputRow: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm },
  input: {
    flex: 1,
    minHeight: minTouchTarget,
    maxHeight: 120,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: colors.surfaceRaised,
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 15,
  },
  send: {
    width: minTouchTarget,
    height: minTouchTarget,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendDisabled: { opacity: 0.4 },
  count: { textAlign: 'right', marginTop: spacing.xs },
  over: { color: colors.live },
});
