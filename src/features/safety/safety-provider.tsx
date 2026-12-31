import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/features/auth/session';
import { colors, fonts, minTouchTarget, radius, spacing } from '@/theme/tokens';

import {
  blockUser,
  fileReport,
  REPORT_DETAILS_MAX,
  REPORT_REASONS,
  reportTitle,
  type ReportReason,
  type ReportTarget,
  type SafetyUser,
} from './api';
import { BlockedToast } from './blocked-toast';

type ActionsOptions = { onViewProfile?: () => void };

type Safety = {
  /** The ⋯ menu for a stream (W4), a chat message (R0) or a profile: report, block, view profile. */
  openActions: (target: ReportTarget, options?: ActionsOptions) => void;
  /** The report flow (R1 → R2 → R3). */
  report: (target: ReportTarget) => void;
  /** "Block nova?" (B1). */
  block: (user: SafetyUser) => void;
};

/** Longer than iOS's modal closing animation. */
const DISMISS_FALLBACK_MS = 700;

const SafetyContext = createContext<Safety | null>(null);

type Open =
  | { kind: 'actions'; target: ReportTarget; options: ActionsOptions }
  | { kind: 'report'; target: ReportTarget }
  | { kind: 'block'; user: SafetyUser }
  | null;

/**
 * Report and block (P3-APP-11), from anywhere in the app: one menu, one report flow and one block
 * dialog, so every place that offers them (the feed's ⋯, a chat message, a profile) behaves the
 * same. Signed-out viewers are sent to sign up instead. Screens that show people learn about a
 * block through `onBlockChange` (./api).
 *
 * All of it is one `Modal` whose contents change: iOS can refuse to present a modal while another
 * is closing, so going from the menu to a report must not close one and open another.
 */
export function SafetyProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const viewerId = session?.user.id ?? null;
  const [open, setOpen] = useState<Open>(null);
  // Who was just blocked, for "Blocked nova · Undo". A new object each time, so a second block starts its own.
  const [blocked, setBlocked] = useState<{ user: SafetyUser; by: string; key: number } | null>(null);
  const onBlocked = useCallback(
    (user: SafetyUser) => {
      if (viewerId) setBlocked((last) => ({ user, by: viewerId, key: (last?.key ?? 0) + 1 }));
    },
    [viewerId],
  );
  const closeBlocked = useCallback(() => setBlocked(null), []);
  const close = useCallback(() => setOpen(null), []);
  // Runs once the modal has gone ("View profile" may open a modal of its own).
  const afterClose = useRef<(() => void) | null>(null);
  const runAfterClose = useCallback(() => {
    const run = afterClose.current;
    afterClose.current = null;
    run?.();
  }, []);
  const closeThen = useCallback(
    (run: () => void) => {
      setOpen(null);
      if (Platform.OS !== 'ios') {
        run();
        return;
      }
      afterClose.current = run;
      // In case iOS never reports the dismissal.
      setTimeout(runAfterClose, DISMISS_FALLBACK_MS);
    },
    [runAfterClose],
  );

  const guard = useCallback(
    (next: Exclude<Open, null>) => {
      if (!viewerId) {
        setOpen(null);
        router.push('/auth/sign-up');
        return;
      }
      setOpen(next);
    },
    [viewerId],
  );

  const value = useMemo<Safety>(
    () => ({
      openActions: (target, options = {}) => guard({ kind: 'actions', target, options }),
      report: (target) => guard({ kind: 'report', target }),
      block: (user) => guard({ kind: 'block', user }),
    }),
    [guard],
  );

  const shown = viewerId ? open : null;
  const onViewProfile = shown?.kind === 'actions' ? shown.options.onViewProfile : undefined;
  return (
    <SafetyContext.Provider value={value}>
      {children}
      <Modal
        testID="safety-modal"
        visible={!!shown}
        transparent
        animationType={shown?.kind === 'block' ? 'fade' : 'slide'}
        onRequestClose={close}
        onDismiss={runAfterClose}
        statusBarTranslucent>
        {shown?.kind === 'actions' ? (
          <ActionsSheet
            target={shown.target}
            onViewProfile={onViewProfile ? () => closeThen(onViewProfile) : undefined}
            onReport={() => setOpen({ kind: 'report', target: shown.target })}
            onBlock={() => setOpen({ kind: 'block', user: shown.target.user })}
            onClose={close}
          />
        ) : null}
        {shown?.kind === 'report' && viewerId ? <ReportFlow target={shown.target} viewerId={viewerId} onBlocked={onBlocked} onClose={close} /> : null}
        {shown?.kind === 'block' && viewerId ? <BlockDialog user={shown.user} viewerId={viewerId} onBlocked={onBlocked} onClose={close} /> : null}
      </Modal>
      {/* Once the menu, the report's thank-you or the dialog has closed: it would sit under them. */}
      {blocked && !shown && blocked.by === viewerId ? (
        <BlockedToast key={blocked.key} user={blocked.user} viewerId={blocked.by} onClose={closeBlocked} />
      ) : null}
    </SafetyContext.Provider>
  );
}

