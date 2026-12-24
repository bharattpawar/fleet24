import React, { useEffect, useState } from 'react';
import { Animated, Modal, ScrollView, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { appStyles } from '../theme/appStyles';
import { motion, useReducedMotion } from '../theme/motion';
import { borderRadius, colors, spacing } from '../theme/tokens';
import { success } from '../utils/haptics';
import { billPrice } from '../utils/money';
import { Button } from './Button';

export interface ConfirmedOrderDetails {
  id: string;
  orderNumber: string;
  status: string;
  totalPayable: string;
  itemTotal: string;
  deliveryFee: string;
  taxAmount: string;
  /** Coupon discount, if any. */
  discountAmount?: string;
  restaurantName: string;
  outletName: string;
  deliveryAddress: {
    label?: string;
    addressLine1: string;
    addressLine2?: string;
    city?: string;
    postalCode?: string;
  };
  itemCount: number;
  placedAt: string;
  paymentStatus: string;
  customerInstructions?: string;
}

interface OrderConfirmationModalProps {
  visible: boolean;
  order: ConfirmedOrderDetails | null;
  onTrackOrder?: () => void;
  onViewOrders: () => void;
  onClose: () => void;
}

/** Only money the server says it captured, for an order the kitchen has, may be celebrated. */
const isConfirmed = (order: ConfirmedOrderDetails) => order.paymentStatus === 'captured' && order.status === 'placed';

export const OrderConfirmationModal: React.FC<OrderConfirmationModalProps> = ({ visible, order, onViewOrders, onTrackOrder, onClose }) =>
  order ? (
    <Modal visible={visible} animationType="fade" presentationStyle="fullScreen" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <OrderPlaced key={order.id} order={order} onViewOrders={onViewOrders} onTrackOrder={onTrackOrder} onClose={onClose} />
    </Modal>
  ) : null;

function OrderPlaced({ order, onViewOrders, onTrackOrder, onClose }: Omit<OrderConfirmationModalProps, 'visible' | 'order'> & { order: ConfirmedOrderDetails }) {
  const insets = useSafeAreaInsets();
  const confirmed = isConfirmed(order);
  const ink = confirmed ? colors.surface : colors.textPrimary;
  const quietInk = confirmed ? colors.onPrimaryMuted : colors.textSecondary;
  const { deliveryAddress: address } = order;
  const discount = parseFloat(order.discountAmount ?? '0');

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={styles.scroll} bounces={false}>
        <View style={[styles.hero, { paddingTop: insets.top + spacing.xxxl }, !confirmed && styles.heroPending]}>
          {confirmed ? <Tick /> : (
            <View style={[styles.circle, styles.circlePending]}><Ionicons name="time-outline" size={36} color={colors.warningText} /></View>
          )}
          <Text accessibilityRole="header" style={[styles.title, { color: ink }]}>{confirmed ? 'Order placed' : 'Payment being confirmed'}</Text>
          <Text style={[styles.heroText, { color: ink }]}>{order.restaurantName}</Text>
          <Text style={[styles.heroText, { color: quietInk }]}>Order #{order.orderNumber}</Text>
        </View>

        <View style={styles.body}>
          {!confirmed && (
            <Text style={styles.pending}>
              We have not confirmed your payment yet. The order goes to the restaurant once it is confirmed. You can check it under Orders.
            </Text>
          )}

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Delivering to {address.label || 'your address'}</Text>
            <Text style={styles.cardText}>
              {[address.addressLine1, address.addressLine2, [address.city, address.postalCode].filter(Boolean).join(' ')].filter(Boolean).join(', ')}
            </Text>
            {order.customerInstructions ? <Text style={[styles.cardText, styles.note]}>{`Your note: ${order.customerInstructions}`}</Text> : null}
          </View>

          <View style={styles.card}>
            <Line label={`Items (${order.itemCount})`} value={billPrice(parseFloat(order.itemTotal))} />
            <Line label="Delivery partner fee" value={billPrice(parseFloat(order.deliveryFee))} />
            {discount > 0 && <Line label="Coupon discount" value={`-${billPrice(discount)}`} />}
            <Line label="Govt Taxes (GST)" value={billPrice(parseFloat(order.taxAmount))} />
            <View style={[styles.line, styles.total]}>
              <Text style={styles.totalText}>{confirmed ? 'Paid' : 'To pay'}</Text>
              <Text style={styles.totalText}>{billPrice(parseFloat(order.totalPayable))}</Text>
            </View>
          </View>
        </View>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.md }]}>
        {onTrackOrder ? <Button title="Track order" onPress={onTrackOrder} /> : <Button title="View orders" onPress={onViewOrders} />}
        <Button title="Back to home" variant="quiet" onPress={onClose} />
      </View>
    </View>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.line}>
      <Text style={styles.lineLabel}>{label}</Text>
      <Text style={styles.lineValue}>{value}</Text>
    </View>
  );
}

