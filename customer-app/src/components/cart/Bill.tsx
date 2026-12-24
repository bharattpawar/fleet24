import React, { useState } from 'react';
import { Text, View } from 'react-native';
import type { CartData } from '../../context/CartContext';
import { appStyles } from '../../theme/appStyles';
import { borderRadius, colors, spacing } from '../../theme/tokens';
import { billPrice } from '../../utils/money';
import { taxLabel } from '../../utils/taxes';
import { ChangingText } from '../ui/ChangingText';

/**
 * What the bill may show. While a change is being confirmed the cart on screen holds an estimate,
 * so the last bill the server confirmed for this shop stays, dimmed, until the new one arrives.
 */
export function useConfirmedBill(cart: CartData | null, isSyncing: boolean) {
  const [confirmed, setConfirmed] = useState<CartData | null>(null);
  if (!isSyncing && cart !== confirmed) setConfirmed(cart);
  const last = isSyncing && confirmed && confirmed.items.length > 0 && confirmed.outletId === cart?.outletId ? confirmed : null;
  return {
    bill: last ?? cart,
    dimmed: isSyncing,
    /** False only when nothing for this shop has been confirmed yet: then there is no total to show. */
    hasTotal: !isSyncing || last !== null,
  };
}

export function Bill({ bill, dimmed, hasTotal }: { bill: CartData; dimmed: boolean; hasTotal: boolean }) {
  const saved = (bill.dishSavings ?? 0) + bill.discountAmount;
  const amount = (value: number) => (hasTotal ? billPrice(value) : 'Updating…');
  return (
    <View>
      <Text accessibilityRole="header" style={styles.title}>Bill details</Text>
      <Line label="Item total" value={amount(bill.itemTotal)} dimmed={dimmed} />
      <Line label="Delivery partner fee" value={bill.deliveryFeePending ? 'at checkout' : amount(bill.deliveryFee)} dimmed={dimmed} />
      {bill.discountAmount > 0 && (
        <Line label={`Coupon discount${bill.promo?.code ? ` (${bill.promo.code})` : ''}`} value={hasTotal ? `-${billPrice(bill.discountAmount)}` : 'Updating…'} dimmed={dimmed} saving />
      )}
      <Line label={taxLabel(bill.taxes)} value={amount(bill.taxAmount)} dimmed={dimmed} />
      <View style={[styles.line, styles.totalLine]}>
        <Text style={styles.totalLabel}>To pay</Text>
        <ChangingText value={amount(bill.totalPayable)} dimmed={dimmed} style={styles.total} />
      </View>
      {hasTotal && saved > 0 && <Text style={styles.saved}>You save {billPrice(saved)} on this order</Text>}
    </View>
  );
}

function Line({ label, value, dimmed, saving }: { label: string; value: string; dimmed: boolean; saving?: boolean }) {
  return (
    <View style={styles.line}>
      <Text style={[styles.label, saving && styles.saving]}>{label}</Text>
      <ChangingText value={value} dimmed={dimmed} style={[styles.value, saving && styles.saving]} />
    </View>
  );
}

const styles = appStyles({
  title: { fontSize: 16, lineHeight: 21, fontWeight: '700', color: colors.textPrimary, marginBottom: spacing.sm },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md, paddingVertical: spacing.xs },
  label: { flex: 1, fontSize: 14, lineHeight: 20, color: colors.textSecondary },
  value: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.textPrimary, fontVariant: ['tabular-nums'], flexShrink: 0 },
  saving: { color: colors.success, fontWeight: '700' },
  totalLine: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.md, marginTop: spacing.sm },
  totalLabel: { fontSize: 16, lineHeight: 21, fontWeight: '800', color: colors.textPrimary },
  total: { fontSize: 16, lineHeight: 21, fontWeight: '800', color: colors.textPrimary, fontVariant: ['tabular-nums'], flexShrink: 0 },
  saved: { marginTop: spacing.md, padding: spacing.sm, borderRadius: borderRadius.sm, backgroundColor: colors.surfaceGreen, textAlign: 'center', fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.success },
});
