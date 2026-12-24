import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Animated, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { usePresence } from '../../hooks/usePresence';
import { useIsActive } from '../../navigation/LayerStack';
import { appStyles } from '../../theme/appStyles';
import { motion, useReducedMotion } from '../../theme/motion';
import { borderRadius, colors, spacing } from '../../theme/tokens';
import { cardPrice } from '../../utils/money';
import { Button } from '../Button';
import { Skeleton, SkeletonGroup } from '../ui/Skeleton';

/** The tracking page before its data arrives, in the same shape. */
export function TrackingSkeleton({ top, mapHeight, onBack }: { top: number; mapHeight: number; onBack: () => void }) {
  return (
    <View style={styles.page}>
      <View style={[styles.skeletonHero, { paddingTop: top + spacing.sm }]}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Go back" onPress={onBack} style={styles.back}>
          <Ionicons name="arrow-back" size={22} color={colors.surface} />
        </TouchableOpacity>
      </View>
      <SkeletonGroup>
        <Skeleton height={mapHeight} radius={0} />
        <View style={styles.skeletonCards}>
          <Skeleton height={76} radius={borderRadius.lg} />
          <Skeleton height={132} radius={borderRadius.lg} />
        </View>
      </SkeletonGroup>
    </View>
  );
}

interface Rider {
  fullName: string | null;
  vehicleType: string;
  vehicleNumber: string | null;
}

/** "Finding a rider" until there is one; then the rider's card rises into its place. */
export function RiderCard({ rider, waiting, locationMinutes }: {
  rider: Rider | null;
  waiting: string;
  /** Minutes since the rider's position was last known, or null when it never was. */
  locationMinutes: number | null;
}) {
  const { progress, reduced } = usePresence(rider !== null, { enter: motion.duration.bar, exit: 0 });
  if (!rider) {
    return (
      <View style={[styles.row, styles.waiting]}>
        <ActivityIndicator size="small" color={colors.primary} />
        <Text style={styles.waitingText}>{waiting}</Text>
      </View>
    );
  }
  return (
    <Animated.View
      style={[
        styles.row,
        styles.card,
        { opacity: progress },
        !reduced && { transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [motion.distance.rise, 0] }) }] },
      ]}
    >
      <View style={styles.avatar}><Ionicons name="person" size={22} color={colors.surface} /></View>
      <View style={styles.grow}>
        <Text style={styles.title}>{rider.fullName || 'Fleet24 Rider'}</Text>
        <Text style={styles.small}>{[rider.vehicleType[0]?.toUpperCase() + rider.vehicleType.slice(1).toLowerCase(), rider.vehicleNumber].filter(Boolean).join(' · ')}</Text>
        {locationMinutes !== null && (
          <Text style={styles.small}>{locationMinutes < 1 ? 'Location updated just now' : `Last updated ${locationMinutes} min ago`}</Text>
        )}
      </View>
    </Animated.View>
  );
}

export interface OrderRefund {
  amount: string | number;
  status: 'pending' | 'processed' | 'failed' | string;
}

const refundText = ({ amount, status }: OrderRefund) => {
  const money = cardPrice(Number(amount));
  if (status === 'processed') return `${money} has been refunded.`;
  if (status === 'failed') return `The refund of ${money} needs review. Our team will look into it.`;
  return `A refund of ${money} is in progress.`;
};

/** What the page says once there is nothing left to follow. */
export function TrackingEnd({ delivered, reason, refund, onRate }: { delivered: boolean; reason?: string | null; refund?: OrderRefund | null; onRate: () => void }) {
  if (delivered) {
    return (
      <View style={[styles.card, styles.end]}>
        <Pop><Ionicons name="checkmark-circle" size={64} color={colors.primary} /></Pop>
        <Text accessibilityRole="header" style={styles.endTitle}>Delivered</Text>
        <Text style={styles.endText}>How was your order?</Text>
        <Button title="Rate your order" onPress={onRate} style={styles.endButton} />
      </View>
    );
  }
  return (
    <View style={[styles.end, styles.cancelled]} accessibilityRole="alert">
      <Ionicons name="close-circle" size={48} color={colors.error} />
      <Text accessibilityRole="header" style={styles.endTitle}>Order cancelled</Text>
      {reason ? <Text style={styles.endText}>{reason}</Text> : null}
      <Text style={styles.endText}>{refund ? refundText(refund) : 'See Orders for the payment and refund status.'}</Text>
    </View>
  );
}

