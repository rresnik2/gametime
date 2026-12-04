import { Link, router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View, type TextInputInstance } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/text-field';
import { isUsernameAvailable } from '@/features/auth/api';
import { signUpProblem, type AuthProblem } from '@/features/auth/errors';
import { leaveAuth } from '@/features/auth/finish';
import {
  birthDateError,
  emailError,
  isUnderMinimumAge,
  normalizeUsername,
  parseBirthDate,
  passwordError,
  usernameError,
} from '@/features/auth/validation';
import { migrateToProfile, setPendingMigration } from '@/features/favorites/store';
import { LegalLinks } from '@/features/legal/legal-links';
import { getSupabase } from '@/lib/supabase';
import { colors, minTouchTarget, radius, spacing } from '@/theme/tokens';

type Availability = 'idle' | 'checking' | 'available' | 'taken' | 'unknown';

/** A2 in the wireframes: email, password, username, birth date and the terms. */
export default function SignUpScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [usernameInput, setUsernameInput] = useState('');
  const [month, setMonth] = useState('');
  const [day, setDay] = useState('');
  const [year, setYear] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [submitting, setSubmitting] = useState(false);
  const [problem, setProblem] = useState<AuthProblem | null>(null);
  const [checked, setChecked] = useState<{ username: string; result: Availability } | null>(null);
  const [confirmEmailSent, setConfirmEmailSent] = useState(false);

  const passwordRef = useRef<TextInputInstance>(null);
  const usernameRef = useRef<TextInputInstance>(null);
  const monthRef = useRef<TextInputInstance>(null);
  const dayRef = useRef<TextInputInstance>(null);
  const yearRef = useRef<TextInputInstance>(null);

  const username = normalizeUsername(usernameInput);
  const birth = { month, day, year };
  const availability: Availability = usernameError(username)
    ? 'idle'
    : checked?.username === username
      ? checked.result
      : 'checking';
  const errors = {
    email: emailError(email),
    password: passwordError(password),
    username: usernameError(username),
    birthDate: birthDateError(birth, new Date()),
  };

  // Check the username after a short pause in typing.
  useEffect(() => {
    if (usernameError(username)) return;
    let current = true;
    const timer = setTimeout(() => {
      isUsernameAvailable(username)
        .then((free) => current && setChecked({ username, result: free ? 'available' : 'taken' }))
        .catch(() => current && setChecked({ username, result: 'unknown' }));
    }, 400);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [username]);

  const show = (field: string) => touched[field];
  const fieldProblem = (field: AuthProblem['field']) => (problem?.field === field ? problem.message : null);

  const usernameMessage =
    (show('username') && errors.username) ||
    (availability === 'taken' ? 'That username is taken.' : null) ||
    fieldProblem('username');

  const formValid =
    !errors.email && !errors.password && !errors.username && !errors.birthDate && agreed && availability !== 'taken';

  async function submit() {
    setTouched({ email: true, password: true, username: true, birthDate: true });
    setProblem(null);
    if (!formValid) {
      if (errors.email) return;
      if (errors.password) return passwordRef.current?.focus();
      if (errors.username || availability === 'taken') return usernameRef.current?.focus();
      if (errors.birthDate) return monthRef.current?.focus();
      return;
    }
    const birthDate = parseBirthDate(birth)!;
    if (isUnderMinimumAge(birthDate, new Date())) {
      // No account is created; the database would refuse it anyway (decision 005).
      router.replace('/auth/too-young');
      return;
    }
    setSubmitting(true);
    try {
      const { data, error } = await getSupabase().auth.signUp({
        email: email.trim(),
        password,
        options: { data: { username, birth_date: birthDate } },
      });
      if (error) {
        const found = signUpProblem(error);
        setProblem(found);
        if (found.field === 'username') setChecked({ username, result: 'taken' });
        return;
      }
      // With email confirmation on (the hosted project), there's no session until the link is opened.
      if (!data.session) {
        // Decision 004: the picks go to this account at its first sign-in on this device.
        if (data.user) await setPendingMigration(data.user.id).catch(() => undefined);
        setConfirmEmailSent(true);
        return;
      }
      // Decision 004: this device's picks become the new account's favorites.
      migrateToProfile(data.session.user.id).catch((e) => console.warn('Copying favorite games failed', e));
      leaveAuth();
    } catch (error) {
      setProblem(signUpProblem(error));
    } finally {
      setSubmitting(false);
    }
  }

  if (confirmEmailSent) {
    return (
      <View style={styles.centered}>
        <AppText variant="title" accessibilityRole="header">
          Check your email
        </AppText>
        <AppText color="textSecondary" style={styles.centerText}>
          We sent a link to {email.trim()}. Open it to finish creating your account, then log in.
        </AppText>
        <Button label="Go to log in" onPress={() => router.replace('/auth/log-in')} />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
        <TextField
          label="Email"
          value={email}
          onChangeText={(t) => {
            setEmail(t);
            if (problem?.field === 'email') setProblem(null);
          }}
          onBlur={() => setTouched((s) => ({ ...s, email: true }))}
          error={(show('email') && errors.email) || fieldProblem('email')}
          placeholder="you@example.com"
          autoCapitalize="none"
          autoComplete="email"
          inputMode="email"
          textContentType="emailAddress"
          returnKeyType="next"
          onSubmitEditing={() => passwordRef.current?.focus()}
          submitBehavior="submit"
        />
        <TextField
          ref={passwordRef}
          label="Password"
          password
          value={password}
          onChangeText={(t) => {
            setPassword(t);
            if (problem?.field === 'password') setProblem(null);
          }}
          onBlur={() => setTouched((s) => ({ ...s, password: true }))}
          error={(show('password') && errors.password) || fieldProblem('password')}
          hint="At least 8 characters"
          autoCapitalize="none"
          autoComplete="new-password"
          textContentType="newPassword"
          returnKeyType="next"
          onSubmitEditing={() => usernameRef.current?.focus()}
          submitBehavior="submit"
        />
        <TextField
          ref={usernameRef}
          label="Username"
          prefix="@"
          value={usernameInput}
          onChangeText={(t) => {
            setUsernameInput(t);
            if (problem?.field === 'username') setProblem(null);
          }}
          onBlur={() => setTouched((s) => ({ ...s, username: true }))}
          error={usernameMessage}
          hint={
            availability === 'available' ? (
              <AppText variant="caption" color="mint">
                ✓ Available
              </AppText>
            ) : availability === 'checking' ? (
              'Checking…'
            ) : (
              '3–20 characters: letters, numbers and _'
            )
          }
          autoCapitalize="none"
          autoComplete="username-new"
          textContentType="username"
          maxLength={21}
          returnKeyType="next"
          onSubmitEditing={() => monthRef.current?.focus()}
          submitBehavior="submit"
        />

        <View style={styles.birth}>
          <AppText variant="caption" color="textSecondary">
            Birth date
          </AppText>
          <View style={styles.birthRow}>
            <TextField
              ref={monthRef}
              label="Month"
              value={month}
              onChangeText={(t) => {
                const v = t.replace(/\D/g, '').slice(0, 2);
                setMonth(v);
                if (v.length === 2) dayRef.current?.focus();
              }}
              placeholder="MM"
              inputMode="numeric"
              maxLength={2}
              style={styles.birthInput}
              containerStyle={styles.flex}
            />
            <TextField
              ref={dayRef}
              label="Day"
              value={day}
              onChangeText={(t) => {
                const v = t.replace(/\D/g, '').slice(0, 2);
                setDay(v);
                if (v.length === 2) yearRef.current?.focus();
              }}
              placeholder="DD"
              inputMode="numeric"
              maxLength={2}
              style={styles.birthInput}
              containerStyle={styles.flex}
            />
            <TextField
              ref={yearRef}
              label="Year"
              value={year}
              onChangeText={(t) => setYear(t.replace(/\D/g, '').slice(0, 4))}
              onBlur={() => setTouched((s) => ({ ...s, birthDate: true }))}
              placeholder="YYYY"
              inputMode="numeric"
              maxLength={4}
              style={styles.birthInput}
              containerStyle={styles.flex}
            />
          </View>
          {show('birthDate') && errors.birthDate ? (
            <AppText variant="caption" color="live" accessibilityLiveRegion="polite">
              {errors.birthDate}
            </AppText>
          ) : (
            <AppText variant="caption" color="textSecondary">
              We ask so GameTime stays 13+ and streaming 16+. It&apos;s never shown on your profile.
            </AppText>
          )}
        </View>

        <View>
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: agreed }}
            accessibilityLabel="I agree to the Terms and Community Guidelines"
            onPress={() => setAgreed((a) => !a)}
            style={styles.agreeRow}>
            <View style={[styles.checkbox, agreed && styles.checkboxOn]}>
              {agreed ? (
                <AppText variant="caption" style={styles.tick}>
                  ✓
                </AppText>
              ) : null}
            </View>
            <AppText style={styles.flex}>I agree to the Terms and Community Guidelines</AppText>
          </Pressable>
          <LegalLinks style={styles.termsLinks} />
        </View>

        {problem?.field === 'form' ? (
          <AppText color="live" accessibilityLiveRegion="polite">
            {problem.message}
          </AppText>
        ) : null}

        <Button
          label={submitting ? 'Creating account…' : 'Create account'}
          onPress={submit}
          disabled={!formValid || submitting}
        />
        <View style={styles.switchRow}>
          <AppText color="textSecondary">Have an account?</AppText>
          <Link href="/auth/log-in" replace asChild>
            <Pressable accessibilityRole="link" hitSlop={spacing.md} style={styles.link}>
              <AppText color="primary">Log in</AppText>
            </Pressable>
          </Link>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  form: { padding: spacing.xl, gap: spacing.lg, width: '100%', maxWidth: 480, alignSelf: 'center' },
  birth: { gap: spacing.xs },
  birthRow: { flexDirection: 'row', gap: spacing.sm },
  birthInput: { textAlign: 'center', minWidth: 0 },
  agreeRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: minTouchTarget },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: radius.sm,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  tick: { color: colors.text },
  termsLinks: { paddingLeft: 24 + spacing.md },
  switchRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: spacing.xs },
  link: { minHeight: minTouchTarget, justifyContent: 'center' },
  centered: { flex: 1, padding: spacing.xl, gap: spacing.lg, justifyContent: 'center', alignItems: 'center' },
  centerText: { textAlign: 'center', maxWidth: 420 },
});
