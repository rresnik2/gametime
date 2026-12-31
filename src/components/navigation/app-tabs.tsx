import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { TabList, TabSlot, TabTrigger, Tabs, type TabTriggerSlotProps } from 'expo-router/ui';
import { useEffect, useState, type ComponentProps } from 'react';
import { Animated, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui/app-text';
import { useOwnLive } from '@/features/go-live/use-own-live';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { pressOnSpace } from '@/lib/press-on-space';
import { colors, minTouchTarget, radius, sidebarBreakpoint, spacing } from '@/theme/tokens';

type IconName = ComponentProps<typeof Ionicons>['name'];

type TabDef = {
  name: string;
  href: '/' | '/discover' | '/go-live' | '/profile';
  label: string;
  icon: IconName;
  iconFocused: IconName;
};

// The MVP's four tabs. The product plan's fifth tab, Squads, is v2 and hidden until then (decision 023).
const TABS: TabDef[] = [
  { name: 'index', href: '/', label: 'Live', icon: 'play-outline', iconFocused: 'play' },
  {
    name: 'discover',
    href: '/discover',
    label: 'Discover',
    icon: 'search-outline',
    iconFocused: 'search',
  },
  { name: 'go-live', href: '/go-live', label: 'Go Live', icon: 'add', iconFocused: 'add' },
  {
    name: 'profile',
    href: '/profile',
    label: 'Profile',
    icon: 'person-outline',
    iconFocused: 'person',
  },
];

/**
 * Bottom tab bar on phones; left sidebar on web and tablet (>= 768px wide),
 * as described in the plan's "App structure" section.
 */
export function AppTabs() {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const sidebar = width >= sidebarBreakpoint;

  return (
    <Tabs style={[styles.root, sidebar && styles.rootSidebar]}>
      <TabSlot style={styles.slot} />
      <TabList
        accessibilityRole="tablist"
        style={
          sidebar
            ? styles.sidebar
            : [styles.bottomBar, { paddingBottom: Math.max(insets.bottom, spacing.sm) }]
        }>
        {sidebar && (
          <AppText variant="title" style={styles.wordmark}>
            GameTime
          </AppText>
        )}
        {TABS.map((tab) => (
          <TabTrigger key={tab.name} name={tab.name} href={tab.href} asChild>
            {tab.name === 'go-live' ? (
              <GoLiveButton tab={tab} sidebar={sidebar} />
            ) : (
              <TabButton tab={tab} sidebar={sidebar} />
            )}
          </TabTrigger>
        ))}
      </TabList>
    </Tabs>
  );
}

// `ref` is dropped because expo-router's slot ref type doesn't match React Native 0.88's
// View ref type yet; the trigger doesn't need the ref to work.
type ButtonProps = Omit<TabTriggerSlotProps, 'ref'> & { tab: TabDef; sidebar: boolean };

function TabButton({ tab, sidebar, isFocused, ...props }: ButtonProps) {
  const tint = isFocused ? colors.primaryText : colors.textSecondary;
  return (
    <Pressable
      {...props}
      {...pressOnSpace(() => router.navigate(tab.href))}
      accessibilityRole="tab"
      accessibilityLabel={tab.label}
      aria-selected={!!isFocused}
      style={[styles.tab, sidebar && styles.tabSidebar, isFocused && sidebar && styles.tabActive]}>
      <Ionicons name={isFocused ? tab.iconFocused : tab.icon} size={24} color={tint} />
      <AppText variant="caption" style={{ color: tint }}>
        {tab.label}
      </AppText>
    </Pressable>
  );
}

/**
 * Center "+" button. While the user is live it gets a pulsing red ring (P3-APP-03), static with
 * reduced motion, and leads back to the dashboard.
 */
function GoLiveButton({ tab, sidebar, isFocused, ...props }: ButtonProps) {
  const live = useOwnLive();
  const reducedMotion = useReducedMotion();
  const [pulse] = useState(() => new Animated.Value(1));

  useEffect(() => {
    if (!live || reducedMotion) {
      pulse.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.25, duration: 800, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 800, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [live, reducedMotion, pulse]);

  return (
    <Pressable
      {...props}
      {...pressOnSpace(() => router.navigate(tab.href))}
      accessibilityRole="tab"
      accessibilityLabel={live ? 'Go live, you are live now' : 'Go live'}
      aria-selected={!!isFocused}
      style={[styles.tab, sidebar && styles.tabSidebar]}>
      <View style={[styles.goLive, isFocused && styles.goLiveFocused]}>
        {live ? (
          <Animated.View testID="go-live-ring" pointerEvents="none" style={[styles.liveRing, { opacity: pulse }]} />
        ) : null}
        <Ionicons name="add" size={28} color={colors.text} />
      </View>
      {sidebar && <AppText variant="caption">{tab.label}</AppText>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  rootSidebar: { flexDirection: 'row-reverse' },
  slot: { flex: 1 },
  bottomBar: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
    backgroundColor: colors.background,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    paddingTop: spacing.sm,
  },
  sidebar: {
    width: 220,
    flexDirection: 'column',
    alignItems: 'stretch',
    justifyContent: 'flex-start',
    gap: spacing.xs,
    paddingVertical: spacing.xl,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.background,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: colors.border,
  },
  wordmark: { paddingHorizontal: spacing.md, marginBottom: spacing.lg },
  tab: {
    minWidth: minTouchTarget,
    minHeight: minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xxs,
  },
  tabSidebar: {
    flexDirection: 'row',
    justifyContent: 'flex-start',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
  },
  tabActive: { backgroundColor: colors.surface },
  goLive: {
    width: 48,
    height: 36,
    borderRadius: radius.md,
    backgroundColor: colors.live,
    borderWidth: 2,
    borderColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  goLiveFocused: { borderColor: colors.text },
  liveRing: {
    position: 'absolute',
    top: -6,
    left: -6,
    right: -6,
    bottom: -6,
    borderRadius: radius.md + 6,
    borderWidth: 3,
    borderColor: colors.live,
  },
});
