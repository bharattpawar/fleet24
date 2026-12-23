import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Animated, FlatList, RefreshControl, StyleSheet, StyleProp, View, ViewStyle } from 'react-native';
import { appStyles } from '../../theme/appStyles';
import { motion, useReducedMotion } from '../../theme/motion';
import { borderRadius, colors, spacing } from '../../theme/tokens';
import { RestaurantOrder } from '../../types';

/** Asks the list to show one order. `at` makes a second tap on the same order count. */
export interface OrderFocus {
  orderNumber: string;
  at: number;
}

interface OrderListProps {
  orders: RestaurantOrder[];
  renderOrder: (order: RestaurantOrder) => React.ReactElement;
  empty: React.ReactElement;
  /** The order we are acting on. Only that one gets a goodbye; the rest simply leave. */
  actingId: string | null;
  /** The order that just came in: its border lights up. */
  highlight?: string;
  focus?: OrderFocus | null;
  refreshing: boolean;
  onRefresh: () => void;
  style?: StyleProp<ViewStyle>;
}

/**
 * One queue of orders. Give it a `key` for each outlet and tab, so what it knows starts afresh.
 * A refresh never moves it: new cards appear in place, and the scroll position is held.
 */
export function OrderList({ orders, renderOrder, empty, actingId, highlight, focus, refreshing, onRefresh, style }: OrderListProps) {
  const list = useRef<FlatList<RestaurantOrder>>(null);
  const [known] = useState(() => new Set(orders.map((order) => order.id)));
  const { shown, leavingId, clearLeaving } = useLeavingOrder(orders, actingId);
  const shownFocus = useRef<OrderFocus | null>(null);

  useEffect(() => {
    orders.forEach((order) => known.add(order.id));
  }, [orders, known]);

  useEffect(() => {
    if (!focus || focus === shownFocus.current) return;
    const index = shown.findIndex((order) => order.orderNumber === focus.orderNumber);
    if (index < 0) return;
    shownFocus.current = focus;
    list.current?.scrollToIndex({ index, animated: true, viewOffset: spacing.md });
  }, [focus, shown]);

  return (
    <FlatList
      ref={list}
      style={style}
      data={shown}
      keyExtractor={(order) => order.id}
      contentContainerStyle={styles.content}
      ItemSeparatorComponent={Gap}
      maintainVisibleContentPosition={{ minIndexForVisible: 0, autoscrollToTopThreshold: 24 }}
      onScrollToIndexFailed={({ index, averageItemLength }) => list.current?.scrollToOffset({ offset: index * averageItemLength, animated: true })}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.primary]} tintColor={colors.primary} />}
      ListEmptyComponent={empty}
      renderItem={({ item }) => (
        <OrderRow
          arriving={!known.has(item.id)}
          leaving={item.id === leavingId}
          pulse={focus?.orderNumber === item.orderNumber ? focus.at : highlight === item.orderNumber ? 1 : 0}
          onLeft={clearLeaving}
        >
          {renderOrder(item)}
        </OrderRow>
      )}
    />
  );
}

const Gap = () => <View style={styles.gap} />;

/** Keeps the order we acted on where it was, after the server confirmed it, until its goodbye has played. */
function useLeavingOrder(orders: RestaurantOrder[], actingId: string | null) {
  const last = useRef(orders);
  const acted = useRef<string | null>(null);
  const [leaving, setLeaving] = useState<{ order: RestaurantOrder; index: number } | null>(null);

  // Before the paint, so the card does not blink out and back.
  useLayoutEffect(() => {
    const before = last.current;
    last.current = orders;
    if (actingId) acted.current = actingId;
    if (!acted.current) return;
    if (orders.some((order) => order.id === acted.current)) {
      // The action failed, or the order only changed inside this queue.
      if (!actingId) acted.current = null;
      return;
    }
    const index = before.findIndex((order) => order.id === acted.current);
    acted.current = null;
    if (index >= 0) setLeaving({ order: before[index], index });
  }, [orders, actingId]);

  const clearLeaving = useCallback(() => setLeaving(null), []);
  const active = leaving && !orders.some((order) => order.id === leaving.order.id) ? leaving : null;
  return {
    shown: active ? [...orders.slice(0, active.index), active.order, ...orders.slice(active.index)] : orders,
    leavingId: active?.order.id,
    clearLeaving,
  };
}

function OrderRow({ arriving, leaving, pulse, onLeft, children }: {
  arriving: boolean;
  leaving: boolean;
  /** Any new number lights the border up twice. 0 is none. */
  pulse: number;
  onLeft: () => void;
  children: React.ReactNode;
}) {
  const reduced = useReducedMotion();
  const [presence] = useState(() => new Animated.Value(arriving ? 0 : 1));
  const [glow] = useState(() => new Animated.Value(0));

  useEffect(() => {
    const animation = Animated.timing(presence, {
      toValue: leaving ? 0 : 1,
      duration: reduced ? 100 : motion.duration.leave,
      easing: leaving ? motion.easing.in : motion.easing.out,
      useNativeDriver: motion.native,
    });
    animation.start(({ finished }) => {
      if (finished && leaving) onLeft();
    });
    return () => animation.stop();
  }, [leaving, reduced, presence, onLeft]);

  useEffect(() => {
    if (!pulse || reduced) return;
    const step = (toValue: number) => Animated.timing(glow, { toValue, duration: 300, easing: motion.easing.standard, useNativeDriver: motion.native });
    const animation = Animated.sequence([step(1), step(0), step(1), step(0)]);
    animation.start();
    return () => {
      animation.stop();
      glow.setValue(0);
    };
  }, [pulse, reduced, glow]);

  return (
    <Animated.View
      pointerEvents={leaving ? 'none' : 'auto'}
      style={{
        opacity: presence,
        transform: [{ translateX: leaving && !reduced ? presence.interpolate({ inputRange: [0, 1], outputRange: [motion.distance.push, 0] }) : 0 }],
      }}
    >
      {children}
      <Animated.View pointerEvents="none" style={[styles.glow, { opacity: glow }]} />
    </Animated.View>
  );
}

const styles = appStyles({
  content: { flexGrow: 1, padding: spacing.md, paddingBottom: spacing.xxl },
  gap: { height: spacing.md },
  glow: { ...StyleSheet.absoluteFill, borderWidth: 4, borderColor: colors.limeAccent, borderRadius: borderRadius.lg },
});
