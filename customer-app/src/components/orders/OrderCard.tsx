import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { appStyles } from '../../theme/appStyles';
import { borderRadius, colors, spacing } from '../../theme/tokens';
import { cardPrice } from '../../utils/money';
import { isRunning, orderStatusLabel, progressParts, type OrderTone } from '../../utils/orderList';
import type { OrderItemSummary } from '../../screens/OrdersScreen';
import { ChangingText } from '../ui/ChangingText';

const TONES: Record<OrderTone, string> = {
  good: colors.primary,
  waiting: colors.warningText,
  bad: colors.error,
  neutral: colors.textSecondary,
};

export const orderDate = (createdAt: string) =>
  new Date(createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** One order. Tapping it opens the details; `children` holds its own buttons. */
export function OrderCard({ order, verifying, onPress, children }: { order: OrderItemSummary; verifying: boolean; onPress: () => void; children?: React.ReactNode }) {
  const { label, tone } = orderStatusLabel(order, verifying);
  const parts = progressParts(order.status);
  const onItsWay = isRunning(order.status) && parts > 0;
  return (
    <View style={[styles.card, onItsWay && styles.running]}>
      <TouchableOpacity style={styles.main} activeOpacity={0.7} onPress={onPress} accessibilityRole="button" accessibilityHint="Shows what was ordered">
        <View style={styles.top}>
          <View style={styles.grow}>
            <Text style={styles.name} numberOfLines={2}>{order.restaurantName}</Text>
            <Text style={styles.small}>{`${orderDate(order.createdAt)} · ${order.itemCount} ${order.itemCount === 1 ? 'item' : 'items'}`}</Text>
          </View>
          <Text style={styles.total}>{cardPrice(parseFloat(order.totalPayable))}</Text>
          <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
        </View>
        {onItsWay && (
          <View style={styles.bar} accessible={false}>
            {[1, 2, 3, 4].map((part) => <View key={part} style={[styles.part, part <= parts && styles.partDone]} />)}
          </View>
        )}
        <ChangingText value={label} accessibilityLiveRegion={onItsWay ? 'polite' : 'none'} style={[styles.status, { color: TONES[tone] }]} />
      </TouchableOpacity>
      <RefundNote order={order} />
      {children}
    </View>
  );
}

const amountOf = (order: OrderItemSummary) => cardPrice(parseFloat(String(order.refund?.amount || order.totalPayable)));

function RefundNote({ order }: { order: OrderItemSummary }) {
  const { refund, status } = order;
  if (status === 'payment_conflict') {
    return (
      <View style={styles.note}>
        <Text style={styles.noteTitle}>Payment Received, Under Review</Text>
        <Text style={styles.noteText}>
          {`We received your payment of ${cardPrice(parseFloat(order.totalPayable))}, but this order could not be placed because another order is already active. Our team is reviewing the payment for refund approval.`}
        </Text>
        {refund?.refundId ? <Text style={styles.noteText}>Reference: {refund.refundId}</Text> : null}
      </View>
    );
  }
  if (status !== 'cancelled' || !refund) return null;
  const done = refund.status === 'processed';
  return (
    <View style={[styles.note, done && styles.noteDone]}>
      <Text style={[styles.noteTitle, done && styles.noteTitleDone]}>
        {done ? `Refund of ${amountOf(order)} completed` : refund.status === 'pending' ? `Refund of ${amountOf(order)} in progress` : 'Refund needs review by our team'}
      </Text>
      {refund.refundId ? <Text style={[styles.noteText, done && styles.noteTextDone]}>Reference: {refund.refundId}</Text> : null}
    </View>
  );
}

const styles = appStyles({
  card: { padding: spacing.lg, gap: spacing.md, backgroundColor: colors.surface, borderRadius: borderRadius.lg, borderWidth: 1, borderColor: colors.border },
  running: { backgroundColor: colors.surfaceGreen },
  main: { gap: spacing.sm },
  top: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  grow: { flex: 1, minWidth: 0 },
  name: { fontSize: 16, lineHeight: 21, fontWeight: '700', color: colors.textPrimary },
  small: { fontSize: 12, lineHeight: 17, color: colors.textSecondary },
  total: { fontSize: 16, lineHeight: 21, fontWeight: '800', color: colors.textPrimary, flexShrink: 0 },
  bar: { flexDirection: 'row', gap: spacing.xs },
  part: { flex: 1, height: 4, borderRadius: 2, backgroundColor: colors.border },
  partDone: { backgroundColor: colors.primary },
  status: { fontSize: 14, lineHeight: 20, fontWeight: '700' },
  note: { padding: spacing.md, gap: 2, borderRadius: borderRadius.md, backgroundColor: colors.warningSurface },
  noteDone: { backgroundColor: colors.surfaceGreen },
  noteTitle: { fontSize: 14, lineHeight: 20, fontWeight: '700', color: colors.warningText },
  noteTitleDone: { color: colors.primary },
  noteText: { fontSize: 12, lineHeight: 17, color: colors.warningText },
  noteTextDone: { color: colors.textSecondary },
});
