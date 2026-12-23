import { appStyles } from '../theme/appStyles';
import React, { useEffect, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { colors, borderRadius, elevation, spacing } from '../theme/tokens';
import { motion, useReducedMotion } from '../theme/motion';
import { PressableScale } from './ui/PressableScale';

const WIDTH = 104;
const HEIGHT = 44;
const ADD_OUT = 80;
/** The box never changes size, so its text may only grow this much. */
const MAX_TEXT_SCALE = 1.3;
/** "Out of stock" already fills the box, so it can grow only a little. */
const MAX_LABEL_SCALE = 1.1;

interface QuantityStepperProps {
  quantity: number;
  /** Adds the first one. Not needed where the quantity is never 0, as in the cart. */
  onAdd?: () => void;
  onIncrement: () => void;
  onDecrement: () => void;
  disabled?: boolean;
  /** Names the item for screen readers. */
  itemName?: string;
  /** Shown instead of the control when the item cannot be ordered, e.g. "Out of stock". */
  unavailableLabel?: string;
  /** Takes the width of its parent instead of 104. */
  fill?: boolean;
}

/** ADD that turns into − 1 + in place. It answers the tap at once and never waits for the server. */
export const QuantityStepper: React.FC<QuantityStepperProps> = ({
  quantity,
  onAdd,
  onIncrement,
  onDecrement,
  disabled = false,
  itemName,
  unavailableLabel,
  fill = false,
}) => {
  const box = [styles.box, fill && styles.fill];
  if (unavailableLabel) {
    return (
      <View style={[box, styles.unavailable]}>
        <Text style={styles.unavailableText} numberOfLines={1} maxFontSizeMultiplier={MAX_LABEL_SCALE}>{unavailableLabel}</Text>
      </View>
    );
  }
  return (
    <View style={box}>
      <Swap showCount={quantity > 0} quantity={quantity} render={(count, leaving) => count > 0 ? (
        <View style={styles.stepper}>
          <PressableScale
            size="small"
            haptic="light"
            containerStyle={styles.side}
            style={styles.sideInner}
            onPress={onDecrement}
            accessibilityLabel={itemName ? `Remove one ${itemName}` : 'Remove one'}
            disabled={disabled || leaving}
            hitSlop={{ top: 4, bottom: 4, left: 4 }}
          >
            <Text style={styles.sideText} maxFontSizeMultiplier={MAX_TEXT_SCALE}>−</Text>
          </PressableScale>
          <RollingNumber value={count} />
          <PressableScale
            size="small"
            haptic="light"
            containerStyle={styles.side}
            style={styles.sideInner}
            onPress={onIncrement}
            accessibilityLabel={itemName ? `Add one more ${itemName}` : 'Add one more'}
            disabled={disabled || leaving}
            hitSlop={{ top: 4, bottom: 4, right: 4 }}
          >
            <Text style={styles.sideText} maxFontSizeMultiplier={MAX_TEXT_SCALE}>+</Text>
          </PressableScale>
        </View>
      ) : (
        <PressableScale
          size="small"
          haptic="light"
          containerStyle={styles.layerFill}
          style={styles.add}
          onPress={onAdd ?? onIncrement}
          accessibilityLabel={itemName ? `Add ${itemName} to cart` : 'Add to cart'}
          disabled={disabled || leaving}
          hitSlop={4}
        >
          <Text style={styles.addText} maxFontSizeMultiplier={MAX_TEXT_SCALE}>ADD</Text>
        </PressableScale>
      )} />
    </View>
  );
};

/** Crossfades between ADD and the counter. The one that is leaving cannot be tapped or read out. */
function Swap({ showCount, quantity, render }: {
  showCount: boolean;
  quantity: number;
  render: (quantity: number, leaving: boolean) => React.ReactNode;
}) {
  const reduced = useReducedMotion();
  // A fresh value per swap: the first frame is already the start of the animation.
  const [swap, setSwap] = useState(() => ({ showCount, progress: new Animated.Value(1), running: false }));
  if (swap.showCount !== showCount) setSwap({ showCount, progress: new Animated.Value(reduced ? 1 : 0), running: !reduced });
  // What the counter showed last, for while it fades away.
  const [lastQuantity, setLastQuantity] = useState(quantity);
  if (quantity > 0 && quantity !== lastQuantity) setLastQuantity(quantity);

  useEffect(() => {
    if (!swap.running) return;
    const animation = Animated.timing(swap.progress, { toValue: 1, duration: motion.duration.swap, easing: motion.easing.out, useNativeDriver: motion.native });
    animation.start(({ finished }) => {
      if (finished) setSwap((current) => (current.progress === swap.progress ? { ...current, running: false } : current));
    });
    return () => animation.stop();
  }, [swap]);

  const entering = {
    opacity: swap.progress,
    ...(swap.showCount && { transform: [{ scale: swap.progress.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) }] }),
  };
  // ADD is gone after 80 ms; the counter leaves in 120 ms.
  const goneAt = (swap.showCount ? ADD_OUT : motion.duration.micro) / motion.duration.swap;
  const leaving = { opacity: swap.progress.interpolate({ inputRange: [0, goneAt, 1], outputRange: [1, 0, 0] }) };

  return (
    <>
      {swap.running && (
        <Animated.View key={`${!swap.showCount}`} style={[styles.layer, leaving]} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {render(swap.showCount ? 0 : lastQuantity, true)}
        </Animated.View>
      )}
      <Animated.View key={`${swap.showCount}`} style={[styles.layer, entering]}>
        {render(swap.showCount ? Math.max(quantity, 1) : 0, false)}
      </Animated.View>
    </>
  );
}

