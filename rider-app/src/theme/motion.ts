import { useEffect, useState } from 'react';
import { AccessibilityInfo, Easing, Platform } from 'react-native';

/** Same values as customer-app/src/theme/motion.ts, but only the ones a rider needs: motion costs battery. */
export const motion = {
  duration: {
    pressIn: 90,
    pressOut: 160,
    /** Tab change, or a control changing in place. */
    tab: 160,
    sheetIn: 260,
    sheetOut: 200,
    /** Icon or label crossfade. */
    micro: 120,
    /** Something entering, or online/offline changing. */
    screen: 220,
    /** Next step of a form, and back. */
    push: 260,
    toastIn: 200,
    toastOut: 150,
    /** Delivered only. */
    success: 420,
    /** Half of one skeleton pulse. */
    skeleton: 700,
    /** One ring around the dot while waiting for an order. */
    waiting: 1600,
  },
  easing: {
    out: Easing.out(Easing.cubic),
    in: Easing.in(Easing.cubic),
    standard: Easing.inOut(Easing.quad),
    /** Moving between places. */
    emphasized: Easing.bezier(0.2, 0, 0, 1),
  },
  /** For Animated.spring. */
  spring: {
    /** A sheet settling after a drag. */
    gentle: { stiffness: 260, damping: 30, mass: 1 },
    /** The tick on a finished delivery. */
    bouncy: { stiffness: 380, damping: 20, mass: 1 },
  },
  distance: { rise: 12, push: 48 },
  pressScale: 0.98,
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

/** True when the phone asks for reduced motion. */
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
