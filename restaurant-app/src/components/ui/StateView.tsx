import React from 'react';
import { Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { borderRadius, colors, spacing } from '../../theme/tokens';
import { appStyles } from '../../theme/appStyles';
import { Button } from './Button';

export type StateTone = 'neutral' | 'error' | 'warning' | 'locked';

const TONES: Record<StateTone, { bg: string; fg: string }> = {
  neutral: { bg: colors.surfaceGreen, fg: colors.primary },
  error: { bg: colors.errorSurface, fg: colors.rejectedDark },
  warning: { bg: colors.warningSurface, fg: colors.warningText },
  locked: { bg: colors.surfaceMuted, fg: colors.textSecondary },
};

/**
 * Empty, error and permission states in one shape. Loading screens use Skeleton.
 * `compact` is for queues and lists; the default fills the screen.
 */
export function StateView({ title, message, icon = 'file-tray-outline', tone = 'neutral', actionLabel, onAction, compact }: {
  title: string;
  message?: string;
  icon?: keyof typeof Ionicons.glyphMap;
  tone?: StateTone;
  actionLabel?: string;
  onAction?: () => void;
  compact?: boolean;
}) {
  const t = TONES[tone];
  return (
    <View style={compact ? styles.rootCompact : styles.root} accessibilityRole={tone === 'error' ? 'alert' : undefined}>
      <View style={[styles.card, compact && styles.cardCompact]}>
        <View style={[styles.icon, compact && styles.iconCompact, { backgroundColor: t.bg }]}>
          <Ionicons name={icon} size={compact ? 24 : 32} color={t.fg} />
        </View>
        <Text accessibilityRole="header" style={[styles.title, compact && styles.titleCompact]}>{title}</Text>
        {message ? <Text style={styles.message}>{message}</Text> : null}
        {actionLabel && onAction ? (
          <Button title={actionLabel} onPress={onAction} style={styles.action} />
        ) : null}
      </View>
    </View>
  );
}

const styles = appStyles({
  root: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 20 },
  // No `flex` here: on web, flex: 0 gives a zero-height box and the card spills over its neighbours.
  rootCompact: { width: '100%', alignItems: 'center', paddingVertical: 4 },
  card: {
    width: '100%', maxWidth: 440, padding: 24, borderRadius: borderRadius.xl, alignItems: 'center',
    backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border,
  },
  cardCompact: { maxWidth: '100%', padding: spacing.lg, borderRadius: borderRadius.lg },
  icon: { width: 72, height: 72, borderRadius: 24, alignItems: 'center', justifyContent: 'center', marginBottom: 16 },
  iconCompact: { width: 52, height: 52, borderRadius: 18, marginBottom: 10 },
  title: { color: colors.textPrimary, fontSize: 20, lineHeight: 26, fontWeight: '800', letterSpacing: -0.4, textAlign: 'center' },
  titleCompact: { fontSize: 16, lineHeight: 22 },
  message: { color: colors.textSecondary, fontSize: 14, lineHeight: 20, textAlign: 'center', marginTop: 6 },
  action: { alignSelf: 'stretch', marginTop: spacing.lg },
});
