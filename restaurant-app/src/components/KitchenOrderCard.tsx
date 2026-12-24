import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { borderRadius, colors, spacing } from '../theme/tokens';
import { KitchenOrderStatus, RestaurantOrder } from '../types';
import { partnerWording, type PartnerVertical } from '../utils/partnerWording';
import { isWaiting, orderAge } from '../utils/orderAge';
import { appStyles } from '../theme/appStyles';
import { Button } from './ui/Button';

interface KitchenOrderCardProps {
  order: RestaurantOrder;
  /** `accordion` opens in place, `queue` sits beside the `detail` pane. */
  mode: 'queue' | 'detail' | 'accordion';
  selected: boolean;
  onAccept?: () => void;
  onReject?: () => void;
  onStartPreparing?: () => void;
  onMarkReady?: () => void;
  onPressDetails?: () => void;
  actionLoading?: boolean;
  actionsDisabled?: boolean;
  now?: number;
  /** The shop's type; grocery orders are packed, not prepared. */
  vertical?: PartnerVertical;
}

const statuses: Record<KitchenOrderStatus, [string, string, string]> = {
  placed: ['New', colors.pendingLight, colors.pendingDark],
  confirmed: ['Accepted', colors.confirmedLight, colors.confirmedDark],
  preparing: ['Preparing', colors.confirmedLight, colors.confirmedDark],
  ready_for_pickup: ['Ready', colors.readyLight, colors.readyDark],
  out_for_delivery: ['Out for delivery', colors.deliveredLight, colors.deliveredDark],
  delivered: ['Completed', colors.deliveredLight, colors.deliveredDark],
  rejected: ['Declined', colors.rejectedLight, colors.rejectedDark],
  cancelled: ['Cancelled', colors.rejectedLight, colors.rejectedDark],
};

const money = (value: number | string) => '₹' + Number(value).toFixed(2);