/** Plays once, in under a second. Nothing on the page waits for it. */
function Tick() {
  const reduced = useReducedMotion();
  const [circle] = useState(() => new Animated.Value(0));
  const [tick] = useState(() => new Animated.Value(0));
  const [ring] = useState(() => new Animated.Value(0));

  useEffect(() => { success(); }, []);
  useEffect(() => {
    if (reduced) { circle.setValue(1); tick.setValue(1); return; }
    const native = { useNativeDriver: motion.native };
    const animation = Animated.parallel([
      Animated.spring(circle, { toValue: 1, ...motion.spring.bouncy, ...native }),
      Animated.sequence([Animated.delay(160), Animated.timing(tick, { toValue: 1, duration: motion.duration.swap, easing: motion.easing.out, ...native })]),
      Animated.sequence([Animated.delay(240), Animated.timing(ring, { toValue: 1, duration: motion.duration.success, easing: motion.easing.out, ...native })]),
    ]);
    animation.start();
    return () => animation.stop();
  }, [circle, reduced, ring, tick]);

  return (
    <View style={styles.tick}>
      <Animated.View
        style={[
          styles.ring,
          {
            opacity: ring.interpolate({ inputRange: [0, 0.01, 1], outputRange: [0, 1, 0] }),
            transform: [{ scale: ring.interpolate({ inputRange: [0, 1], outputRange: [1, 1.6] }) }],
          },
        ]}
      />
      <Animated.View style={[styles.circle, { transform: [{ scale: circle }] }]}>
        <Animated.View style={{ opacity: tick, transform: [{ scale: tick.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) }] }}>
          <Ionicons name="checkmark-sharp" size={40} color={colors.primaryDark} />
        </Animated.View>
      </Animated.View>
    </View>
  );
}

const CIRCLE = 80;

const styles = appStyles({
  container: { flex: 1, backgroundColor: colors.background },
  scroll: { flexGrow: 1, paddingBottom: spacing.xxl },
  hero: { alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.lg, paddingBottom: spacing.xxxl, backgroundColor: colors.primary },
  heroPending: { backgroundColor: colors.warningSurface },
  tick: { marginBottom: spacing.md },
  circle: { width: CIRCLE, height: CIRCLE, borderRadius: CIRCLE / 2, backgroundColor: colors.citrusLime, alignItems: 'center', justifyContent: 'center' },
  circlePending: { marginBottom: spacing.md, backgroundColor: colors.surface },
  ring: { position: 'absolute', width: CIRCLE, height: CIRCLE, borderRadius: CIRCLE / 2, borderWidth: 2, borderColor: colors.citrusLime },
  title: { fontSize: 28, lineHeight: 34, fontWeight: '800', letterSpacing: -0.5, textAlign: 'center' },
  heroText: { fontSize: 14, lineHeight: 20, fontWeight: '600', textAlign: 'center' },
  body: { padding: spacing.lg, gap: spacing.md },
  pending: { fontSize: 14, lineHeight: 20, color: colors.textPrimary },
  card: { backgroundColor: colors.surface, borderRadius: borderRadius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.lg },
  cardTitle: { fontSize: 14, lineHeight: 20, fontWeight: '700', color: colors.textPrimary },
  cardText: { fontSize: 12, lineHeight: 17, color: colors.textSecondary },
  note: { marginTop: spacing.sm },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md, paddingVertical: spacing.xs },
  lineLabel: { flex: 1, fontSize: 14, lineHeight: 20, color: colors.textSecondary },
  lineValue: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.textPrimary, flexShrink: 0 },
  total: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.md, marginTop: spacing.sm },
  totalText: { fontSize: 16, lineHeight: 21, fontWeight: '800', color: colors.textPrimary },
  footer: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, gap: spacing.xs, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border },
});