export function useSafety(): Safety {
  const safety = useContext(SafetyContext);
  if (!safety) throw new Error('useSafety needs a SafetyProvider (src/app/_layout.tsx)');
  return safety;
}

function Sheet({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    // The report's details box is at the bottom: the sheet moves up (and scrolls) over the keyboard.
    <KeyboardAvoidingView behavior="padding" style={styles.flex}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close" accessibilityRole="button" />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + spacing.lg }]} accessibilityViewIsModal aria-label={label}>
        <View style={styles.handle} />
        {children}
      </View>
    </KeyboardAvoidingView>
  );
}

function MenuRow({ label, icon, danger, onPress }: { label: string; icon: keyof typeof Ionicons.glyphMap; danger?: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      <Ionicons name={icon} size={22} color={danger ? colors.live : colors.text} />
      <AppText variant="bodyStrong" style={danger ? styles.danger : undefined}>
        {label}
      </AppText>
    </Pressable>
  );
}

function ActionsSheet({
  target,
  onViewProfile,
  onReport,
  onBlock,
  onClose,
}: {
  target: ReportTarget;
  onViewProfile?: () => void;
  onReport: () => void;
  onBlock: () => void;
  onClose: () => void;
}) {
  const name = target.user.username;
  const heading = target.type === 'chat_message' ? `Message from ${name}` : name;
  return (
    <Sheet label={heading} onClose={onClose}>
      <AppText variant="heading" style={styles.sheetTitle} numberOfLines={1}>
        {heading}
      </AppText>
      <MenuRow label={reportTitle(target)} icon="flag-outline" danger onPress={onReport} />
      <MenuRow label={`Block ${name}`} icon="ban-outline" danger onPress={onBlock} />
      {onViewProfile ? (
        <MenuRow
          label="View profile"
          icon="person-circle-outline"
          onPress={onViewProfile}
        />
      ) : null}
      <Button label="Cancel" variant="secondary" onPress={onClose} />
    </Sheet>
  );
}

type ReportStep = { step: 1 } | { step: 2; reason: ReportReason } | { step: 3; blocked: boolean };

type FlowProps = { viewerId: string; onBlocked: (user: SafetyUser) => void; onClose: () => void };

