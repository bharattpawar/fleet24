import { useCallback, useState } from 'react';
import { Animated } from 'react-native';
import { motion, useReducedMotion } from '../theme/motion';
import { warn } from '../utils/haptics';

/** Shakes a field whose value was refused. Spread `style` on an Animated.View around it. */
export function useShake() {
  const reduced = useReducedMotion();
  const [offset] = useState(() => new Animated.Value(0));
  const shake = useCallback(() => {
    warn();
    if (reduced) return;
    const step = (toValue: number) => Animated.timing(offset, { toValue, duration: 50, useNativeDriver: motion.native });
    Animated.sequence([step(-6), step(6), step(-4), step(4), step(0)]).start();
  }, [offset, reduced]);
  return { shake, style: { transform: [{ translateX: offset }] } };
}
