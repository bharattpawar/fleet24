import React, { useEffect, useState } from 'react';
import { Animated } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { appStyles } from '../../theme/appStyles';
import { motion, useReducedMotion } from '../../theme/motion';
import { colors } from '../../theme/tokens';

/** For the two moments worth a small celebration: approved, and delivered. */
export function SuccessTick() {
  const reduced = useReducedMotion();
  const [scale] = useState(() => new Animated.Value(0.4));
  useEffect(() => {
    if (reduced) {
      scale.setValue(1);
      return;
    }
    const pop = Animated.spring(scale, { toValue: 1, delay: 160, ...motion.spring.bouncy, useNativeDriver: motion.native });
    pop.start();
    return () => pop.stop();
  }, [reduced, scale]);
  return (
    <Animated.View style={[styles.tick, { transform: [{ scale }] }]}>
      <Ionicons name="checkmark" size={52} color={colors.primaryDark} />
    </Animated.View>
  );
}

const styles = appStyles({
  tick: { width: 88, height: 88, borderRadius: 44, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.limeAccent },
});