export function KitchenOrderCard({
  order, mode, selected, onPressDetails, onAccept, onReject, onStartPreparing, onMarkReady,
  actionLoading, actionsDisabled, now, vertical,
}: KitchenOrderCardProps) {
  const words = partnerWording(vertical);
  const [statusLabel, badgeBackground, badgeColor] = statuses[order.status] ??
    [order.status, colors.deliveredLight, colors.deliveredDark];
  const label = order.status === 'preparing' ? words.preparing : order.status === 'ready_for_pickup' ? words.ready : statusLabel;
  // A grocery rider is called only once the order is packed, so the shop is told that while it packs.
  const isBeforeRider = vertical === 'grocery' && order.dispatch?.state === 'not_started' && ['confirmed', 'preparing'].includes(order.status);
  const isNew = order.status === 'placed';
  const waiting = isWaiting(order, now);
  const age = orderAge(order.placedAt ?? order.createdAt, now);
  const itemCount = order.itemCount ?? order.items.length;
  const count = `${itemCount} ${itemCount === 1 ? 'item' : 'items'}`;
  const firstItem = order.items[0];
  const customer = order.customerName || order.customer?.fullName;
  const action = {
    placed: { label: 'Accept', run: onAccept },
    confirmed: { label: words.startPreparing, run: onStartPreparing },
    preparing: { label: words.markReady, run: onMarkReady },
  }[order.status as 'placed' | 'confirmed' | 'preparing'];
  const decline = isNew ? onReject : undefined;
  const detailed = mode === 'detail' || (mode === 'accordion' && selected);
  // The detail pane next to a selected ticket already shows its items and buttons.
  const shownBeside = mode === 'queue' && selected;
  // A new order never hides what is in it, or how to answer it.
  const showItems = detailed || (isNew && !shownBeside);
  const breakdown: Array<[string, number | string | undefined]> = [
    ['Subtotal', order.itemTotal],
    ['Tax', order.taxAmount],
    ['Delivery fee', order.deliveryFee],
    ['Discount', order.discountAmount == null || Number(order.discountAmount) === 0 ? undefined : -Number(order.discountAmount)],
  ];

  const badge = (
    <View style={[styles.badge, { backgroundColor: waiting ? colors.warningSurface : badgeBackground }]}>
      {waiting && <Ionicons name="time" size={14} color={colors.warningText} />}
      <Text style={[styles.badgeText, { color: waiting ? colors.warningText : badgeColor }]}>{waiting ? 'Waiting' : label}</Text>
    </View>
  );

  return (
    <View style={[styles.card, isNew && styles.newCard, mode === 'queue' && selected && styles.selectedCard]}>
      {mode === 'detail' ? (
        <View style={styles.header}>
          <View style={styles.grow}>
            <Text accessibilityRole="header" style={styles.detailTitle}>Order #{order.orderNumber}</Text>
            <Text style={styles.meta}>{age} · {count}</Text>
          </View>
          {badge}
        </View>
      ) : (
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityState={mode === 'queue' ? { selected } : { expanded: selected }}
          accessibilityHint={mode === 'queue' ? undefined : selected ? 'Hides the details' : 'Shows prices and details'}
          activeOpacity={0.7}
          onPress={onPressDetails}
          style={styles.header}
        >
          <View style={styles.grow}>
            <Text style={styles.orderNumber} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>#{order.orderNumber}</Text>
            {isNew || !firstItem ? (
              <Text style={styles.meta}>{isNew ? `${age} · ${count}` : count}</Text>
            ) : (
              <View style={styles.previewRow}>
                <Text style={styles.preview} numberOfLines={1}>{firstItem.quantity}× {firstItem.itemName || firstItem.name || 'Item'}</Text>
                {order.items.length > 1 && <Text style={styles.more}>+{order.items.length - 1} more</Text>}
              </View>
            )}
          </View>
          <View style={styles.side}>
            {badge}
            {!isNew && <Text style={styles.meta}>{age}</Text>}
          </View>
          {mode === 'accordion' && <Ionicons name={selected ? 'chevron-up' : 'chevron-down'} size={20} color={colors.textSecondary} />}
        </TouchableOpacity>
      )}

      {showItems && (
        <View style={styles.body}>
          {detailed && customer && <Text style={styles.meta}>{customer}</Text>}
          {detailed && action && !isNew && (
            <View style={styles.hint}>
              <Ionicons name="time-outline" size={20} color={colors.primary} />
              <View style={styles.grow}>
                <Text style={styles.hintTitle}>{order.status === 'preparing' ? 'Keep this order moving' : words.acceptedHint}</Text>
                <Text style={styles.meta}>{`Last updated ${orderAge(order.updatedAt, now).toLowerCase()}. ${order.status === 'preparing' ? words.readyHint : words.startHint}`}</Text>
              </View>
            </View>
          )}
          {detailed && order.dispatch && (order.dispatch.state !== 'not_started' || isBeforeRider) && order.dispatch.state !== 'cancelled' && (
            <View style={styles.hint} accessibilityRole="text">
              <Ionicons name={order.dispatch.state === 'searching' ? 'search-outline' : 'bicycle-outline'} size={20} color={colors.primary} />
              <View style={styles.grow}>
                <Text style={styles.hintTitle}>{order.dispatch.state === 'searching' ? 'Finding a delivery partner' : 'Delivery partner'}</Text>
                <Text style={styles.meta}>{order.dispatch.message}</Text>
              </View>
            </View>
          )}
          {order.customerInstructions ? (
            <View style={styles.note} accessible accessibilityLabel={`Customer note: ${order.customerInstructions}`}>
              <Ionicons name="chatbox-ellipses" size={18} color={colors.warningText} />
              <Text style={styles.noteText}>{order.customerInstructions}</Text>
            </View>
          ) : null}
          <View style={styles.items}>
            {order.items.map(item => {
              const unit = item.unitPrice ?? item.price;
              const total = item.totalPrice ?? item.itemTotal ?? (unit == null ? undefined : Number(unit) * item.quantity);
              return (
                <View key={item.id} style={styles.line}>
                  <Text style={styles.quantity}>{item.quantity}×</Text>
                  <View style={styles.grow}>
                    <Text style={styles.itemName}>{item.itemName || item.name || 'Item'}</Text>
                    {detailed && unit != null && <Text style={styles.meta}>{money(unit)} each</Text>}
                    {item.notes && <Text style={styles.itemNote}>{item.notes}</Text>}
                  </View>
                  {detailed && total != null && <Text style={styles.lineTotal}>{money(total)}</Text>}
                </View>
              );
            })}
          </View>
          {detailed && breakdown.map(([name, value]) => value != null && (
            <View key={name} style={styles.amountRow}>
              <Text style={styles.meta}>{name}</Text>
              <Text style={styles.meta}>{money(value)}</Text>
            </View>
          ))}
          <View style={styles.amountRow}>
            <Text style={styles.totalLabel}>Total</Text>
            <Text style={styles.total}>{money(order.totalPayable)}</Text>
          </View>
          {order.rejectionReason && <Text style={styles.meta}>{order.rejectionReason}</Text>}
        </View>
      )}

      {!shownBeside && (action?.run || decline) && (
        <View style={styles.actions}>
          {decline && (
            <Button title="Decline" variant="destructive" large style={styles.decline} accessibilityLabel={`Decline order ${order.orderNumber}`}
              disabled={actionsDisabled} onPress={decline} />
          )}
          {action?.run && (
            <Button title={action.label} large style={styles.primary} accessibilityLabel={`${action.label}, order ${order.orderNumber}`}
              loading={actionLoading} disabled={actionsDisabled} onPress={action.run} />
          )}
        </View>
      )}
    </View>
  );
}

