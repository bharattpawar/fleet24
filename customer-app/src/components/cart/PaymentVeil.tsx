import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Animated, AppState, StyleSheet, Text } from 'react-native';
import { usePresence } from '../../hooks/usePresence';
import { appStyles } from '../../theme/appStyles';
import { motion } from '../../theme/motion';
import { colors, spacing } from '../../theme/tokens';

/** Covers the cart, but not its back button, while the order and its payment page are being made. */
export function PaymentVeil({ visible }: { visible: boolean }) {
  const { mounted, progress } = usePresence(visible, { enter: motion.duration.swap, exit: motion.duration.micro });
  // Coming back from the payment page means the payment is being checked, not opened.
  const [returned, setReturned] = useState(false);
  if (!visible && !mounted && returned) setReturned(false);
  useEffect(() => {
    if (!visible) return;
    const subscription = AppState.addEventListener('change', (state) => { if (state === 'active') setReturned(true); });
    return () => subscription.remove();
  }, [visible]);
  if (!mounted) return null;
  return (
    <Animated.View style={[styles.veil, { opacity: progress }]} accessibilityRole="alert" accessibilityLiveRegion="polite">
      <ActivityIndicator size="large" color={colors.primary} />
      <Text style={styles.text}>{returned ? 'Checking your payment…' : 'Opening secure payment…'}</Text>
    </Animated.View>
  );
}

const styles = appStyles({
  veil: { ...StyleSheet.absoluteFill, zIndex: 20, elevation: 20, backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center', gap: spacing.lg },
  text: { fontSize: 16, lineHeight: 21, fontWeight: '600', color: colors.textPrimary },
});
