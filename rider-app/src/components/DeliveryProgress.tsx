import React, { useEffect, useState } from 'react';
import { Animated, Text, View } from 'react-native';
import { appStyles } from '../theme/appStyles';
import { motion, useReducedMotion } from '../theme/motion';
import { colors, spacing } from '../theme/tokens';
import type { DeliveryStageAction } from '../utils/deliveryStage';

/** One entry per thing the rider still has to do, in the order of `nextDeliveryStep`. */
const STEPS: { action: DeliveryStageAction; words: string }[] = [
  { action: 'arrive_restaurant', words: 'Go to pickup' },
  { action: 'pickup', words: 'Collect the order' },
  { action: 'arrive_customer', words: 'Go to the customer' },
  { action: 'mark_delivered', words: 'Hand over the order' },
];

/** Four parts for the four steps, with the current one in words. Made for a dark background. */
export function DeliveryProgress({ action }: { action?: DeliveryStageAction }) {
  // No next step means the delivery is over.
  const found = STEPS.findIndex((step) => step.action === action);
  const current = found === -1 ? STEPS.length : found;
  return (
    <View>
      <View style={styles.bar} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {STEPS.map((step, index) => <Part key={step.action} isDone={index < current} isCurrent={index === current} />)}
      </View>
      {STEPS[current] && <Text style={styles.words}>Step {current + 1} of {STEPS.length}: {STEPS[current].words}</Text>}
    </View>
  );
}

function Part({ isDone, isCurrent }: { isDone: boolean; isCurrent: boolean }) {
  const reduced = useReducedMotion();
  const [fill] = useState(() => new Animated.Value(isDone ? 1 : 0));
  useEffect(() => {
    const grow = Animated.timing(fill, { toValue: isDone ? 1 : 0, duration: reduced ? 0 : motion.duration.screen, easing: motion.easing.out, useNativeDriver: motion.native });
    grow.start();
    return () => grow.stop();
  }, [fill, isDone, reduced]);
  return (
    <View style={[styles.part, isCurrent && styles.partCurrent]}>
      <Animated.View style={[styles.fill, { transform: [{ scaleX: fill }] }]} />
    </View>
  );
}

const styles = appStyles({
  bar: { flexDirection: 'row', gap: 6 },
  part: { flex: 1, height: 8, borderRadius: 4, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.22)' },
  partCurrent: { backgroundColor: 'rgba(255,255,255,0.75)' },
  fill: { flex: 1, backgroundColor: colors.limeAccent, transformOrigin: 'left' },
  words: { fontSize: 16, lineHeight: 22, fontWeight: '800', color: colors.limeAccent, marginTop: spacing.sm },
});
