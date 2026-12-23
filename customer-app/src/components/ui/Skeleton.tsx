import React, { useEffect, useState } from 'react';
import { Animated, DimensionValue, StyleProp, View, ViewStyle } from 'react-native';
import { motion, useReducedMotion } from '../../theme/motion';
import { borderRadius, colors } from '../../theme/tokens';

/** A reply faster than this shows no skeleton at all. */
const SHOW_AFTER = 150;

// Every block shares one animation, however many are on screen.
let pulse: Animated.Value | null = null;
let loop: Animated.CompositeAnimation | null = null;
let users = 0;

function sharedPulse() {
  pulse ??= new Animated.Value(1);
  return pulse;
}

function joinPulse() {
  users += 1;
  if (users === 1) {
    const step = (toValue: number) => Animated.timing(sharedPulse(), {
      toValue,
      duration: motion.duration.skeleton,
      easing: motion.easing.standard,
      useNativeDriver: motion.native,
      isInteraction: false,
    });
    loop = Animated.loop(Animated.sequence([step(0.55), step(1)]));
    loop.start();
  }
  return () => {
    users -= 1;
    if (users === 0) {
      loop?.stop();
      sharedPulse().setValue(1);
    }
  };
}

/** Holds the blocks of one loading screen, laid out like the content that will replace them. */
export function SkeletonGroup({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setShown(true), SHOW_AFTER);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => (shown && !reduced ? joinPulse() : undefined), [shown, reduced]);

  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel="Loading">
      {shown && (
        <Animated.View style={[style, { opacity: sharedPulse() }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {children}
        </Animated.View>
      )}
    </View>
  );
}

/** One grey block. Only use it inside a SkeletonGroup. */
export function Skeleton({ width = '100%', height, radius = borderRadius.sm, style }: {
  width?: DimensionValue;
  height: DimensionValue;
  radius?: number;
  style?: StyleProp<ViewStyle>;
}) {
  return <View style={[{ width, height, borderRadius: radius, backgroundColor: colors.skeleton }, style]} />;
}
