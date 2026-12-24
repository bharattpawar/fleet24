import { appStyles } from '../theme/appStyles';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Animated, Text, TextStyle, ViewStyle } from 'react-native';
import { colors, borderRadius, spacing } from '../theme/tokens';
import { motion } from '../theme/motion';
import { PressableScale } from './ui/PressableScale';

type Variant = 'primary' | 'onDark' | 'secondary' | 'quiet' | 'destructive';

interface ButtonProps {
  title: string;
  onPress: () => void;
  /** `outline` is the older name of `secondary`. */
  variant?: Variant | 'outline';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  disabled?: boolean;
  /** Position and size of the button, such as margins, width or flex. */
  style?: ViewStyle;
  textStyle?: TextStyle;
  icon?: React.ReactNode;
}

const LOOKS: Record<Variant, { minHeight: number; background: string; border?: string; text: string }> = {
  primary: { minHeight: 52, background: colors.primary, text: colors.surface },
  onDark: { minHeight: 48, background: colors.citrusLime, text: colors.primaryDark },
  secondary: { minHeight: 48, background: colors.surface, border: colors.controlBorder, text: colors.primary },
  quiet: { minHeight: 44, background: 'transparent', text: colors.primary },
  destructive: { minHeight: 48, background: colors.surface, border: colors.error, text: colors.error },
};

export const Button: React.FC<ButtonProps> = ({
  title,
  onPress,
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled = false,
  style,
  textStyle,
  icon,
}) => {
  const look = LOOKS[variant === 'outline' ? 'secondary' : variant];
  const [busy] = useState(() => new Animated.Value(loading ? 1 : 0));

  useEffect(() => {
    const fade = Animated.timing(busy, { toValue: loading ? 1 : 0, duration: motion.duration.micro, useNativeDriver: motion.native });
    fade.start();
    return () => fade.stop();
  }, [busy, loading]);

  return (
    <PressableScale
      accessibilityLabel={title}
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
      onPress={onPress}
      disabled={disabled || loading}
      containerStyle={[styles.target, style]}
      style={[
        styles.button,
        { minHeight: size === 'sm' ? 44 : look.minHeight, backgroundColor: look.background },
        look.border !== undefined && { borderWidth: 1, borderColor: look.border },
        // Busy is not the same as unavailable: keep the full colour.
        loading && !disabled && { opacity: 1 },
      ]}
    >
      {/* The label keeps its place while the spinner covers it, so the width never changes. */}
      <Animated.View style={[styles.label, { opacity: busy.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) }]}>
        {icon}
        <Text style={[styles.text, { color: look.text }, textStyle]}>{title}</Text>
      </Animated.View>
      {loading && (
        <Animated.View style={[styles.spinner, { opacity: busy }]}>
          <ActivityIndicator color={look.text} size="small" />
        </Animated.View>
      )}
    </PressableScale>
  );
};

const styles = appStyles({
  target: { borderRadius: borderRadius.md },
  button: { borderRadius: borderRadius.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, justifyContent: 'center' },
  label: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
  spinner: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, alignItems: 'center', justifyContent: 'center' },
  text: { fontSize: 16, lineHeight: 22, fontWeight: '600', textAlign: 'center' },
});
