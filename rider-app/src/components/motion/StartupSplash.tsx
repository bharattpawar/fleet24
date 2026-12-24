import React, { useEffect, useState } from 'react';
import { Animated, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import metadata from '../../../assets/illustrations/startup/character-cycle.json';
import { releaseNativeSplash } from '../../utils/nativeSplash';
import { startupTiming as timing } from '../../utils/startupCycle';
import { CharacterScene } from './CharacterScene';
import { startupMotion as motion, useStartupReducedMotion } from './useStartupMotion';
import { appStyles } from '../../theme/appStyles';

const copy = metadata.role === 'rider' ? {
  label: 'Fleet24 Rider', role: 'RIDER PARTNER', tagline: 'Good rides. Great deliveries.',
} : {
  label: 'Fleet24 Restaurant', role: 'RESTAURANT PARTNER', tagline: 'Made with care. Served with joy.',
};

/**
 * Mounted once above every auth/onboarding/app route. No navigation or permission changes.
 * `isUrgent`: a delivery is running, so the rider needs the next step and not the character.
 */
export function StartupSplash({ ready, isUrgent }: { ready: boolean; isUrgent: boolean }) {
  const reduced = useStartupReducedMotion();
  const { width, height } = useWindowDimensions();
  const [gone, setGone] = useState(false), [held, setHeld] = useState(false), [timedOut, setTimedOut] = useState(false);
  const [enter] = useState(() => new Animated.Value(0)), [exit] = useState(() => new Animated.Value(0)), [veil] = useState(() => new Animated.Value(1));
  const size = Math.max(180, Math.min(width - 32, height * 0.48, 360));
  useEffect(() => {
    const hold = setTimeout(() => setHeld(true), reduced ? timing.reducedMinimum : timing.minimum);
    if (reduced) { enter.setValue(1); return () => clearTimeout(hold); }
    const entrance = Animated.timing(enter, { toValue: 1, duration: timing.entrance, easing: motion.out, useNativeDriver: motion.native, isInteraction: false });
    entrance.start();
    return () => { clearTimeout(hold); entrance.stop(); };
  }, [enter, reduced]);
  useEffect(() => { const deadline = setTimeout(() => setTimedOut(true), timing.networkDeadline); return () => clearTimeout(deadline); }, []);
  const leave = (held && (ready || timedOut)) || (ready && isUrgent);
  useEffect(() => {
    if (!leave) return;
    const isPlain = reduced || isUrgent;
    const fade = Animated.timing(veil, { toValue: 0, duration: isPlain ? 150 : timing.fade, easing: motion.standard, useNativeDriver: motion.native });
    const finish = isPlain ? fade : Animated.parallel([
      Animated.timing(exit, { toValue: 1, duration: timing.exit, easing: motion.in, useNativeDriver: motion.native }),
      Animated.sequence([Animated.delay(120), fade]),
    ]);
    finish.start(({ finished }) => { if (finished) setGone(true); });
    const fallback = setTimeout(() => setGone(true), timing.exit + timing.fade + 200);
    return () => { clearTimeout(fallback); finish.stop(); };
  }, [leave, reduced, isUrgent, exit, veil]);
  if (gone) return null;
  return <Animated.View style={[StyleSheet.absoluteFill, s.root, { opacity: veil }]} pointerEvents={leave ? 'none' : 'auto'}
    // The same colour as the phone's splash, so the change cannot be seen.
    onLayout={() => requestAnimationFrame(releaseNativeSplash)}
    accessibilityRole="progressbar" accessibilityLabel={`${copy.label} is loading`} accessibilityState={{ busy: true }}>
    <View style={[s.glow, { width: width * 1.3, height: width * 1.3, borderRadius: width, top: -width * 0.94 }]} />
    <Animated.View style={[s.content, { opacity: enter, transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [reduced ? 0 : 14, 0] }) }] }]}>
      <Animated.View style={{ transform: [{ translateX: exit.interpolate({ inputRange: [0, 1], outputRange: [0, !reduced && metadata.role === 'rider' ? 48 : 0] }) }] }}>
        <CharacterScene size={size} reduced={reduced} />
      </Animated.View>
      <Animated.View style={[s.brand, { opacity: exit.interpolate({ inputRange: [0, 0.7], outputRange: [1, 0], extrapolate: 'clamp' }) }]}>
        <Text style={[s.wordmark, { fontSize: height < 650 ? 34 : 40 }]} accessibilityRole="header">Fleet<Text style={s.wordmarkAccent}>24</Text></Text>
        <Text style={s.role}>{copy.role}</Text>
        <Text style={s.tagline}>{copy.tagline}</Text>
      </Animated.View>
    </Animated.View>
  </Animated.View>;
}

const s = appStyles({
  root: { backgroundColor: '#F3F7EE', alignItems: 'center', justifyContent: 'center', zIndex: 100, elevation: 100, overflow: 'hidden' },
  glow: { position: 'absolute', alignSelf: 'center', backgroundColor: '#E9F0DC' },
  content: { width: '100%', alignItems: 'center', paddingBottom: 24 },
  brand: { alignItems: 'center', marginTop: -8 },
  wordmark: { fontFamily: 'StartupBold', lineHeight: 48, letterSpacing: -1.2, color: '#24533F' },
  wordmarkAccent: { color: '#3F7D5C' },
  role: { fontFamily: 'StartupBold', fontSize: 14, letterSpacing: 2, color: '#24533F', marginTop: 2 },
  tagline: { fontFamily: 'StartupRegular', marginTop: 12, fontSize: 16, lineHeight: 23, color: '#4F6147', textAlign: 'center', paddingHorizontal: 16 },
});
