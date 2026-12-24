import React, { useLayoutEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleProp, ViewStyle } from 'react-native';
import { motion, useReducedMotion } from '../../theme/motion';

interface Props {
  /** Changes whenever the visible tab or section changes; the new one fades in. */
  screenKey: string;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

/** Fade between tabs, with no travel. Screens that open over a tab move in LayerStack instead. */
export function ScreenTransition({ screenKey, children, style }: Props) {
  const reduced = useReducedMotion();
  const [progress] = useState(() => new Animated.Value(1));
  const shownKey = useRef(screenKey);

  // Before paint, or the new tab would flash at full strength first.
  useLayoutEffect(() => {
    if (shownKey.current === screenKey) return;
    shownKey.current = screenKey;
    progress.setValue(0);
    const fade = Animated.timing(progress, {
      toValue: 1,
      duration: reduced ? 100 : motion.duration.tab,
      easing: Easing.linear,
      useNativeDriver: motion.native,
    });
    fade.start();
  }, [screenKey, reduced, progress]);

  return <Animated.View style={[{ flex: 1 }, style, { opacity: progress }]}>{children}</Animated.View>;
}
