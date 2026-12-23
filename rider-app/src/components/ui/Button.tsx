import React from 'react';
import { ActivityIndicator, StyleProp, Text, View, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { appStyles } from '../../theme/appStyles';
import { borderRadius, colors, spacing } from '../../theme/tokens';
import { PressableScale } from './PressableScale';

type Variant = 'primary' | 'onDark' | 'secondary' | 'destructive';

const LOOKS: Record<Variant, { background: string; border: string; text: string }> = {
  primary: { background: colors.primary, border: colors.primary, text: colors.textWhite },
  onDark: { background: colors.limeAccent, border: colors.limeAccent, text: colors.primaryDark },
  secondary: { background: colors.surface, border: colors.controlBorder, text: colors.primary },
  destructive: { background: colors.surface, border: colors.error, text: colors.error },
};

interface ButtonProps {
  title: string;
  onPress: () => void;
  variant?: Variant;
  icon?: keyof typeof Ionicons.glyphMap;
  loading?: boolean;
  disabled?: boolean;
  /** 56 unless it is the one main action of the screen, which is 64. */
  height?: number;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  /** Position and width, such as margins or flex. */
  style?: StyleProp<ViewStyle>;
}

/** Large by default: riders press it outdoors with one thumb. */
export function Button({ title, onPress, variant = 'primary', icon, loading = false, disabled = false, height = 56, accessibilityLabel = title, accessibilityHint, style }: ButtonProps) {
  const look = LOOKS[variant];
  return (
    <PressableScale
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
      onPress={onPress}
      disabled={disabled || loading}
      containerStyle={style}
      style={[
        styles.button,
        { minHeight: height, backgroundColor: look.background, borderColor: look.border },
        // Busy is not the same as unavailable: keep the full colour.
        loading && !disabled && { opacity: 1 },
      ]}
    >
      {/* The label keeps its place while the spinner covers it, so the size never changes. */}
      <View style={[styles.label, loading && styles.hidden]}>
        {icon && <Ionicons name={icon} size={22} color={look.text} />}
        <Text style={[styles.text, { color: look.text }]}>{title}</Text>
      </View>
      {loading && <ActivityIndicator style={styles.spinner} color={look.text} />}
    </PressableScale>
  );
}

const styles = appStyles({
  button: { borderRadius: borderRadius.md, borderWidth: 1.5, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, justifyContent: 'center' },
  label: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
  hidden: { opacity: 0 },
  spinner: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 },
  text: { flexShrink: 1, fontSize: 17, lineHeight: 23, fontWeight: '800', textAlign: 'center' },
});
