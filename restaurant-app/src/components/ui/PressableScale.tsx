import React, { useState } from 'react';
import { Animated, StyleProp, TouchableOpacity, TouchableOpacityProps, ViewStyle } from 'react-native';
import { motion, useReducedMotion } from '../../theme/motion';

interface PressableScaleProps extends Omit<TouchableOpacityProps, 'style' | 'activeOpacity'> {
  /** `card` for cards and wide buttons, `small` for icon buttons. */
  size?: 'card' | 'small';
  /** Position and size of the touch target. */
  containerStyle?: StyleProp<ViewStyle>;
  /** What is seen, and shrinks while pressed. */
  style?: StyleProp<ViewStyle>;
}

/** A tap target that answers with a small scale. Do not wrap a card that contains another button. */
export function PressableScale({ size = 'card', containerStyle, style, disabled, onPressIn, onPressOut, children, ...rest }: PressableScaleProps) {
  const reduced = useReducedMotion();
  const [scale] = useState(() => new Animated.Value(1));

  const scaleTo = (toValue: number, duration: number) => {
    if (reduced) return;
    Animated.timing(scale, { toValue, duration, easing: motion.easing.out, useNativeDriver: motion.native, isInteraction: false }).start();
  };

  return (
    <TouchableOpacity
      accessibilityRole="button"
      {...rest}
      disabled={disabled}
      activeOpacity={reduced ? 0.7 : 1}
      style={containerStyle}
      onPressIn={(event) => {
        scaleTo(size === 'small' ? motion.pressScaleSmall : motion.pressScale, motion.duration.pressIn);
        onPressIn?.(event);
      }}
      onPressOut={(event) => {
        scaleTo(1, motion.duration.pressOut);
        onPressOut?.(event);
      }}
    >
      <Animated.View style={[disabled && { opacity: 0.45 }, style, { transform: [{ scale }] }]}>{children}</Animated.View>
    </TouchableOpacity>
  );
}
