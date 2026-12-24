/**
 * React Native pieces the shared UI needs, for specs that mock 'react-native' themselves.
 * Spread it first so a spec's own entries win. Animations finish as soon as they start.
 */
class Value {
  constructor(value) {
    this.value = value;
  }
  setValue(value) {
    this.value = value;
  }
  interpolate() {
    return 0;
  }
  stopAnimation(callback) {
    if (callback) callback(this.value);
  }
}

const finish = (callback) => callback && callback({ finished: true });
const settle = (value, { toValue }) => ({
  start: (callback) => {
    value.setValue(toValue);
    finish(callback);
  },
  stop: () => {},
});
const group = (animations = []) => ({
  start: (callback) => {
    animations.forEach((animation) => animation.start());
    finish(callback);
  },
  stop: () => {},
});
const same = (easing) => easing;

module.exports = {
  Platform: { OS: 'ios', select: (options) => options.ios ?? options.default },
  Animated: {
    View: 'View',
    Text: 'Text',
    Value,
    add: () => 0,
    multiply: () => 0,
    timing: settle,
    spring: settle,
    delay: () => group(),
    parallel: group,
    sequence: group,
    loop: () => ({ start: () => {}, stop: () => {} }),
    event: () => () => {},
  },
  Easing: {
    linear: same,
    quad: same,
    cubic: same,
    ease: same,
    in: same,
    out: same,
    inOut: same,
    bezier: () => same,
  },
  AccessibilityInfo: {
    isReduceMotionEnabled: async () => false,
    addEventListener: () => ({ remove: () => {} }),
    announceForAccessibility: () => {},
    sendAccessibilityEvent: () => {},
  },
  PanResponder: { create: (handlers) => ({ panHandlers: handlers }) },
  BackHandler: { addEventListener: () => ({ remove: () => {} }), exitApp: () => {} },
  Keyboard: { dismiss: () => {} },
  Modal: 'Modal',
  KeyboardAvoidingView: 'KeyboardAvoidingView',
};