function Pop({ children }: { children: React.ReactNode }) {
  const reduced = useReducedMotion();
  const [scale] = useState(() => new Animated.Value(0.6));
  useEffect(() => {
    if (reduced) { scale.setValue(1); return; }
    const pop = Animated.spring(scale, { toValue: 1, ...motion.spring.bouncy, useNativeDriver: motion.native });
    pop.start();
    return () => pop.stop();
  }, [reduced, scale]);
  return <Animated.View style={{ transform: [{ scale }] }}>{children}</Animated.View>;
}

export function TrackingSteps({ steps, current }: { steps: { label: string; desc: string }[]; current: number }) {
  // Only a step reached while the page is open pops; the earlier ones are simply there.
  const [startedAt] = useState(current);
  return (
    <View style={styles.card}>
      <Text accessibilityRole="header" style={styles.stepsTitle}>Delivery progress</Text>
      {steps.map((step, index) => {
        const done = current >= index;
        const isCurrent = current === index && index < steps.length - 1;
        const tick = <Ionicons name="checkmark" size={12} color={colors.surface} />;
        return (
          <View key={step.label} style={styles.step} accessible accessibilityLabel={`${step.label}, ${isCurrent ? 'now' : done ? 'done' : 'not yet'}`}>
            <View style={styles.stepMark}>
              <View style={[styles.dot, done && styles.dotDone]}>
                {isCurrent && <Pulse />}
                {done ? (index > startedAt ? <Pop>{tick}</Pop> : tick) : <View style={styles.dotInner} />}
              </View>
              {index < steps.length - 1 && <View style={[styles.line, current > index && styles.lineDone]} />}
            </View>
            <View style={styles.stepText}>
              <Text style={[styles.stepLabel, done && styles.stepDone]}>{step.label}</Text>
              <Text style={styles.small}>{step.desc}</Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

/** A soft ring around the current step. */
function Pulse() {
  const reduced = useReducedMotion();
  const active = useIsActive();
  const [opacity] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (reduced || !active) return;
    const step = (toValue: number) => Animated.timing(opacity, { toValue, duration: motion.duration.skeleton, easing: motion.easing.standard, useNativeDriver: motion.native, isInteraction: false });
    const loop = Animated.loop(Animated.sequence([step(0.4), step(1)]));
    loop.start();
    return () => loop.stop();
  }, [active, opacity, reduced]);
  return <Animated.View style={[styles.pulse, { opacity }]} />;
}

const DOT = 20;
const RING = 4;

const styles = appStyles({
  page: { flex: 1, backgroundColor: colors.background },
  skeletonHero: { minHeight: 116, paddingHorizontal: spacing.md, backgroundColor: colors.primary },
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  skeletonCards: { padding: spacing.lg, gap: spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  grow: { flex: 1, minWidth: 0 },
  card: { padding: spacing.lg, backgroundColor: colors.surface, borderRadius: borderRadius.lg, borderWidth: 1, borderColor: colors.border },
  waiting: { padding: spacing.lg, backgroundColor: colors.surfaceGreen, borderRadius: borderRadius.lg },
  waitingText: { flex: 1, fontSize: 14, lineHeight: 20, color: colors.textPrimary },
  avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 16, lineHeight: 21, fontWeight: '700', color: colors.textPrimary },
  small: { fontSize: 12, lineHeight: 17, color: colors.textSecondary },
  end: { alignItems: 'center', gap: spacing.xs },
  cancelled: { padding: spacing.lg, borderRadius: borderRadius.lg, backgroundColor: colors.errorSurface },
  endTitle: { fontSize: 20, lineHeight: 26, fontWeight: '800', color: colors.textPrimary },
  endText: { fontSize: 14, lineHeight: 20, color: colors.textPrimary, textAlign: 'center' },
  endButton: { alignSelf: 'stretch', marginTop: spacing.md },
  stepsTitle: { fontSize: 16, lineHeight: 21, fontWeight: '700', color: colors.textPrimary, marginBottom: spacing.md },
  step: { flexDirection: 'row', gap: spacing.md, minHeight: 52 },
  stepMark: { alignItems: 'center', width: 28 },
  dot: { width: DOT, height: DOT, borderRadius: DOT / 2, borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.surfaceMuted, alignItems: 'center', justifyContent: 'center' },
  dotDone: { backgroundColor: colors.primary, borderColor: colors.primary },
  dotInner: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.border },
  pulse: { position: 'absolute', width: DOT + RING * 2, height: DOT + RING * 2, borderRadius: DOT / 2 + RING, borderWidth: RING - 1, borderColor: colors.citrusLime },
  line: { width: 2, flex: 1, marginVertical: 2, backgroundColor: colors.border },
  lineDone: { backgroundColor: colors.primary },
  stepText: { flex: 1, paddingBottom: spacing.sm },
  stepLabel: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.textSecondary },
  stepDone: { color: colors.textPrimary },
});
