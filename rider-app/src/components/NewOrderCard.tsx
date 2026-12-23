import React, { useEffect, useState } from 'react';
import { Animated, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { ActiveDeliveryDetails } from '../api/riderApi';
import { appStyles } from '../theme/appStyles';
import { motion, useReducedMotion } from '../theme/motion';
import { borderRadius, colors, elevation, spacing } from '../theme/tokens';
import { nextDeliveryStep, pickupWording } from '../utils/deliveryStage';
import { tripDistance } from '../utils/riderDisplay';
import { PressableScale } from './ui/PressableScale';

/** Tells a rider about a freshly assigned order. It stays until they open or dismiss it. */
export function NewOrderCard({ delivery, actionLabel, onAction }: { delivery: ActiveDeliveryDetails; actionLabel: string; onAction: () => void }) {
  const reduced = useReducedMotion();
  const [enter] = useState(() => new Animated.Value(0));

  useEffect(() => {
    const slide = Animated.timing(enter, { toValue: 1, duration: reduced ? 100 : motion.duration.screen, easing: motion.easing.out, useNativeDriver: motion.native });
    slide.start();
    return () => slide.stop();
  }, [enter, reduced]);

  // The app can also open in the middle of a delivery; that order is not new any more.
  if (nextDeliveryStep(delivery.status)?.action !== 'arrive_restaurant') return null;

  const distance = tripDistance(delivery.distanceKm);
  const details = [delivery.orderNumber && `Order #${delivery.orderNumber}`, distance && `${distance} trip`].filter(Boolean).join(' · ');
  return (
    <Animated.View
      accessibilityRole="alert"
      style={[styles.card, reduced ? { opacity: enter } : { transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [-160, 0] }) }] }]}
    >
      <View style={styles.row}>
        <Ionicons name="notifications" size={24} color={colors.primaryDark} />
        <Text style={styles.title}>New order</Text>
      </View>
      <Text style={styles.place}>{delivery.outlet?.name || pickupWording(delivery.vertical).place}</Text>
      {details ? <Text style={styles.text}>{details}</Text> : null}
      <Text style={styles.text}>It’s yours. Go to pickup.</Text>
      <PressableScale onPress={onAction} containerStyle={styles.target} style={styles.button}>
        <Text style={styles.buttonText}>{actionLabel}</Text>
      </PressableScale>
    </Animated.View>
  );
}

const styles = appStyles({
  card: { margin: spacing.md, padding: spacing.lg, borderRadius: borderRadius.xl, backgroundColor: colors.limeAccent, boxShadow: elevation.floating },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  title: { fontSize: 16, lineHeight: 22, fontWeight: '800', color: colors.primaryDark },
  place: { fontSize: 22, lineHeight: 28, fontWeight: '800', color: colors.primaryDark, marginTop: spacing.xs },
  text: { fontSize: 16, lineHeight: 22, fontWeight: '600', color: colors.primaryDark, marginTop: 2 },
  target: { marginTop: spacing.md },
  button: { minHeight: 56, borderRadius: borderRadius.md, backgroundColor: colors.primaryDark, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.lg },
  buttonText: { fontSize: 17, lineHeight: 23, fontWeight: '800', color: colors.textWhite },
});
