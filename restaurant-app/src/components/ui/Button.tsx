import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Animated, StyleProp, Text, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { appStyles } from '../../theme/appStyles';
import { motion } from '../../theme/motion';
import { borderRadius, colors, spacing } from '../../theme/tokens';
import { PressableScale } from './PressableScale';

type Variant = 'primary' | 'secondary' | 'quiet' | 'destructive';

interface ButtonProps {
  title: string;
  onPress: () => void;
  variant?: Variant;
  /** 56 high, for the main action of an order. */
  large?: boolean;
  loading?: boolean;
  disabled?: boolean;
  icon?: keyof typeof Ionicons.glyphMap;
  /** Position and size of the button, such as margins or flex. */
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}

const LOOKS: Record<Variant, { minHeight: number; background: string; border?: string; text: string }> = {
  primary: { minHeight: 52, background: colors.primary, text: colors.textWhite },
  secondary: { minHeight: 48, background: colors.surface, border: colors.controlBorder, text: colors.primary },
  quiet: { minHeight: 44, background: 'transparent', text: colors.primary },
  destructive: { minHeight: 48, background: colors.surface, border: colors.rejected, text: colors.rejected },
};

export function Button({ title, onPress, variant = 'primary', large, loading = false, disabled = false, icon, style, accessibilityLabel }: ButtonProps) {
  const look = LOOKS[variant];
  const [busy] = useState(() => new Animated.Value(loading ? 1 : 0));

  useEffect(() => {
    const fade = Animated.timing(busy, { toValue: loading ? 1 : 0, duration: motion.duration.micro, useNativeDriver: motion.native });
    fade.start();
    return () => fade.stop();
  }, [busy, loading]);

  return (
    <PressableScale
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
      onPress={onPress}
      disabled={disabled || loading}
      containerStyle={style}
      style={[
        styles.button,
        { minHeight: large ? 56 : look.minHeight, backgroundColor: look.background },
        look.border !== undefined && { borderWidth: 1, borderColor: look.border },
        // Busy is not the same as unavailable: keep the full colour.
        loading && { opacity: 1 },
      ]}
    >
      {/* The label keeps its place while the spinner covers it, so the width never changes. */}
      <Animated.View style={[styles.label, { opacity: busy.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) }]}>
        {icon && <Ionicons name={icon} size={20} color={look.text} />}
        <Text style={[styles.text, { color: look.text }]}>{title}</Text>
      </Animated.View>
      {loading && (
        <Animated.View style={[styles.spinner, { opacity: busy }]}>
          <ActivityIndicator color={look.text} size="small" />
        </Animated.View>
      )}
    </PressableScale>
  );
}

const styles = appStyles({
  button: { borderRadius: borderRadius.lg, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, justifyContent: 'center' },
  label: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
  spinner: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, alignItems: 'center', justifyContent: 'center' },
  text: { fontSize: 16, lineHeight: 22, fontWeight: '600', textAlign: 'center' },
});
