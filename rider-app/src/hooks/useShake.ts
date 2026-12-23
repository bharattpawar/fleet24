import { useCallback, useState } from 'react';
import { Animated, Easing } from 'react-native';
import { motion, useReducedMotion } from '../theme/motion';

/** A short sideways shake for "that did not work". With reduced motion the message alone says it. */
export function useShake() {
  const reduced = useReducedMotion();
  const [offset] = useState(() => new Animated.Value(0));
  const shake = useCallback(() => {
    if (reduced) return;
    const step = (toValue: number) => Animated.timing(offset, { toValue, duration: 50, easing: Easing.linear, useNativeDriver: motion.native });
    Animated.sequence([step(-6), step(6), step(-4), step(0)]).start();
  }, [offset, reduced]);
  return { shake, shakeStyle: { transform: [{ translateX: offset }] } };
}