function ReportFlow({ target, viewerId, onBlocked, onClose }: FlowProps & { target: ReportTarget }) {
  const [state, setState] = useState<ReportStep>({ step: 1 });
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState('');
  const [alsoBlock, setAlsoBlock] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A retry after the block failed doesn't send the report twice.
  const [reportSent, setReportSent] = useState(false);
  const title = reportTitle(target);
  const name = target.user.username;

  const submit = async (chosen: ReportReason) => {
    setSending(true);
    setError(null);
    try {
      if (!reportSent) {
        await fileReport(target, chosen, details);
        setReportSent(true);
      }
    } catch (e) {
      console.warn('Sending a report failed', e);
      setError("Couldn't send. Try again.");
      setSending(false);
      return;
    }
    try {
      if (alsoBlock) {
        await blockUser(viewerId, target.user.id);
        onBlocked(target.user);
      }
    } catch (e) {
      console.warn('Blocking after a report failed', e);
      setError(`Your report was sent, but blocking ${name} didn't work. Try again.`);
      setSending(false);
      return;
    }
    setSending(false);
    setState({ step: 3, blocked: alsoBlock });
  };

  return (
    <Sheet label={title} onClose={onClose}>
      {state.step === 3 ? (
        <View style={styles.body}>
          <Ionicons name="checkmark-circle" size={40} color={colors.mint} />
          <AppText variant="title" accessibilityRole="header">
            Thanks for telling us
          </AppText>
          <AppText color="textSecondary">
            We&apos;ll review it. {name} won&apos;t know who reported them.
            {state.blocked ? ` You've blocked ${name}.` : ''}
          </AppText>
          <Button label="Done" onPress={onClose} />
        </View>
      ) : (
        <>
          <View style={styles.flowHeader}>
            {state.step === 2 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Back"
                onPress={() => setState({ step: 1 })}
                hitSlop={spacing.sm}
                style={styles.iconButton}>
                <Ionicons name="chevron-back" size={24} color={colors.text} />
              </Pressable>
            ) : null}
            <AppText variant="heading" accessibilityRole="header" style={styles.flex}>
              {title}
            </AppText>
            <AppText variant="caption" color="textSecondary">
              {state.step} of 2
            </AppText>
          </View>
          {state.step === 1 ? (
            <ScrollView contentContainerStyle={styles.body}>
              <AppText variant="bodyStrong">Why are you reporting this?</AppText>
              <View accessibilityRole="radiogroup">
                {REPORT_REASONS.map((r) => (
                  <Pressable
                    key={r}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: reason === r }}
                    accessibilityLabel={r}
                    onPress={() => setReason(r)}
                    style={styles.reason}>
                    <Ionicons name={reason === r ? 'radio-button-on' : 'radio-button-off'} size={22} color={reason === r ? colors.primaryText : colors.textSecondary} />
                    <AppText>{r}</AppText>
                  </Pressable>
                ))}
              </View>
              {reason === 'Self-harm' ? (
                <AppText color="textSecondary">If someone is in danger, contact local emergency services.</AppText>
              ) : null}
              <Button label="Next" disabled={!reason} onPress={() => reason && setState({ step: 2, reason })} />
            </ScrollView>
          ) : (
            <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
              <AppText variant="bodyStrong">{state.reason}</AppText>
              <AppText variant="caption" color="textSecondary">
                Anything else we should know? (optional)
              </AppText>
              <TextInput
                value={details}
                onChangeText={setDetails}
                maxLength={REPORT_DETAILS_MAX}
                multiline
                placeholder="Add details"
                placeholderTextColor={colors.textSecondary}
                accessibilityLabel="Details (optional)"
                style={styles.details}
              />
              <AppText variant="caption" color="textSecondary" style={styles.count}>
                {details.length} / {REPORT_DETAILS_MAX}
              </AppText>
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: alsoBlock }}
                accessibilityLabel={`Also block ${name}`}
                onPress={() => setAlsoBlock((b) => !b)}
                style={styles.reason}>
                <Ionicons name={alsoBlock ? 'checkbox' : 'square-outline'} size={22} color={alsoBlock ? colors.primaryText : colors.textSecondary} />
                <View style={styles.flex}>
                  <AppText>Also block {name}</AppText>
                  <AppText variant="caption" color="textSecondary">
                    They won&apos;t be able to chat in your streams or see you in chat.
                  </AppText>
                </View>
              </Pressable>
              {error ? (
                <AppText style={styles.danger} accessibilityLiveRegion="polite">
                  {error}
                </AppText>
              ) : null}
              <Button label={sending ? 'Sending…' : 'Submit report'} disabled={sending} onPress={() => submit(state.reason)} />
            </ScrollView>
          )}
        </>
      )}
    </Sheet>
  );
}

function BlockDialog({ user, viewerId, onBlocked, onClose }: FlowProps & { user: SafetyUser }) {
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirm = async () => {
    setSending(true);
    setError(null);
    try {
      await blockUser(viewerId, user.id);
      onBlocked(user);
      onClose();
    } catch (e) {
      console.warn('Blocking failed', e);
      setError("Couldn't block. Try again.");
      setSending(false);
    }
  };

  return (
    <View style={styles.dialogBackdrop}>
      <View style={styles.dialog} accessibilityViewIsModal>
        <AppText variant="title" accessibilityRole="header">
          Block {user.username}?
        </AppText>
        <AppText color="textSecondary">
          They can&apos;t chat in your streams, and you won&apos;t see their streams, chat or profile. They aren&apos;t told.
        </AppText>
        {error ? (
          <AppText style={styles.danger} accessibilityLiveRegion="polite">
            {error}
          </AppText>
        ) : null}
        <Button label="Cancel" variant="secondary" onPress={onClose} />
        <Button label={sending ? 'Blocking…' : 'Block'} variant="live" disabled={sending} onPress={confirm} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  backdrop: { flex: 1, backgroundColor: colors.scrim },
  sheet: {
    maxHeight: '85%',
    flexShrink: 1,
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.sm,
    gap: spacing.sm,
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
  },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: colors.border, marginBottom: spacing.sm },
  sheetTitle: { paddingVertical: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: minTouchTarget + 8 },
  pressed: { opacity: 0.6 },
  danger: { color: colors.live },
  body: { gap: spacing.md, paddingBottom: spacing.sm },
  flowHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: minTouchTarget },
  iconButton: { minWidth: minTouchTarget, minHeight: minTouchTarget, justifyContent: 'center' },
  reason: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: minTouchTarget },
  details: {
    minHeight: 88,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 15,
    textAlignVertical: 'top',
  },
  count: { alignSelf: 'flex-end' },
  dialogBackdrop: { flex: 1, backgroundColor: colors.scrim, justifyContent: 'center', alignItems: 'center', padding: spacing.xl },
  dialog: { width: '100%', maxWidth: 420, backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.xl, gap: spacing.md },
});
