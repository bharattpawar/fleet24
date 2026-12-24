import React, { useEffect, useState } from 'react';
import { Animated, Text, View } from 'react-native';
import type { CartItem } from '../../context/CartContext';
import { appStyles } from '../../theme/appStyles';
import { motion, useReducedMotion } from '../../theme/motion';
import { colors, spacing } from '../../theme/tokens';
import { billPrice, cardPrice } from '../../utils/money';
import { Button } from '../Button';
import { QuantityStepper } from '../QuantityStepper';
import { ChangingText } from '../ui/ChangingText';

const SLIDE = -48;

interface Props {
  items: CartItem[];
  onIncrement: (item: CartItem) => void;
  onDecrement: (item: CartItem) => void;
  onRemove: (item: CartItem) => void;
}

/** The rows of the cart. A removed row slides away; the cart itself has already changed. */
export function CartItems({ items, onIncrement, onDecrement, onRemove }: Props) {
  const reduced = useReducedMotion();
  const [previous, setPrevious] = useState(items);
  const [leaving, setLeaving] = useState<{ item: CartItem; index: number }[]>([]);

  if (previous !== items) {
    setPrevious(items);
    // A line gets a new id when the server confirms it, so rows are matched by what they hold.
    const has = (list: CartItem[], item: CartItem) => list.some((other) => other.menuItemId === item.menuItemId);
    const gone = previous.map((item, index) => ({ item, index })).filter(({ item }) => !has(items, item));
    const still = leaving.filter(({ item }) => !has(items, item) && !gone.some((row) => row.item.menuItemId === item.menuItemId));
    if (!reduced && (gone.length || still.length !== leaving.length)) setLeaving([...still, ...gone]);
  }

  const rows = items.map((item) => ({ key: item.id, item, leaves: false }));
  for (const { item, index } of leaving) rows.splice(Math.min(index, rows.length), 0, { key: `leaving-${item.menuItemId}`, item, leaves: true });

  return (
    <View>
      {rows.map(({ key, item, leaves }, index) => {
        const row = <Row item={item} last={index === rows.length - 1} onIncrement={() => onIncrement(item)} onDecrement={() => onDecrement(item)} onRemove={() => onRemove(item)} />;
        return leaves
          ? <Leaving key={key} onDone={() => setLeaving((list) => list.filter((other) => other.item.menuItemId !== item.menuItemId))}>{row}</Leaving>
          : <React.Fragment key={key}>{row}</React.Fragment>;
      })}
    </View>
  );
}

function Leaving({ children, onDone }: { children: React.ReactNode; onDone: () => void }) {
  const [progress] = useState(() => new Animated.Value(0));
  const [done] = useState(() => onDone);
  useEffect(() => {
    const animation = Animated.timing(progress, { toValue: 1, duration: motion.duration.swap, easing: motion.easing.in, useNativeDriver: motion.native });
    animation.start(({ finished }) => { if (finished) done(); });
    return () => animation.stop();
  }, [done, progress]);
  return (
    <Animated.View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }),
        transform: [{ translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [0, SLIDE] }) }],
      }}
    >
      {children}
    </Animated.View>
  );
}

function Row({ item, last, onIncrement, onDecrement, onRemove }: { item: CartItem; last: boolean; onIncrement: () => void; onDecrement: () => void; onRemove: () => void }) {
  const unavailable = item.isAvailable === false;
  return (
    <View style={[styles.row, last && styles.last]}>
      <View style={[styles.info, unavailable && styles.greyed]}>
        <Text style={styles.name} numberOfLines={2}>{item.name}</Text>
        {item.packSize ? <Text style={styles.small}>{item.packSize}</Text> : null}
        <Text style={styles.small}>
          {cardPrice(item.unitPrice)} each
          {item.originalUnitPrice != null && item.originalUnitPrice > item.unitPrice && (
            <Text style={styles.struck}>  {cardPrice(item.originalUnitPrice)}</Text>
          )}
          {item.discountLabel ? <Text style={styles.discount}>  {item.discountLabel}</Text> : null}
        </Text>
      </View>
      {unavailable ? (
        <View style={styles.unavailable}>
          <Text style={styles.reason}>Not available now</Text>
          <Button title="Remove" variant="secondary" size="sm" onPress={onRemove} />
        </View>
      ) : (
        <View style={styles.actions}>
          <QuantityStepper quantity={item.quantity} itemName={item.name} onIncrement={onIncrement} onDecrement={onDecrement} />
          <ChangingText value={billPrice(item.totalPrice)} style={styles.total} />
        </View>
      )}
    </View>
  );
}

const styles = appStyles({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.borderLight },
  last: { borderBottomWidth: 0 },
  info: { flex: 1, minWidth: 0, gap: 2 },
  greyed: { opacity: 0.5 },
  name: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.textPrimary },
  small: { fontSize: 12, lineHeight: 17, color: colors.textSecondary },
  struck: { textDecorationLine: 'line-through', color: colors.textMuted },
  discount: { color: colors.success, fontWeight: '700' },
  actions: { alignItems: 'flex-end', gap: spacing.xs },
  total: { fontSize: 14, lineHeight: 20, fontWeight: '800', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  unavailable: { alignItems: 'flex-end', gap: spacing.xs },
  reason: { fontSize: 12, lineHeight: 17, fontWeight: '600', color: colors.error },
});