const styles = appStyles({
  card: { borderWidth: 1, borderColor: colors.border, borderRadius: borderRadius.lg, backgroundColor: colors.surface, overflow: 'hidden' },
  newCard: { borderWidth: 1.5, borderColor: colors.primary },
  selectedCard: { borderColor: colors.primary, backgroundColor: colors.surfaceGreen },
  header: { minHeight: 64, padding: spacing.md, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  grow: { flex: 1, minWidth: 0 },
  orderNumber: { color: colors.textPrimary, fontWeight: '800', fontSize: 18, lineHeight: 24 },
  detailTitle: { color: colors.textPrimary, fontSize: 24, lineHeight: 30, fontWeight: '800' },
  meta: { color: colors.textSecondary, fontSize: 13, lineHeight: 19 },
  preview: { color: colors.textPrimary, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  previewRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  more: { color: colors.textSecondary, fontSize: 14, lineHeight: 20, fontWeight: '600', flexShrink: 0 },
  side: { alignItems: 'flex-end', gap: 3 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, borderRadius: borderRadius.full, paddingHorizontal: spacing.sm, paddingVertical: 3 },
  badgeText: { fontSize: 13, lineHeight: 18, fontWeight: '800' },
  body: { paddingHorizontal: spacing.md, paddingBottom: spacing.md, gap: spacing.sm },
  hint: { backgroundColor: colors.surfaceGreen, padding: spacing.md, borderRadius: borderRadius.md, flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' },
  hintTitle: { color: colors.primary, fontSize: 14, lineHeight: 20, fontWeight: '800' },
  note: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start', padding: spacing.md, borderRadius: borderRadius.md, backgroundColor: colors.warningSurface },
  noteText: { flex: 1, color: colors.warningText, fontSize: 15, lineHeight: 21, fontWeight: '600' },
  items: { borderTopWidth: 1, borderBottomWidth: 1, borderColor: colors.border, paddingVertical: spacing.sm, gap: spacing.xs },
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, paddingVertical: 3 },
  quantity: { minWidth: 36, fontSize: 18, lineHeight: 24, fontWeight: '800', color: colors.textPrimary },
  itemName: { fontSize: 16, lineHeight: 24, fontWeight: '600', color: colors.textPrimary },
  itemNote: { alignSelf: 'flex-start', marginTop: 2, paddingHorizontal: spacing.sm, paddingVertical: 2, borderRadius: borderRadius.sm, overflow: 'hidden', backgroundColor: colors.warningSurface, color: colors.warningText, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  lineTotal: { fontSize: 14, lineHeight: 24, fontWeight: '600', color: colors.textPrimary },
  amountRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.md },
  totalLabel: { color: colors.textSecondary, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  total: { color: colors.textPrimary, fontSize: 18, lineHeight: 24, fontWeight: '800' },
  actions: { flexDirection: 'row', gap: spacing.sm, paddingHorizontal: spacing.md, paddingBottom: spacing.md },
  decline: { flex: 1 },
  primary: { flex: 2 },
});
