import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { appStyles } from '../theme/appStyles';
import { borderRadius, colors, spacing } from '../theme/tokens';

/** Rows that belong together, in one card. */
export function RowGroup({ children }: { children: React.ReactNode }) {
  return <View style={styles.group}>{children}</View>;
}

/** One line of a settings page. `quiet` rows do something here instead of opening a page. */
export function ListRow({ icon, label, detail, onPress, danger, quiet, disabled }: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  detail?: string;
  onPress: () => void;
  danger?: boolean;
  quiet?: boolean;
  disabled?: boolean;
}) {
  return (
    <TouchableOpacity style={styles.row} activeOpacity={0.6} accessibilityRole="button" accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress}>
      <Ionicons name={icon} size={22} color={danger ? colors.error : colors.primary} />
      <Text style={[styles.label, danger && styles.danger]}>{label}</Text>
      {detail ? <Text style={styles.detail} numberOfLines={1}>{detail}</Text> : null}
      {!quiet && <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />}
    </TouchableOpacity>
  );
}

const styles = appStyles({
  group: { backgroundColor: colors.surface, borderRadius: borderRadius.lg, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  label: { flex: 1, fontSize: 16, lineHeight: 22, fontWeight: '600', color: colors.textPrimary },
  detail: { flexShrink: 1, fontSize: 14, lineHeight: 20, color: colors.textSecondary },
  danger: { color: colors.error },
});
