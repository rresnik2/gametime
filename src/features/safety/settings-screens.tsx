import Ionicons from '@expo/vector-icons/Ionicons';
import { router, type Href } from 'expo-router';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui/app-text';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/features/auth/session';
import { useOwnBirthDate } from '@/features/go-live/birth-date';
import { streamEligibility } from '@/features/go-live/eligibility';
import { colors, minTouchTarget, radius, spacing } from '@/theme/tokens';

import { blockUser, fetchBlockedAccounts, unblockUser, type BlockedAccount } from './api';
import { fetchChatFilters, saveChatFilters, type ChatFilters } from './chat-filters';

const MAX_WIDTH = 640;

function Screen({ title, children }: { title: string; children: ReactNode }) {
  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.bar}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/profile'))}
          hitSlop={spacing.sm}
          style={styles.barButton}>
          <Ionicons name="chevron-back" size={26} color={colors.text} />
        </Pressable>
        <AppText variant="heading" accessibilityRole="header" numberOfLines={1} style={styles.barTitle}>
          {title}
        </AppText>
      </View>
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.column}>{children}</View>
      </ScrollView>
    </SafeAreaView>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <AppText variant="caption" color="textSecondary" accessibilityRole="header">
        {title}
      </AppText>
      <View style={styles.group}>{children}</View>
    </View>
  );
}

function Row({ label, href }: { label: string; href: Href }) {
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={label}
      onPress={() => router.push(href)}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      <AppText style={styles.flex}>{label}</AppText>
      <Ionicons name="chevron-forward" size={20} color={colors.textSecondary} />
    </Pressable>
  );
}

/**
 * Settings (hi-fi P4, P3-APP-11), a stack screen over Profile. Signed out: only About. Chat filters
 * (P3-APP-13) only for accounts that can stream (16+, decision 005). The contact row comes with
 * P3-APP-17 (#185).
 */
export function SettingsScreen() {
  const { session, signOut } = useAuth();
  const [signingOut, setSigningOut] = useState(false);
  const { state: birth } = useOwnBirthDate(session?.user.id);
  const canStream =
    birth.status === 'ready' && streamEligibility(!!session, birth.birthDate, new Date()) === 'eligible';

  return (
    <Screen title="Settings">
      {session ? (
        <Section title="Safety">
          <Row label="Blocked accounts" href="/settings/blocked" />
          {canStream ? <Row label="Chat filters for my streams" href="/settings/chat-filters" /> : null}
        </Section>
      ) : null}
      <Section title="About">
        <Row label="Terms of Service" href="/legal/terms" />
        <Row label="Community Guidelines" href="/legal/community-guidelines" />
      </Section>
      {session ? (
        <Button
          label={signingOut ? 'Logging out…' : 'Log out'}
          variant="secondary"
          disabled={signingOut}
          onPress={async () => {
            setSigningOut(true);
            try {
              await signOut();
              // Back to the tabs already in the stack; `replace` would add a second copy of them.
              router.dismissTo('/profile');
            } finally {
              setSigningOut(false);
            }
          }}
        />
      ) : null}
    </Screen>
  );
}

type ListState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; accounts: BlockedAccount[] };

