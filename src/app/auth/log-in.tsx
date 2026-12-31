import { Link } from 'expo-router';
import { useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View, type TextInputInstance } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/text-field';
import { logInProblem } from '@/features/auth/errors';
import { leaveAuth } from '@/features/auth/finish';
import { emailError } from '@/features/auth/validation';
import { getSupabase } from '@/lib/supabase';
import { minTouchTarget, spacing } from '@/theme/tokens';

/** A4 in the wireframes. One message for a wrong email or password, so accounts stay private. */
export default function LogInScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const passwordRef = useRef<TextInputInstance>(null);

  const canSubmit = !emailError(email) && password.length > 0 && !submitting;

  async function submit() {
    if (!canSubmit) return;
    setMessage(null);
    setSubmitting(true);
    try {
      const { error } = await getSupabase().auth.signInWithPassword({ email: email.trim(), password });
      if (error) {
        setMessage(logInProblem(error).message);
        return;
      }
      leaveAuth();
    } catch (error) {
      setMessage(logInProblem(error).message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
        <AppText variant="title" accessibilityRole="header">
          Welcome back
        </AppText>
        {message ? (
          <AppText color="live" accessibilityLiveRegion="polite">
            {message}
          </AppText>
        ) : null}
        <TextField
          label="Email"
          value={email}
          onChangeText={setEmail}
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
          onChangeText={setPassword}
          autoCapitalize="none"
          autoComplete="current-password"
          textContentType="password"
          returnKeyType="go"
          onSubmitEditing={submit}
        />
        <Button label={submitting ? 'Logging in…' : 'Log in'} onPress={submit} disabled={!canSubmit} />
        <View style={styles.switchRow}>
          <AppText color="textSecondary">New here?</AppText>
          <Link href="/auth/sign-up" replace asChild>
            <Pressable accessibilityRole="link" hitSlop={spacing.md} style={styles.link}>
              <AppText color="primaryText">Sign up</AppText>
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
  switchRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: spacing.xs },
  link: { minWidth: minTouchTarget, minHeight: minTouchTarget, justifyContent: 'center' },
});
