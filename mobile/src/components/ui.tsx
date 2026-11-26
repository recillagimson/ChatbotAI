import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';

import { Radius, useTheme, type Theme } from '@/constants/theme';
import { initials } from '@/lib/format';

export function Avatar({ name, size = 44, urgent }: { name: string; size?: number; urgent?: boolean }) {
  const t = useTheme();
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: urgent ? t.dangerSoft : t.primarySoft,
      }}>
      <Text
        style={{
          color: urgent ? t.dangerSoftText : t.primarySoftText,
          fontWeight: '700',
          fontSize: size * 0.36,
        }}>
        {initials(name)}
      </Text>
    </View>
  );
}

export type ChipTone = 'primary' | 'danger' | 'success' | 'warning' | 'neutral';

function chipColors(t: Theme, tone: ChipTone) {
  switch (tone) {
    case 'danger':
      return [t.dangerSoft, t.dangerSoftText];
    case 'success':
      return [t.successSoft, t.successSoftText];
    case 'warning':
      return [t.warningSoft, t.warningSoftText];
    case 'neutral':
      return [t.neutralSoft, t.neutralSoftText];
    default:
      return [t.primarySoft, t.primarySoftText];
  }
}

export function Chip({ label, tone = 'primary' }: { label: string; tone?: ChipTone }) {
  const t = useTheme();
  const [bg, fg] = chipColors(t, tone);
  return (
    <View style={[styles.chip, { backgroundColor: bg }]}>
      <Text style={[styles.chipText, { color: fg }]}>{label}</Text>
    </View>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  const t = useTheme();
  return (
    <View style={[styles.card, { backgroundColor: t.card, borderColor: t.border }, style]}>{children}</View>
  );
}

export function SectionTitle({ children }: { children: ReactNode }) {
  const t = useTheme();
  return <Text style={[styles.sectionTitle, { color: t.muted }]}>{children}</Text>;
}

export function Button({
  label,
  onPress,
  variant = 'primary',
  disabled,
  loading,
}: {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'outline' | 'danger';
  disabled?: boolean;
  loading?: boolean;
}) {
  const t = useTheme();
  const bg = variant === 'primary' ? t.primary : variant === 'danger' ? t.danger : 'transparent';
  const fg = variant === 'outline' ? t.primary : variant === 'danger' ? '#FFFFFF' : t.primaryText;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: bg,
          borderColor: variant === 'outline' ? t.primary : bg,
          opacity: disabled ? 0.5 : pressed ? 0.85 : 1,
        },
      ]}>
      {loading ? <ActivityIndicator color={fg} /> : <Text style={[styles.buttonText, { color: fg }]}>{label}</Text>}
    </Pressable>
  );
}

/** Full-screen loading, error or empty state. */
export function ScreenMessage({
  loading,
  title,
  body,
  action,
}: {
  loading?: boolean;
  title?: string;
  body?: string;
  action?: { label: string; onPress: () => void };
}) {
  const t = useTheme();
  return (
    <View style={[styles.screenMessage, { backgroundColor: t.background }]}>
      {loading ? <ActivityIndicator color={t.primary} /> : null}
      {title ? <Text style={[styles.messageTitle, { color: t.text }]}>{title}</Text> : null}
      {body ? <Text style={[styles.messageBody, { color: t.muted }]}>{body}</Text> : null}
      {action ? (
        <View style={{ marginTop: 16, alignSelf: 'stretch' }}>
          <Button label={action.label} onPress={action.onPress} variant="outline" />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  chip: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: Radius.pill, alignSelf: 'flex-start' },
  chipText: { fontSize: 11.5, fontWeight: '600' },
  card: { borderRadius: Radius.lg, borderWidth: StyleSheet.hairlineWidth, padding: 16 },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginTop: 24,
    marginBottom: 8,
    marginHorizontal: 4,
  },
  button: {
    minHeight: 48,
    borderRadius: Radius.md,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  buttonText: { fontSize: 16, fontWeight: '600' },
  screenMessage: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 8 },
  messageTitle: { fontSize: 17, fontWeight: '700', textAlign: 'center' },
  messageBody: { fontSize: 14, textAlign: 'center', lineHeight: 20 },
});
