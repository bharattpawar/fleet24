import React, { useEffect, useState } from 'react';
import { Animated, Modal, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { usePresence } from '../hooks/usePresence';
import { appStyles } from '../theme/appStyles';
import { motion } from '../theme/motion';
import { borderRadius, colors, spacing } from '../theme/tokens';
import { Button } from './ui/Button';

/** Shown once the server has closed the order. No pay here: that reply does not say how much was earned. */
export function DeliveredSheet({ visible, orderNumber, onDone }: { visible: boolean; orderNumber: string; onDone: () => void }) {
  const { mounted, progress, reduced } = usePresence(visible, { enter: motion.duration.sheetIn, exit: motion.duration.sheetOut, animateFirst: true });
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  if (!mounted) return null;
  const slide = { transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [height, 0] }) }] };
  return (
    <Modal transparent visible animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={onDone}>
      <View style={styles.root}>
        <Animated.View style={[styles.scrim, { opacity: progress }]} />
        <Animated.View role="dialog" aria-modal accessibilityViewIsModal accessibilityLabel="Delivered" style={[styles.sheet, { paddingBottom: insets.bottom + spacing.xl }, reduced ? { opacity: progress } : slide]}>
          <View accessibilityLiveRegion="polite" style={styles.message}>
            <Tick reduced={reduced} />
            <Text accessibilityRole="header" style={styles.title}>Delivered</Text>
            <Text style={styles.order}>Order #{orderNumber}</Text>
          </View>
          <Button title="Done" variant="onDark" height={64} onPress={onDone} />
        </Animated.View>
      </View>
    </Modal>
  );
}

function Tick({ reduced }: { reduced: boolean }) {
  const [scale] = useState(() => new Animated.Value(reduced ? 1 : 0.4));
  useEffect(() => {
    if (reduced) {
      scale.setValue(1);
      return;
    }
    const pop = Animated.spring(scale, { toValue: 1, delay: 160, ...motion.spring.bouncy, useNativeDriver: motion.native });
    pop.start();
    return () => pop.stop();
  }, [reduced, scale]);
  return (
    <Animated.View style={[styles.tick, { transform: [{ scale }] }]}>
      <Ionicons name="checkmark" size={52} color={colors.primaryDark} />
    </Animated.View>
  );
}

const styles = appStyles({
  root: { flex: 1, justifyContent: 'flex-end' },
  scrim: { ...StyleSheet.absoluteFill, backgroundColor: colors.scrim },
  sheet: { width: '100%', maxWidth: 680, alignSelf: 'center', paddingHorizontal: spacing.xl, paddingTop: spacing.xxxl, gap: spacing.xxl, borderTopLeftRadius: borderRadius.xl, borderTopRightRadius: borderRadius.xl, backgroundColor: colors.primaryDark },
  message: { alignItems: 'center' },
  tick: { width: 88, height: 88, borderRadius: 44, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.limeAccent },
  title: { fontSize: 30, lineHeight: 38, fontWeight: '800', color: colors.textWhite, marginTop: spacing.lg },
  order: { fontSize: 18, lineHeight: 26, fontWeight: '600', color: colors.textWhite, marginTop: spacing.xs },
});
