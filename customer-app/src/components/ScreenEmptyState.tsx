import React from 'react';
import { Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Button } from './Button';
import { colors } from '../theme/tokens';
import { appStyles } from '../theme/appStyles';

const TONES = {
  neutral: { surface: colors.surfaceGreen, ink: colors.primary },
  error: { surface: colors.errorSurface, ink: colors.error },
  warning: { surface: colors.warningSurface, ink: colors.warningText },
};

export function ScreenEmptyState({ eyebrow = 'FLEET24 · GOOD FOOD, CLOSE BY', title, subtitle, icon, action, onPress, tone = 'neutral', compact }: {
  eyebrow?: string;
  title: string;
  subtitle: string;
  icon: keyof typeof Ionicons.glyphMap;
  action?: string;
  onPress?: () => void;
  tone?: 'neutral' | 'error' | 'warning';
  /** For inside a page: no brand line, smaller, and only as tall as its text. */
  compact?: boolean;
}) {
  const { surface, ink } = TONES[tone];
  if (compact) {
    return (
      <View style={styles.compact} accessibilityRole={tone === 'error' ? 'alert' : undefined}>
        <View style={[styles.compactIcon, { backgroundColor: surface }]}><Ionicons name={icon} size={26} color={ink} /></View>
        <Text accessibilityRole="header" style={styles.compactTitle}>{title}</Text>
        <Text style={styles.compactSubtitle}>{subtitle}</Text>
        {action && onPress ? <Button title={action} onPress={onPress} style={styles.compactButton} /> : null}
      </View>
    );
  }
  return (
    <View style={styles.root}>
      <View style={styles.card}>
        <View style={styles.halo}><View style={[styles.icon, { backgroundColor: surface }]}><Ionicons name={icon} size={39} color={ink} /></View></View>
        <Text style={styles.eyebrow}>{eyebrow}</Text>
        <Text accessibilityRole="header" style={styles.title}>{title}</Text>
        <Text style={styles.subtitle}>{subtitle}</Text>
        {action && onPress ? <Button title={action} onPress={onPress} size="lg" style={styles.button} icon={<Ionicons name="arrow-forward" size={17} color="#FFFFFF" />} /> : null}
      </View>
    </View>
  );
}

const styles = appStyles({
  root: { flex: 1, width: '100%', alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background, padding: 20 },
  card: { width: '100%', maxWidth: 460, padding: 26, borderRadius: 28, alignItems: 'center', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, boxShadow: '0px 12px 40px rgba(25,59,44,0.06)' },
  halo: { width: 112, height: 112, borderRadius: 56, backgroundColor: '#F4F8EF', alignItems: 'center', justifyContent: 'center', marginBottom: 24 },
  icon: { width: 86, height: 86, borderRadius: 30, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '-6deg' }] },
  eyebrow: { color: colors.primary, fontSize: 11, lineHeight: 15, fontWeight: '700', letterSpacing: 1.1, textAlign: 'center', marginBottom: 9 },
  title: { color: colors.textPrimary, fontSize: 25, lineHeight: 32, fontWeight: '800', letterSpacing: -0.6, textAlign: 'center' },
  subtitle: { color: colors.textSecondary, fontSize: 14, lineHeight: 22, textAlign: 'center', marginTop: 12 },
  compact: { alignItems: 'center', paddingHorizontal: 24, paddingVertical: 32 },
  compactIcon: { width: 56, height: 56, borderRadius: 18, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  compactTitle: { color: colors.textPrimary, fontSize: 16, lineHeight: 21, fontWeight: '800', textAlign: 'center' },
  compactSubtitle: { color: colors.textSecondary, fontSize: 14, lineHeight: 20, textAlign: 'center', marginTop: 4 },
  compactButton: { marginTop: 16, minWidth: 180 },
  button: { marginTop: 26, width: '100%', borderRadius: 15 },
});
