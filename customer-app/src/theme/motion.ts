import { useEffect, useState } from 'react';
import { AccessibilityInfo, Easing, Platform } from 'react-native';

/** Shared timings: tap feedback 120–180 ms, sheets and screen transitions 180–280 ms. */
export const motion = {
  duration: {
    pressIn: 90,
    pressOut: 160,
    pulse: 160,
    swap: 160,
    screen: 220,
    tab: 160,
    sheetIn: 260,
    sheetOut: 200,
    bar: 220,
    barOut: 150,
    /** Icon or label crossfade. */
    micro: 120,
    /** Open a restaurant, the cart or tracking. */
    push: 260,
    /** Go back. */
    pop: 200,
    toastIn: 200,
    toastOut: 150,
    /** Expressive moments only: first add, coupon, order placed, delivered. */
    success: 420,
    /** Half of one skeleton pulse. */
    skeleton: 700,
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
    /** Tab pill, switch thumb. */
    snappy: { stiffness: 420, damping: 32, mass: 1 },
    /** A sheet settling after a drag. */
    gentle: { stiffness: 260, damping: 30, mass: 1 },
    /** Tick, saved heart, first add. */
    bouncy: { stiffness: 380, damping: 20, mass: 1 },
  },
  /** Rows entering together; from the seventh on they appear at once. */
  stagger: { step: 40, max: 6 },
  distance: { rise: 12, push: 48, digit: 14 },
  /** Cards and wide buttons. */
  pressScale: 0.98,
  /** Icon buttons and ADD. */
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
