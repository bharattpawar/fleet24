import React, { useState } from 'react';
import { Animated, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { usePresence } from '../../hooks/usePresence';
import { appStyles } from '../../theme/appStyles';
import { motion } from '../../theme/motion';
import { colors, spacing } from '../../theme/tokens';

export interface NewOrderAlert {
  orderNumber: string;
  itemCount: number;
}

/**
 * Slides down over the header when an order comes in, and stays until someone answers it. It takes no
 * room of its own: a list that moves under a finger about to press Accept would hit the wrong button.
 */
export function NewOrderStrip({ alert, onView, onDismiss }: { alert: NewOrderAlert | null; onView: () => void; onDismiss: () => void }) {
  const { mounted, progress, reduced } = usePresence(alert !== null, {
    enter: motion.duration.bar,
    exit: motion.duration.barOut,
    animateFirst: true,
  });
  // The words stay while the strip leaves.
  const [shown, setShown] = useState(alert);
  if (alert && alert !== shown) setShown(alert);
  if (!mounted || !shown) return null;

  return (
    <View style={styles.clip}>
      <Animated.View
        accessibilityRole="alert"
        accessibilityLiveRegion="assertive"
        style={[
          styles.strip,
          reduced
            ? { opacity: progress }
            : { transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [-72, 0] }) }] },
        ]}
      >
        <Ionicons name="notifications" size={20} color={colors.surfaceDark} />
        <Text style={styles.text}>{`New order #${shown.orderNumber} · ${shown.itemCount} ${shown.itemCount === 1 ? 'item' : 'items'}`}</Text>
        <TouchableOpacity style={styles.view} onPress={onView} accessibilityRole="button" accessibilityLabel={`View order ${shown.orderNumber}`}>
          <Text style={styles.viewText}>View</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.close} onPress={onDismiss} accessibilityRole="button" accessibilityLabel="Dismiss new order alert">
          <Ionicons name="close" size={20} color={colors.surfaceDark} />
        </TouchableOpacity>
      </Animated.View>
    </View>
  );
}

const styles = appStyles({
  clip: { position: 'absolute', top: 0, left: 0, right: 0, minHeight: '100%', zIndex: 1, overflow: 'hidden' },
  strip: { flexGrow: 1, minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingLeft: spacing.md, backgroundColor: colors.limeAccent },
  text: { flex: 1, paddingVertical: spacing.sm, fontSize: 15, lineHeight: 20, fontWeight: '800', color: colors.surfaceDark },
  view: { minHeight: 44, minWidth: 64, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.md, borderRadius: 22, backgroundColor: colors.surfaceDark },
  viewText: { fontSize: 14, lineHeight: 20, fontWeight: '800', color: colors.textWhite },
  close: { width: 44, height: 56, alignItems: 'center', justifyContent: 'center' },
});
