import { useEffect, useState } from 'react';
import { Animated, EasingFunction } from 'react-native';
import { motion, useReducedMotion } from '../theme/motion';

/** Reduced motion replaces every entrance and exit with this short fade. */
const REDUCED_FADE = 100;

/**
 * Keeps something mounted until its exit animation has finished. `progress` runs 0 → 1 on entry
 * and back on exit. What is already visible on first render does not animate in.
 */
export function usePresence(
  visible: boolean,
  { enter, exit, ready = true, animateFirst = false, enterEasing = motion.easing.out }: { enter: number; exit: number; ready?: boolean; animateFirst?: boolean; enterEasing?: EasingFunction },
) {
  const reduced = useReducedMotion();
  const [mounted, setMounted] = useState(visible);
  const [progress] = useState(() => new Animated.Value(visible && !animateFirst ? 1 : 0));
  if (visible && !mounted) setMounted(true);

  useEffect(() => {
    if (!mounted) return;
    if (visible && !ready) return;
    const animation = Animated.timing(progress, {
      toValue: visible ? 1 : 0,
      duration: reduced ? REDUCED_FADE : visible ? enter : exit,
      easing: visible ? enterEasing : motion.easing.in,
      useNativeDriver: motion.native,
    });
    animation.start(({ finished }) => {
      if (finished && !visible) setMounted(false);
    });
    return () => animation.stop();
  }, [visible, mounted, ready, reduced, enter, exit, enterEasing, progress]);

  return { mounted, progress, reduced };
}
