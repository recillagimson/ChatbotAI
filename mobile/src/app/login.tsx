import { Image } from 'expo-image';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/ui';
import { Radius, useTheme } from '@/constants/theme';
import { supabase } from '@/lib/supabase';

export default function LoginScreen() {
  const t = useTheme();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function signIn() {
    setError(null);
    if (!email.trim() || !password) {
      setError('Enter your email and password.');
      return;
    }
    setBusy(true);
    const { error: err } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    setBusy(false);
    if (err) {
      setError(
        /invalid login credentials/i.test(err.message)
          ? "That email and password don't match. Try again."
          : /network|fetch/i.test(err.message)
            ? "Couldn't reach SpeedSettr. Check your connection and try again."
            : err.message,
      );
    }
    // On success the session listener swaps this screen for the app.
  }

  function forgotPassword() {
    WebBrowser.openBrowserAsync(`${process.env.EXPO_PUBLIC_API_URL}/forgot-password`);
  }

  const inputStyle = [styles.input, { backgroundColor: t.card, borderColor: t.border, color: t.text }];

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: t.background }]}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.logoChip}>
            <Image
              source={require('@/assets/images/logo-lockup.png')}
              style={styles.logo}
              contentFit="contain"
              accessibilityLabel="SpeedSettr"
            />
          </View>

          <Text style={[styles.title, { color: t.text }]}>Sign in</Text>
          <Text style={[styles.subtitle, { color: t.muted }]}>
            Use the email and password from your SpeedSettr account.
          </Text>

          <Text style={[styles.label, { color: t.text }]}>Email</Text>
          <TextInput
            value={email}
            onChangeText={setEmail}
            placeholder="you@business.com"
            placeholderTextColor={t.muted}
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            textContentType="username"
            returnKeyType="next"
            style={inputStyle}
          />

          <Text style={[styles.label, { color: t.text }]}>Password</Text>
          <TextInput
            value={password}
            onChangeText={setPassword}
            placeholder="Your password"
            placeholderTextColor={t.muted}
            secureTextEntry
            autoComplete="current-password"
            textContentType="password"
            returnKeyType="go"
            onSubmitEditing={signIn}
            style={inputStyle}
          />

          {error ? (
            <Text accessibilityRole="alert" style={[styles.error, { color: t.danger }]}>
              {error}
            </Text>
          ) : null}

          <View style={{ marginTop: 20 }}>
            <Button label="Sign in" onPress={signIn} loading={busy} />
          </View>

          <Pressable onPress={forgotPassword} accessibilityRole="link" style={styles.forgot}>
            <Text style={{ color: t.primary, fontSize: 15, fontWeight: '600' }}>Forgot your password?</Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: { flexGrow: 1, justifyContent: 'center', padding: 24, maxWidth: 480, width: '100%', alignSelf: 'center' },
  logoChip: {
    alignSelf: 'flex-start',
    backgroundColor: '#FFFFFF',
    borderRadius: Radius.md,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 32,
  },
  logo: { width: 170, height: 40 },
  title: { fontSize: 30, fontWeight: '800', letterSpacing: -0.5 },
  subtitle: { fontSize: 15, lineHeight: 21, marginTop: 6, marginBottom: 24 },
  label: { fontSize: 14, fontWeight: '600', marginBottom: 6, marginTop: 12 },
  input: { minHeight: 50, borderWidth: 1, borderRadius: Radius.md, paddingHorizontal: 14, fontSize: 16 },
  error: { marginTop: 12, fontSize: 14, lineHeight: 20 },
  forgot: { alignSelf: 'center', marginTop: 20, padding: 8 },
});
