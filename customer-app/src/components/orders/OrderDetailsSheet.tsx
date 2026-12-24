import React, { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { apiRequest } from '../../api/client';
import { USE_MOCK_DATA } from '../../api/mockData';
import { appStyles } from '../../theme/appStyles';
import { colors, spacing } from '../../theme/tokens';
import { billPrice } from '../../utils/money';
import type { OrderItemSummary } from '../../screens/OrdersScreen';
import { Button } from '../Button';
import { BottomSheet } from '../ui/BottomSheet';
import { Skeleton, SkeletonGroup } from '../ui/Skeleton';
import { orderDate } from './OrderCard';

interface OrderDetails {
  items: { id: string; itemName: string; quantity: number; totalPrice: string }[];
  itemTotal: string;
  deliveryFee: string;
  taxAmount: string;
  discountAmount?: string | null;
  totalPayable: string;
  cancellationReason?: string | null;
  deliveryAddressSnapshot?: { label?: string; addressLine1?: string; addressLine2?: string; city?: string } | null;
}

/** What was in an order and what it cost, from the server's own record of it. */
export function OrderDetailsSheet({ order, visible, onClose }: { order: OrderItemSummary; visible: boolean; onClose: () => void }) {
  const [details, setDetails] = useState<OrderDetails | null>(null);
  const [failed, setFailed] = useState(USE_MOCK_DATA);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (USE_MOCK_DATA) return;
    let active = true;
    apiRequest<OrderDetails>(`/orders/${order.id}`)
      .then((result) => { if (active) setDetails(result); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [order.id, attempt]);

  const address = details?.deliveryAddressSnapshot;
  const discount = parseFloat(details?.discountAmount ?? '0');
  return (
    <BottomSheet visible={visible} title={order.restaurantName} onClose={onClose}>
      <Text style={styles.small}>{`Order #${order.orderNumber} · ${orderDate(order.createdAt)}`}</Text>
      {details ? (
        <View>
          <View style={styles.block}>
            {details.items.map((item) => (
              <Line key={item.id} label={`${item.quantity} × ${item.itemName}`} value={billPrice(parseFloat(item.totalPrice))} strong />
            ))}
          </View>
          <View style={styles.block}>
            <Line label="Item total" value={billPrice(parseFloat(details.itemTotal))} />
            <Line label="Delivery partner fee" value={billPrice(parseFloat(details.deliveryFee))} />
            {discount > 0 && <Line label="Coupon discount" value={`-${billPrice(discount)}`} />}
            <Line label="Govt Taxes (GST)" value={billPrice(parseFloat(details.taxAmount))} />
            <Line label="Total" value={billPrice(parseFloat(details.totalPayable))} strong />
          </View>
          {address?.addressLine1 ? (
            <View style={styles.block}>
              <Text style={styles.strong}>{`Delivery address${address.label ? ` · ${address.label}` : ''}`}</Text>
              <Text style={styles.small}>{[address.addressLine1, address.addressLine2, address.city].filter(Boolean).join(', ')}</Text>
            </View>
          ) : null}
          {order.status === 'cancelled' && details.cancellationReason ? <Text style={styles.small}>Reason: {details.cancellationReason}</Text> : null}
        </View>
      ) : failed ? (
        <View style={styles.block}>
          <Text style={styles.label}>Couldn’t load this order’s items.</Text>
          <Button title="Try again" variant="secondary" onPress={() => { setFailed(false); setAttempt((count) => count + 1); }} />
        </View>
      ) : (
        <SkeletonGroup style={styles.block}>
          <Skeleton height={20} />
          <Skeleton height={20} />
          <Skeleton height={20} width="60%" />
        </SkeletonGroup>
      )}
    </BottomSheet>
  );
}

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <View style={styles.line}>
      <Text style={[styles.label, strong && styles.strong, styles.grow]}>{label}</Text>
      <Text style={[styles.label, strong && styles.strong]}>{value}</Text>
    </View>
  );
}

const styles = appStyles({
  small: { fontSize: 12, lineHeight: 17, color: colors.textSecondary },
  block: { gap: spacing.sm, paddingVertical: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.borderLight },
  line: { flexDirection: 'row', gap: spacing.md },
  grow: { flex: 1 },
  label: { fontSize: 14, lineHeight: 20, color: colors.textSecondary },
  strong: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.textPrimary },
});