function blockedOn(iso: string): string {
  return `Blocked ${new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
}

/**
 * Blocked accounts (hi-fi P5): the viewer's block list, newest first. Unblock is immediate and the
 * row offers Undo until the screen is left. Blocking happens elsewhere (the ⋯ menu, a chat
 * message, a profile).
 */
export function BlockedAccountsScreen() {
  const { session } = useAuth();
  const viewerId = session?.user.id ?? null;
  const [state, setState] = useState<ListState>({ status: 'loading' });
  // Unblocked on this visit: the row stays with Undo.
  const [unblocked, setUnblocked] = useState<ReadonlySet<string>>(() => new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!viewerId) return;
    setState({ status: 'loading' });
    try {
      setState({ status: 'ready', accounts: await fetchBlockedAccounts(viewerId) });
    } catch (e) {
      console.warn('Loading blocked accounts failed', e);
      setState({ status: 'error' });
    }
  }, [viewerId]);

  useEffect(() => {
    // Loading is the point of this effect; state updates arrive after the request.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  const toggle = async (account: BlockedAccount) => {
    if (!viewerId) return;
    const undo = unblocked.has(account.id);
    setBusy(account.id);
    setError(null);
    try {
      if (undo) await blockUser(viewerId, account.id);
      else await unblockUser(viewerId, account.id);
      setUnblocked((current) => {
        const next = new Set(current);
        if (undo) next.delete(account.id);
        else next.add(account.id);
        return next;
      });
    } catch (e) {
      console.warn('Changing a block failed', e);
      setError(undo ? `Couldn't block ${account.username} again. Try again.` : `Couldn't unblock ${account.username}. Try again.`);
    } finally {
      setBusy(null);
    }
  };

  let content: ReactNode;
  if (!viewerId) {
    content = <AppText color="textSecondary">Log in to see the accounts you&apos;ve blocked.</AppText>;
  } else if (state.status === 'loading') {
    content = <ActivityIndicator color={colors.primary} accessibilityLabel="Loading blocked accounts" />;
  } else if (state.status === 'error') {
    content = (
      <View style={styles.section}>
        <AppText color="textSecondary">Couldn&apos;t load your blocked accounts.</AppText>
        <Button label="Try again" variant="secondary" onPress={load} />
      </View>
    );
  } else if (state.accounts.length === 0) {
    content = <AppText color="textSecondary">You haven&apos;t blocked anyone.</AppText>;
  } else {
    content = (
      <View style={styles.group}>
        {state.accounts.map((a) => {
          const isUnblocked = unblocked.has(a.id);
          return (
            <View key={a.id} style={styles.row}>
              <Avatar username={a.username} uri={a.avatarUrl} size={36} />
              <View style={styles.flex}>
                <AppText variant="bodyStrong" numberOfLines={1}>
                  {isUnblocked ? `Unblocked ${a.username}` : a.username}
                </AppText>
                {isUnblocked ? null : (
                  <AppText variant="caption" color="textSecondary">
                    {blockedOn(a.blockedAt)}
                  </AppText>
                )}
              </View>
              <Button
                label={isUnblocked ? 'Undo' : 'Unblock'}
                variant="secondary"
                accessibilityLabel={isUnblocked ? `Block ${a.username} again` : `Unblock ${a.username}`}
                disabled={busy === a.id}
                onPress={() => toggle(a)}
              />
            </View>
          );
        })}
      </View>
    );
  }

  return (
    <Screen title="Blocked accounts">
      <AppText color="textSecondary">
        Blocked people can&apos;t chat in your streams, and you won&apos;t see their streams, chat or profile. They
        aren&apos;t told.
      </AppText>
      {error ? (
        <AppText style={styles.danger} accessibilityLiveRegion="polite">
          {error}
        </AppText>
      ) : null}
      {content}
    </Screen>
  );
}

type FiltersState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; filters: ChatFilters };

function SwitchRow({
  label,
  detail,
  value,
  disabled,
  onChange,
}: {
  label: string;
  detail?: string;
  value: boolean;
  disabled: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <View style={styles.row}>
      <View style={styles.flex}>
        <AppText variant="bodyStrong">{label}</AppText>
        {detail ? (
          <AppText variant="caption" color="textSecondary">
            {detail}
          </AppText>
        ) : null}
      </View>
      <Switch
        value={value}
        onValueChange={onChange}
        disabled={disabled}
        accessibilityLabel={label}
        accessibilityRole="switch"
        testID={label}
        accessibilityState={{ checked: value, disabled }}
        trackColor={{ false: colors.border, true: colors.primary }}
        thumbColor={colors.text}
      />
    </View>
  );
}

/**
 * Chat filters (hi-fi P6, P3-APP-13): the streamer's two switches from decision 023. Each switch
 * saves at once and flips back with "Couldn't save. Try again." if the save fails. The database
 * applies them to the next message, even while live (P3-DATA-02).
 */
export function ChatFiltersScreen() {
  const { session } = useAuth();
  const viewerId = session?.user.id ?? null;
  const [state, setState] = useState<FiltersState>({ status: 'loading' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!viewerId) return;
    setState({ status: 'loading' });
    try {
      setState({ status: 'ready', filters: await fetchChatFilters(viewerId) });
    } catch (e) {
      console.warn('Loading chat filters failed', e);
      setState({ status: 'error' });
    }
  }, [viewerId]);

  useEffect(() => {
    // Loading is the point of this effect; state updates arrive after the request.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  const change = async (next: ChatFilters) => {
    if (!viewerId || state.status !== 'ready') return;
    const before = state.filters;
    setState({ status: 'ready', filters: next });
    setSaving(true);
    setError(null);
    try {
      await saveChatFilters(viewerId, next);
    } catch (e) {
      console.warn('Saving chat filters failed', e);
      setState({ status: 'ready', filters: before });
      setError("Couldn't save. Try again.");
    } finally {
      setSaving(false);
    }
  };

  let content: ReactNode;
  if (!viewerId) {
    content = <AppText color="textSecondary">Log in to change the chat filters for your streams.</AppText>;
  } else if (state.status === 'loading') {
    content = <ActivityIndicator color={colors.primary} accessibilityLabel="Loading chat filters" />;
  } else if (state.status === 'error') {
    content = (
      <View style={styles.section}>
        <AppText color="textSecondary">Couldn&apos;t load your chat filters.</AppText>
        <Button label="Try again" variant="secondary" onPress={load} />
      </View>
    );
  } else {
    const f = state.filters;
    content = (
      <>
        <View style={styles.group}>
          <SwitchRow
            label="Hide slurs and insults"
            detail="Our built-in word list"
            value={f.useBuiltinList}
            disabled={saving}
            onChange={(v) => change({ ...f, useBuiltinList: v })}
          />
          <SwitchRow
            label="Hide messages with links"
            value={f.blockLinks}
            disabled={saving}
            onChange={(v) => change({ ...f, blockLinks: v })}
          />
        </View>
        {error ? (
          <AppText style={styles.danger} accessibilityLiveRegion="polite">
            {error}
          </AppText>
        ) : null}
        <AppText variant="caption" color="textSecondary">
          Filtered messages aren&apos;t shown to anyone. The sender sees &quot;Not sent&quot;. Changes apply to the next
          message, even while you&apos;re live.
        </AppText>
        <AppText variant="caption" color="textSecondary">
          Your own blocked words and followers-only chat are coming later.
        </AppText>
      </>
    );
  }

  return (
    <Screen title="Chat filters">
      <AppText color="textSecondary">These apply to chat on your streams.</AppText>
      {content}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  safe: { flex: 1, backgroundColor: colors.background },
  bar: { flexDirection: 'row', alignItems: 'center', minHeight: minTouchTarget, paddingHorizontal: spacing.md, gap: spacing.xs },
  barButton: { minWidth: minTouchTarget, minHeight: minTouchTarget, justifyContent: 'center' },
  barTitle: { flex: 1, paddingHorizontal: spacing.sm },
  scroll: { alignItems: 'center', paddingBottom: spacing.xxxl },
  column: { width: '100%', maxWidth: MAX_WIDTH, paddingHorizontal: spacing.xl, paddingTop: spacing.md, gap: spacing.xl },
  section: { gap: spacing.sm },
  group: { backgroundColor: colors.surface, borderRadius: radius.md, paddingHorizontal: spacing.lg },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: minTouchTarget + 12 },
  pressed: { opacity: 0.6 },
  danger: { color: colors.live },
});
