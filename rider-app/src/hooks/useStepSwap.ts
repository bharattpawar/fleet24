import { useEffect, useState } from 'react';
import { Animated } from 'react-native';
import { motion, useReducedMotion } from '../theme/motion';

const LEAVE_MS = 100;
const ENTER_MS = 200;

/**
 * Shows a new step by lifting the old one away first. `shown` trails `step` by 100 ms, so use it for
 * what is read and `step` itself for what a button does.
 */
export function useStepSwap(step: string) {
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(step);
  const [progress] = useState(() => new Animated.Value(1));

  useEffect(() => {
    if (step === shown) return;
    Animated.timing(progress, { toValue: 2, duration: LEAVE_MS, easing: motion.easing.in, useNativeDriver: motion.native }).start();
    // A timer, not the animation's end, so the next address can never be held back.
    const timer = setTimeout(() => {
      setShown(step);
      progress.setValue(0);
      Animated.timing(progress, { toValue: 1, duration: ENTER_MS, easing: motion.easing.out, useNativeDriver: motion.native }).start();
    }, reduced ? 0 : LEAVE_MS);
    return () => clearTimeout(timer);
  }, [step, shown, progress, reduced]);

  // 0 is below and hidden, 1 in place, 2 above and hidden.
  const opacity = progress.interpolate({ inputRange: [0, 1, 2], outputRange: [0, 1, 0] });
  const lift = progress.interpolate({ inputRange: [0, 1, 2], outputRange: [motion.distance.rise, 0, -motion.distance.rise] });
  return { shown, swapStyle: reduced ? { opacity } : { opacity, transform: [{ translateY: lift }] } };
}