/** The old digit leaves upwards and the new one follows; the other way round when it goes down. */
function RollingNumber({ value }: { value: number }) {
  const reduced = useReducedMotion();
  const [roll, setRoll] = useState(() => ({ value, previous: null as number | null, progress: new Animated.Value(1) }));
  if (roll.value !== value) setRoll({ value, previous: reduced ? null : roll.value, progress: new Animated.Value(reduced ? 1 : 0) });

  useEffect(() => {
    if (roll.previous === null) return;
    const animation = Animated.timing(roll.progress, { toValue: 1, duration: motion.duration.swap, easing: motion.easing.out, useNativeDriver: motion.native });
    animation.start(({ finished }) => {
      if (finished) setRoll((current) => (current.progress === roll.progress ? { ...current, previous: null } : current));
    });
    return () => animation.stop();
  }, [roll]);

  const travel = roll.previous !== null && roll.previous > roll.value ? -motion.distance.digit : motion.distance.digit;
  const move = (from: number, to: number) => ({ transform: [{ translateY: roll.progress.interpolate({ inputRange: [0, 1], outputRange: [from, to] }) }] });

  return (
    <View style={styles.number}>
      {roll.previous !== null && (
        <Animated.Text
          style={[styles.numberText, styles.numberLeaving, { opacity: roll.progress.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) }, move(0, -travel)]}
          maxFontSizeMultiplier={MAX_TEXT_SCALE}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          {roll.previous}
        </Animated.Text>
      )}
      <Animated.Text
        style={[styles.numberText, roll.previous !== null && { opacity: roll.progress }, move(travel, 0)]}
        maxFontSizeMultiplier={MAX_TEXT_SCALE}
        accessibilityLiveRegion="polite"
      >
        {roll.value}
      </Animated.Text>
    </View>
  );
}

const styles = appStyles({
  box: { width: WIDTH, height: HEIGHT, borderRadius: borderRadius.md },
  fill: { width: '100%' },
  layer: { ...StyleSheet.absoluteFill },
  layerFill: { flex: 1 },
  add: { flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: borderRadius.md, borderWidth: 1, borderColor: colors.primary, backgroundColor: colors.surface, boxShadow: elevation.raised },
  addText: { fontSize: 14, lineHeight: 20, fontWeight: '800', letterSpacing: 0.4, color: colors.primary },
  stepper: { flex: 1, flexDirection: 'row', alignItems: 'center', borderRadius: borderRadius.md, backgroundColor: colors.primary },
  side: { width: 40, height: HEIGHT },
  sideInner: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  sideText: { fontSize: 20, lineHeight: 24, fontWeight: '600', color: colors.surface },
  number: { flex: 1, height: HEIGHT, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  // Its own width, so two digits are never squeezed between the buttons.
  numberText: { minWidth: 24, flexShrink: 0, textAlign: 'center', fontSize: 16, lineHeight: 21, fontWeight: '800', color: colors.surface, fontVariant: ['tabular-nums'] },
  numberLeaving: { position: 'absolute' },
  unavailable: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.xs, backgroundColor: colors.surfaceMuted },
  unavailableText: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.textSecondary },
});
