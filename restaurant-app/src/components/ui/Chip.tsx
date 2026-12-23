import React from 'react';
import { StyleProp, Text, TouchableOpacity, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { appStyles } from '../../theme/appStyles';
import { borderRadius, colors, spacing } from '../../theme/tokens';

/** One choice out of a few, or one of several filters. */
export function Chip({ label, selected, onPress, icon, disabled, role = 'radio', style, children }: {
  label: string;
  selected: boolean;
  onPress: () => void;
  icon?: keyof typeof Ionicons.glyphMap;
  disabled?: boolean;
  role?: 'radio' | 'checkbox' | 'tab' | 'button';
  style?: StyleProp<ViewStyle>;
  /** Shown before the label, such as the veg mark. */
  children?: React.ReactNode;
}) {
  return (
    <TouchableOpacity
      style={[styles.chip, selected && styles.selected, disabled && styles.disabled, style]}
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.7}
      accessibilityRole={role}
      accessibilityLabel={label}
      accessibilityState={role === 'tab' || role === 'button' ? { selected, disabled } : { checked: selected, disabled }}
    >
      {icon && <Ionicons name={icon} size={18} color={colors.primary} />}
      {children}
      <Text style={[styles.label, selected && styles.labelSelected]}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = appStyles({
  chip: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: spacing.lg, borderRadius: borderRadius.full, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  selected: { borderColor: colors.primary, backgroundColor: colors.surfaceGreen },
  disabled: { opacity: 0.45 },
  label: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.textPrimary },
  labelSelected: { fontWeight: '800', color: colors.primary },
});
