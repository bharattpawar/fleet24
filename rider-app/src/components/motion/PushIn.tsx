import React, { useEffect, useState } from 'react';
import { Animated } from 'react-native';
import { motion, useReducedMotion } from '../../theme/motion';

/** The next step comes in from the right, the previous one from the left. Give it a new `key` per step. */
export function PushIn({ direction, children }: { direction: 'forward' | 'back' | 'none'; children: React.ReactNode }) {
  const reduced = useReducedMotion();
  const [progress] = useState(() => new Animated.Value(direction === 'none' ? 1 : 0));
  useEffect(() => {
    const slide = Animated.timing(progress, { toValue: 1, duration: reduced ? 100 : motion.duration.push, easing: motion.easing.emphasized, useNativeDriver: motion.native });
    slide.start();
    return () => slide.stop();
  }, [progress, reduced]);
  const from = direction === 'back' ? -motion.distance.push : motion.distance.push;
  return (
    <Animated.View style={[{ opacity: progress }, !reduced && { transform: [{ translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [from, 0] }) }] }]}>
      {children}
    </Animated.View>
  );
}
