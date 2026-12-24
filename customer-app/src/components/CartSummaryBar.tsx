import { appStyles } from '../theme/appStyles';
import React, { createContext, useContext, useEffect, useState } from 'react';
import { Animated, Text, View } from 'react-native';
import { colors, borderRadius, elevation, spacing } from '../theme/tokens';
import { motion } from '../theme/motion';
import { Ionicons } from '@expo/vector-icons';
import { useCart } from '../context/CartContext';
import { useSection } from '../context/SectionContext';
import { cardPrice } from '../utils/money';
import { usePresence } from '../hooks/usePresence';
import { PressableScale } from './ui/PressableScale';

const HEIGHT = 60;
const TRAVEL = 72;

/** True when the food cart and the grocery cart both have something in them. */
export const TwoCartsContext = createContext(false);

interface CartSummaryBarProps {
  onPress: () => void;
  bottomOffset?: number;
}

interface BarContent {
  count: string;
  total: string;
  /** The total is the last confirmed one, while a change is still being confirmed. */
  dimmed: boolean;
  place: string | null;
  itemCount: number;
}

export const CartSummaryBar: React.FC<CartSummaryBarProps> = ({ onPress, bottomOffset = spacing.md }) => {
  const { cart, isSyncing, guestSync, unconfirmedAdds } = useCart();
  const section = useSection();
  const twoCarts = useContext(TwoCartsContext);
  const unresolvedCount = guestSync.unresolved.length + unconfirmedAdds.length;
  const hasItems = !!cart && cart.items.length > 0;
  const visible = hasItems || unresolvedCount > 0;
  const [startedVisible] = useState(visible);

  // The total of a cart still being confirmed is only an estimate, so the last confirmed one stays, dimmed.
  const confirmedTotal = hasItems && !isSyncing && unconfirmedAdds.length === 0 ? cart.totalPayable : null;
  const [lastTotal, setLastTotal] = useState<{ outletId: string; amount: number } | null>(null);
  if (!hasItems) {
    if (lastTotal) setLastTotal(null);
  } else if (confirmedTotal !== null && (lastTotal?.amount !== confirmedTotal || lastTotal.outletId !== cart.outletId)) {
    setLastTotal({ outletId: cart.outletId, amount: confirmedTotal });
  }

  const describe = (): BarContent => {
    const base = { itemCount: hasItems ? cart.itemCount : 0, dimmed: false };
    const place = hasItems && twoCarts ? `${section === 'grocery' ? 'Grocery' : 'Food'} · ${cart.restaurantName}` : null;
    const count = hasItems ? `${cart.itemCount} ${cart.itemCount === 1 ? 'ITEM' : 'ITEMS'}` : `${unresolvedCount} TO CONFIRM`;
    if (!hasItems || unconfirmedAdds.length > 0) return { ...base, count, place, total: 'Needs attention' };
    if (!isSyncing) return { ...base, count, place, total: cardPrice(cart.totalPayable) };
    if (lastTotal && lastTotal.outletId === cart.outletId) return { ...base, count, place, total: cardPrice(lastTotal.amount), dimmed: true };
    return { ...base, count, place, total: 'Updating…' };
  };

  // While the bar slides away the cart is already empty: keep showing what it last held.
  const content = visible ? describe() : null;
  const [lastContent, setLastContent] = useState(content);
  if (content && JSON.stringify(content) !== JSON.stringify(lastContent)) setLastContent(content);
  const shown = content ?? lastContent;

  const { mounted, progress, reduced } = usePresence(visible, { enter: motion.duration.bar, exit: motion.duration.barOut });
  if (!mounted || !shown) return null;

  return (
    <Animated.View
      pointerEvents={visible ? 'auto' : 'none'}
      style={[
        styles.outerContainer,
        { bottom: bottomOffset, opacity: progress },
        !reduced && { transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [TRAVEL, 0] }) }] },
      ]}
    >
      <Bar content={shown} onPress={onPress} reduced={reduced} isNew={!startedVisible} />
    </Animated.View>
  );
};

function Bar({ content, onPress, reduced, isNew }: {
  content: BarContent;
  onPress: () => void;
  reduced: boolean;
  /** The bar appeared while the customer was on this screen. */
  isNew: boolean;
}) {
  const { count, total, dimmed, place, itemCount } = content;
  const [pulse] = useState(() => new Animated.Value(1));
  const [arrow] = useState(() => new Animated.Value(1));
  const [counted, setCounted] = useState({ itemCount, change: (isNew && itemCount === 1 ? 'first' : 'none') as 'none' | 'first' | 'more' });
  if (counted.itemCount !== itemCount) {
    setCounted({ itemCount, change: itemCount < counted.itemCount ? 'none' : counted.itemCount === 0 ? 'first' : 'more' });
  }

  useEffect(() => {
    if (reduced || counted.change === 'none') return;
    const half = (toValue: number) => Animated.timing(pulse, { toValue, duration: motion.duration.pulse / 2, easing: motion.easing.standard, useNativeDriver: motion.native });
    const animation = counted.change === 'first'
      ? Animated.spring(arrow, { toValue: 1, ...motion.spring.bouncy, useNativeDriver: motion.native })
      : Animated.sequence([half(1.02), half(1)]);
    if (counted.change === 'first') arrow.setValue(0.8);
    animation.start();
    return () => animation.stop();
  }, [arrow, counted, pulse, reduced]);

  return (
    <Animated.View style={{ transform: [{ scale: pulse }] }}>
      <PressableScale style={styles.bar} onPress={onPress} accessibilityLabel={`View cart, ${count.toLowerCase()}, ${dimmed ? 'total updating' : total}${place ? `, ${place}` : ''}`}>
        <View style={styles.leftCol}>
          <View style={styles.countRow}>
            <Text style={styles.countText}>{count}</Text>
            {place ? <Text style={styles.placeText} numberOfLines={1} maxFontSizeMultiplier={1.3}>{place}</Text> : null}
          </View>
          <Text style={[styles.totalText, dimmed && styles.dimmed]} numberOfLines={1}>{total}</Text>
        </View>
        <View style={styles.rightCol}>
          <Text style={styles.viewCartText}>View cart</Text>
          <Animated.View style={[styles.arrowCircle, { transform: [{ scale: arrow }] }]}>
            <Ionicons name="arrow-forward" size={16} color={colors.primaryDark} />
          </Animated.View>
        </View>
      </PressableScale>
    </Animated.View>
  );
}

const styles = appStyles({
  outerContainer: { position: 'absolute', left: spacing.lg, right: spacing.lg, zIndex: 999 },
  bar: {
    minHeight: HEIGHT,
    backgroundColor: colors.primary,
    borderRadius: borderRadius.lg,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    boxShadow: elevation.floating,
  },
  leftCol: { flex: 1, minWidth: 0 },
  countRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  countText: { flexShrink: 0, fontSize: 12, lineHeight: 17, fontWeight: '600', color: colors.onPrimaryMuted, textTransform: 'lowercase' },
  placeText: { flex: 1, fontSize: 12, lineHeight: 17, color: colors.onPrimaryMuted },
  totalText: { fontSize: 18, lineHeight: 24, fontWeight: '800', color: colors.surface, fontVariant: ['tabular-nums'] },
  dimmed: { opacity: 0.6 },
  rightCol: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  viewCartText: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.surface },
  arrowCircle: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.citrusLime, alignItems: 'center', justifyContent: 'center' },
});
