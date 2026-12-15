import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Platform, StyleProp, ViewStyle } from 'react-native';
import { AccessibilityInfo } from 'react-native';

function useReducedMotion(): boolean {
  const [value, setValue] = React.useState(false);
  useEffect(() => {
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled?.().then((v) => live && setValue(Boolean(v))).catch(() => {});
    const sub = AccessibilityInfo.addEventListener?.('reduceMotionChanged', (v: boolean) => setValue(Boolean(v)));
    return () => { live = false; sub?.remove?.(); };
  }, []);
  return value;
}

interface Props {
  /** Changes whenever the visible screen changes; the new screen eases in. */
  screenKey: string;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

/** Soft fade and 10px rise on screen or tab change (220 ms); skipped under reduced motion. */
export function ScreenTransition({ screenKey, children, style }: Props) {
  const reduced = useReducedMotion();
  const progress = useRef(new Animated.Value(1)).current;
  const first = useRef(true);

  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (reduced) { progress.setValue(1); return; }
    progress.setValue(0);
    Animated.timing(progress, {
      toValue: 1,
      duration: 220,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== 'web',
    }).start();
  }, [screenKey, reduced, progress]);

  return (
    <Animated.View
      style={[
        { flex: 1 },
        style,
        { opacity: progress, transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }] },
      ]}
    >
      {children}
    </Animated.View>
  );
}
