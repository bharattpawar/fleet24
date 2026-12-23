import React, { useEffect, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppActive } from '../hooks/useAppActive';
import type { GpsStatus } from '../services/locationService';
import { appStyles } from '../theme/appStyles';
import { motion, useReducedMotion } from '../theme/motion';
import { borderRadius, colors, elevation, spacing } from '../theme/tokens';
import { gpsState } from '../utils/riderDisplay';

interface RiderStatusCardProps {
  isOnline: boolean;
  /** The server has not confirmed a change yet; the card keeps the old state until it does. */
  isUpdating: boolean;
  gpsStatus: GpsStatus;
  isConnected: boolean;
  isPreview: boolean;
}

/** Online or offline, said once in large words. The two looks are stacked and crossfade. */
export function RiderStatusCard(props: RiderStatusCardProps) {
  const { isOnline } = props;
  const reduced = useReducedMotion();
  const [online] = useState(() => new Animated.Value(isOnline ? 1 : 0));

  useEffect(() => {
    const fade = Animated.timing(online, {
      toValue: isOnline ? 1 : 0,
      duration: reduced ? 100 : motion.duration.screen,
      easing: motion.easing.standard,
      useNativeDriver: motion.native,
    });
    fade.start();
    return () => fade.stop();
  }, [online, isOnline, reduced]);

  return (
    <View style={styles.wrap}>
      <Face {...props} face="offline" shown={!isOnline} opacity={online.interpolate({ inputRange: [0, 1], outputRange: [1, 0] })} />
      <Face {...props} face="online" shown={isOnline} opacity={online} />
    </View>
  );
}

function Face({ face, shown, opacity, isUpdating, gpsStatus, isConnected, isPreview }: RiderStatusCardProps & {
  face: 'online' | 'offline';
  shown: boolean;
  opacity: Animated.Value | Animated.AnimatedInterpolation<number>;
}) {
  const online = face === 'online';
  const gps = gpsState(gpsStatus);
  const waiting = online && shown && !isUpdating && !gps.isOff;
  const text = isUpdating
    ? 'Updating…'
    : !online
      ? 'Go online to get orders'
      : gps.isOff
        ? 'You won’t get orders until location is on'
        : 'Waiting for the next order';

  return (
    <Animated.View
      style={[styles.card, online ? styles.online : styles.offline, !shown && StyleSheet.absoluteFill, { opacity }]}
      accessibilityElementsHidden={!shown}
      importantForAccessibility={shown ? 'auto' : 'no-hide-descendants'}
      aria-hidden={!shown}
      pointerEvents={shown ? 'auto' : 'none'}
    >
      <View style={styles.row}>
        <View style={styles.dotBox}>
          {waiting && <WaitingRing />}
          <View style={[styles.dot, online ? styles.dotOnline : styles.dotOffline]} />
        </View>
        <View style={styles.copy} accessibilityLiveRegion={shown ? 'polite' : 'none'}>
          <Text style={[styles.title, online && styles.dark]}>{online ? 'You’re online' : 'You’re offline'}</Text>
          <Text style={[styles.text, online && styles.dark]}>{text}</Text>
        </View>
      </View>
      <View style={styles.chips}>
        <Chip ok={gps.isGood} label={gps.label} online={online} />
        <Chip ok={isConnected || isPreview} label={isPreview ? 'Preview mode' : isConnected ? 'Connected' : 'Reconnecting'} online={online} />
      </View>
    </Animated.View>
  );
}

function Chip({ ok, label, online }: { ok: boolean; label: string; online: boolean }) {
  const color = online ? colors.primaryDark : colors.textWhite;
  return (
    <View style={[styles.chip, online && styles.chipOnline]}>
      <Ionicons name={ok ? 'checkmark-circle' : 'alert-circle-outline'} size={18} color={color} />
      <Text style={[styles.chipText, { color }]}>{label}</Text>
    </View>
  );
}

/** One slow ring while an online rider waits. It stops in the background and under reduced motion. */
function WaitingRing() {
  const reduced = useReducedMotion();
  const active = useAppActive();
  const [ring] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (reduced || !active) return;
    const loop = Animated.loop(Animated.timing(ring, {
      toValue: 1,
      duration: motion.duration.waiting,
      easing: motion.easing.out,
      useNativeDriver: motion.native,
      isInteraction: false,
    }));
    loop.start();
    return () => {
      loop.stop();
      ring.setValue(0);
    };
  }, [ring, reduced, active]);

  if (reduced) return null;
  return (
    <Animated.View
      style={[styles.ring, {
        opacity: ring.interpolate({ inputRange: [0, 1], outputRange: [0.5, 0] }),
        transform: [{ scale: ring.interpolate({ inputRange: [0, 1], outputRange: [1, 1.3] }) }],
      }]}
    />
  );
}

const styles = appStyles({
  wrap: { borderRadius: borderRadius.xl, boxShadow: elevation.floating },
  card: { padding: spacing.lg, borderRadius: borderRadius.xl, gap: spacing.md },
  offline: { backgroundColor: colors.surfaceDark },
  online: { backgroundColor: colors.limeAccent },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  dotBox: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', width: 34, height: 34, borderRadius: 17, backgroundColor: colors.online },
  dot: { width: 22, height: 22, borderRadius: 11, borderWidth: 4 },
  dotOffline: { backgroundColor: colors.offline, borderColor: 'rgba(255,255,255,0.35)' },
  dotOnline: { backgroundColor: colors.online, borderColor: colors.surface },
  copy: { flex: 1, minWidth: 0 },
  title: { fontSize: 22, lineHeight: 28, fontWeight: '800', color: colors.textWhite },
  text: { fontSize: 16, lineHeight: 22, fontWeight: '600', color: colors.textWhite },
  dark: { color: colors.primaryDark },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: borderRadius.full, backgroundColor: 'rgba(255,255,255,0.14)' },
  chipOnline: { backgroundColor: 'rgba(255,255,255,0.65)' },
  chipText: { fontSize: 14, lineHeight: 19, fontWeight: '600' },
});
