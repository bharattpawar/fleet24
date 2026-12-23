import React, { useLayoutEffect, useRef, useState } from 'react';
import { Animated, StyleProp, ViewStyle } from 'react-native';
import { motion, useReducedMotion } from '../../theme/motion';

interface Props {
  /** Changes whenever the visible screen changes; the new screen fades in. */
  screenKey: string;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

/** Soft fade on a tab change; instant under reduced motion. */
export function ScreenTransition({ screenKey, children, style }: Props) {
  const reduced = useReducedMotion();
  const [progress] = useState(() => new Animated.Value(1));
  const lastKey = useRef(screenKey);

  useLayoutEffect(() => {
    if (lastKey.current === screenKey) return;
    lastKey.current = screenKey;
    if (reduced) return;
    progress.setValue(0);
    const fade = Animated.timing(progress, { toValue: 1, duration: motion.duration.tab, easing: motion.easing.out, useNativeDriver: motion.native });
    fade.start();
    return () => {
      fade.stop();
      progress.setValue(1);
    };
  }, [screenKey, reduced, progress]);

  return <Animated.View style={[{ flex: 1 }, style, { opacity: progress }]}>{children}</Animated.View>;
}
