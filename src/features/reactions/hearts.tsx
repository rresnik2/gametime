import Ionicons from '@expo/vector-icons/Ionicons';
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from 'react';
import { Animated, Easing, Pressable, StyleSheet, View, type GestureResponderEvent } from 'react-native';

import { useActionStyle } from '@/components/ui/action-style';
import { AppText } from '@/components/ui/app-text';
import { formatViewerCount } from '@/components/ui/live-pill';
import { colors, minTouchTarget, spacing } from '@/theme/tokens';

import { REACTION_THROTTLE_MS, type Reactions } from './use-reactions';

/** Two taps this close together are a double-tap. */
export const DOUBLE_TAP_MS = 300;
/** A burst on a busy stream shows this many hearts at once; the rest only count. */
export const MAX_FLOATING = 16;
const FLOAT_MS = 1_400;
const RISE = 180;

type Point = { x: number; y: number };
type Floating = { id: number; from: Point | 'rail'; size: number; drift: number };

export type HeartLayerHandle = {
  /** Floats one of the viewer's own hearts, from where they tapped or from the rail. */
  float: (from: Point | 'rail') => void;
};

/**
 * The hearts rising over a stream card (hi-fi W3): the viewer's own, larger, from where they tapped,
 * and everyone else's along the rail. Nothing floats with reduced motion; the rail's count ticks.
 */
export function HeartLayer({
  ref,
  onHeart,
  reducedMotion,
  bottomInset,
  railBottom = bottomInset + 240,
}: {
  ref: Ref<HeartLayerHandle>;
  onHeart: Reactions['onHeart'];
  reducedMotion: boolean;
  bottomInset: number;
  /** Where the rail's hearts start: beside its heart, which has Chat, Sound and More under it. */
  railBottom?: number;
}) {
  const [hearts, setHearts] = useState<Floating[]>([]);
  const nextId = useRef(0);

  const add = useCallback(
    (from: Floating['from'], size: number) => {
      if (reducedMotion) return;
      const heart = { id: nextId.current++, from, size, drift: Math.random() * 40 - 20 };
      setHearts((all) => (all.length >= MAX_FLOATING ? all : [...all, heart]));
    },
    [reducedMotion],
  );
  const remove = useCallback((id: number) => setHearts((all) => all.filter((h) => h.id !== id)), []);

  useImperativeHandle(ref, () => ({ float: (from) => add(from, from === 'rail' ? 32 : 44) }), [add]);
  useEffect(() => onHeart(() => add('rail', 20)), [onHeart, add]);

  return (
    <View pointerEvents="none" aria-hidden style={StyleSheet.absoluteFill}>
      {hearts.map((h) => (
        <FloatingHeart key={h.id} heart={h} railBottom={railBottom} onDone={remove} />
      ))}
    </View>
  );
}

function FloatingHeart({ heart, railBottom, onDone }: { heart: Floating; railBottom: number; onDone: (id: number) => void }) {
  const [progress] = useState(() => new Animated.Value(0));
  const { id, from, size, drift } = heart;

  useEffect(() => {
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: FLOAT_MS,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    });
    animation.start(({ finished }) => {
      if (finished) onDone(id);
    });
    return () => animation.stop();
  }, [progress, id, onDone]);

  const place =
    from === 'rail'
      ? { right: spacing.lg + (minTouchTarget - size) / 2, bottom: railBottom }
      : { left: from.x - size / 2, top: from.y - size / 2 };
  return (
    <Animated.View
      testID="floating-heart"
      style={[
        styles.floating,
        place,
        {
          opacity: progress.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 0.8, 0] }),
          transform: [
            { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [0, -RISE] }) },
            { translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [0, drift] }) },
            { scale: progress.interpolate({ inputRange: [0, 0.12, 1], outputRange: [0.4, 1.15, 0.9] }) },
          ],
        },
      ]}>
      <Ionicons name="heart" size={size} color={colors.live} />
    </Animated.View>
  );
}

/**
 * Finds double-taps on the video under it. Screen readers skip it (they take the gesture for
 * themselves) and the keyboard's Tab does too; both have the rail's heart. Every quick tap after the second counts too.
 */
export function DoubleTapArea({ onDoubleTap, children }: { onDoubleTap: (at: Point) => void; children: ReactNode }) {
  const lastTap = useRef(0);
  const onPress = (e: GestureResponderEvent) => {
    const now = Date.now();
    const quick = now - lastTap.current < DOUBLE_TAP_MS;
    lastTap.current = now;
    if (!quick) return;
    // On web this is the browser's click event, which calls it offsetX.
    const at = e.nativeEvent as Partial<{ locationX: number; locationY: number; offsetX: number; offsetY: number }>;
    onDoubleTap({ x: at.locationX ?? at.offsetX ?? 0, y: at.locationY ?? at.offsetY ?? 0 });
  };
  return (
    <Pressable testID="double-tap" accessible={false} focusable={false} tabIndex={-1} onPress={onPress} style={[StyleSheet.absoluteFill, styles.area]}>
      {children}
    </Pressable>
  );
}

/** The rail's heart: a tap sends one, holding it keeps sending. */
export function HeartButton({ reactions, onSend }: { reactions: Reactions; onSend: () => void }) {
  const { count, sent, signedIn } = reactions;
  const look = useActionStyle();
  const holding = useRef<ReturnType<typeof setInterval> | null>(null);
  const latest = useRef(onSend);
  useEffect(() => {
    latest.current = onSend;
  }, [onSend]);
  const stop = useCallback(() => {
    if (holding.current) clearInterval(holding.current);
    holding.current = null;
  }, []);
  // The card can scroll away or end with a finger still down.
  useEffect(() => stop, [stop]);

  const hold = () => {
    onSend();
    // Signed out, that opened sign-up. The extra 20 ms keeps a tick that's early from being throttled.
    if (signedIn && !holding.current) holding.current = setInterval(() => latest.current(), REACTION_THROTTLE_MS + 20);
  };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={count === undefined ? 'Send a heart' : `Send a heart, ${formatViewerCount(count)} so far`}
      onPress={onSend}
      onLongPress={hold}
      onPressOut={stop}
      style={look.button}>
      <Ionicons name={sent ? 'heart' : 'heart-outline'} size={look.iconSize} color={sent ? colors.live : colors.text} />
      <AppText variant={look.label}>{count === undefined ? 'Heart' : formatViewerCount(count)}</AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  floating: { position: 'absolute' },
  area: { cursor: 'auto' },
});
