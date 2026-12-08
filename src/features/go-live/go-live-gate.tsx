import { router } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui/app-text';
import { BirthDateInput } from '@/components/ui/birth-date-input';
import { Button } from '@/components/ui/button';
import { hasFailedAgeCheck, rememberFailedAgeCheck } from '@/features/auth/age-check';
import { useAuth } from '@/features/auth/session';
import { isUnderMinimumAge, pickedBirthDateError } from '@/features/auth/validation';
import { colors, radius, spacing } from '@/theme/tokens';

import { saveOwnBirthDate, useOwnBirthDate } from './birth-date';
import { streamEligibility } from './eligibility';

/**
 * Shows Go Live (`children`) only to signed-in users aged 16+ (P2-APP-02, wireframe G0).
 * Signed-out visitors get a sign-up prompt, accounts with no birth date are asked for one,
 * and 13–15-year-olds see "Streaming is for 16+". The birth date itself is never shown.
 */
export function GoLiveGate({ children }: { children: ReactNode }) {
  const { session, loading } = useAuth();
  const userId = session?.user.id;
  const { state, reload } = useOwnBirthDate(userId);

  if (loading || (userId && state.status === 'loading')) {
    return (
      <Shell>
        <ActivityIndicator color={colors.text} accessibilityLabel="Loading" />
      </Shell>
    );
  }

  if (userId && state.status === 'error') {
    return (
      <Shell>
        <AppText variant="title" accessibilityRole="header">
          Couldn&apos;t load Go Live
        </AppText>
        <AppText color="textSecondary">Check your connection and try again.</AppText>
        <Button label="Try again" onPress={reload} />
      </Shell>
    );
  }

  const birthDate = state.status === 'ready' ? state.birthDate : null;
  switch (streamEligibility(!!userId, birthDate, new Date())) {
    case 'signed-out':
      return (
        <Shell>
          <AppText variant="title" accessibilityRole="header">
            Sign up to go live
          </AppText>
          <AppText color="textSecondary">
            Streaming needs an account. You can keep watching without one.
          </AppText>
          <Button label="Sign up" onPress={() => router.push('/auth/sign-up')} />
          <Button label="Log in" variant="secondary" onPress={() => router.push('/auth/log-in')} />
        </Shell>
      );
    case 'needs-birth-date':
      return <AddBirthDate userId={userId!} onSaved={reload} />;
    case 'too-young':
      return (
        <Shell>
          <Badge />
          <AppText variant="title" accessibilityRole="header">
            Streaming is for 16+
          </AppText>
          <AppText color="textSecondary">
            You can watch, chat and follow now. Going live unlocks when you turn 16.
          </AppText>
          <Button label="Back to watching" onPress={() => router.navigate('/')} />
        </Shell>
      );
    case 'eligible':
      return <>{children}</>;
  }
}

const TOO_YOUNG = 'GameTime is for ages 13 and up.';

function AddBirthDate({ userId, onSaved }: { userId: string; onSaved: () => void }) {
  const [birthDate, setBirthDate] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // Decision 023 Q4: a failed check on this device can't be retried with another year.
  const [blocked, setBlocked] = useState(false);
  const error = pickedBirthDateError(birthDate, new Date());

  useEffect(() => {
    let current = true;
    hasFailedAgeCheck(new Date())
      .then((failed) => {
        if (!current || !failed) return;
        setBlocked(true);
        setProblem(TOO_YOUNG);
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, []);

  async function tooYoung(date: string) {
    setBlocked(true);
    setProblem(TOO_YOUNG);
    await rememberFailedAgeCheck(date).catch(() => undefined);
  }

  async function save() {
    setTouched(true);
    if (blocked) return;
    setProblem(null);
    if (error || !birthDate) return;
    if (isUnderMinimumAge(birthDate, new Date())) {
      await tooYoung(birthDate);
      return;
    }
    setSaving(true);
    const result = await saveOwnBirthDate(userId, birthDate);
    setSaving(false);
    if (result === 'saved') onSaved();
    else if (result === 'too-young') await tooYoung(birthDate);
    else setProblem('Couldn’t save your birth date. Check your connection and try again.');
  }

  return (
    <Shell>
      <AppText variant="title" accessibilityRole="header">
        Add your birth date
      </AppText>
      <AppText color="textSecondary">
        Going live is for ages 16 and up, so we need your birth date first. It&apos;s private: it&apos;s never
        shown on your profile, and you can&apos;t change it later.
      </AppText>
      <BirthDateInput
        value={birthDate}
        onChange={(value) => {
          setBirthDate(value);
          if (value) setTouched(true);
        }}
        onBlur={() => setTouched(true)}
        error={(touched ? error : null) ?? problem}
      />
      <Button label={saving ? 'Saving…' : 'Save'} onPress={save} disabled={saving || blocked} />
    </Shell>
  );
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.body}>{children}</View>
    </SafeAreaView>
  );
}

function Badge() {
  return (
    <View style={styles.badge}>
      <AppText variant="title">16+</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  body: {
    flex: 1,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
    padding: spacing.xl,
    gap: spacing.lg,
    justifyContent: 'center',
  },
  badge: {
    width: 88,
    height: 88,
    borderRadius: radius.pill,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
