import React, { useEffect, useState } from 'react';
import { Animated, StyleProp, TextProps, TextStyle } from 'react-native';
import { motion, useReducedMotion } from '../../theme/motion';

interface ChangingTextProps extends Omit<TextProps, 'children' | 'style'> {
  value: string;
  /** An amount the server has not confirmed yet. */
  dimmed?: boolean;
  style?: StyleProp<TextStyle>;
}

/** An amount or status that rises into place whenever it changes. */
export function ChangingText({ value, dimmed = false, style, ...rest }: ChangingTextProps) {
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(() => ({ value, progress: new Animated.Value(1) }));
  if (shown.value !== value) setShown({ value, progress: new Animated.Value(reduced ? 1 : 0) });

  useEffect(() => {
    const animation = Animated.timing(shown.progress, { toValue: 1, duration: motion.duration.swap, easing: motion.easing.out, useNativeDriver: motion.native });
    animation.start();
    return () => animation.stop();
  }, [shown]);

  return (
    <Animated.Text
      {...rest}
      style={[
        style,
        {
          opacity: shown.progress.interpolate({ inputRange: [0, 1], outputRange: [0, dimmed ? 0.5 : 1] }),
          transform: [{ translateY: shown.progress.interpolate({ inputRange: [0, 1], outputRange: [motion.distance.digit / 2, 0] }) }],
        },
      ]}
    >
      {value}
    </Animated.Text>
  );
}
