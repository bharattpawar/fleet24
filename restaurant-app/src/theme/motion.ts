import { useEffect, useState } from 'react';
import { AccessibilityInfo, Easing, Platform } from 'react-native';

/** The timings this app uses, with the same values as the customer app. */
export const motion = {
  duration: {
    pressIn: 90,
    pressOut: 160,
    sheetIn: 260,
    sheetOut: 200,
    /** The new-order strip sliding down. */
    bar: 220,
    barOut: 150,
    /** A card leaving the list after its action. */
    leave: 200,
    /** Icon or label crossfade. */
    micro: 120,
    toastIn: 200,
    toastOut: 150,
    /** Half of one skeleton pulse. */
    skeleton: 700,
  },
  easing: {
    out: Easing.out(Easing.cubic),
    in: Easing.in(Easing.cubic),
    standard: Easing.inOut(Easing.quad),
  },
  /** For Animated.spring. */
  spring: {
    /** Tab underline. */
    snappy: { stiffness: 420, damping: 32, mass: 1 },
    /** A sheet settling after a drag. */
    gentle: { stiffness: 260, damping: 30, mass: 1 },
    /** A count that just went up. */
    bouncy: { stiffness: 380, damping: 20, mass: 1 },
  },
  distance: { push: 48 },
  /** Cards and wide buttons. */
  pressScale: 0.98,
  /** Icon buttons. */
  pressScaleSmall: 0.94,
  /** The web renderer has no native animation driver. */
  native: Platform.OS !== 'web',
} as const;

let reduceMotion = false;
const listeners = new Set<(value: boolean) => void>();
let subscribed = false;

function subscribe() {
  if (subscribed) return;
  subscribed = true;
  AccessibilityInfo.isReduceMotionEnabled?.()
    .then((value) => {
      reduceMotion = Boolean(value);
      listeners.forEach((listener) => listener(reduceMotion));
    })
    .catch(() => {});
  AccessibilityInfo.addEventListener?.('reduceMotionChanged', (value: boolean) => {
    reduceMotion = Boolean(value);
    listeners.forEach((listener) => listener(reduceMotion));
  });
}

/** True when the OS or browser asks for reduced motion. */
export function useReducedMotion(): boolean {
  const [value, setValue] = useState(reduceMotion);
  useEffect(() => {
    subscribe();
    listeners.add(setValue);
    const refresh = setTimeout(() => setValue(reduceMotion), 0);
    return () => {
      clearTimeout(refresh);
      listeners.delete(setValue);
    };
  }, []);
  return value;
}
