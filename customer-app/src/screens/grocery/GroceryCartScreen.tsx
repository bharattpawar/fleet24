import React, { useEffect, useState } from 'react';
import { ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AddressSelectionModal, type Address } from '../../components/AddressSelectionModal';
import { GroceryLoading, GroceryMessage } from '../../components/grocery/GroceryStatus';
import { QuantityStepper } from '../../components/QuantityStepper';
import { ScreenEmptyState } from '../../components/ScreenEmptyState';
import { ScreenHeader } from '../../components/ScreenHeader';
import { GROCERY_USE_SAMPLE_DATA } from '../../api/grocery';
import { useAuth } from '../../context/AuthContext';
import { useDeliveryLocation } from '../../context/DeliveryLocationContext';
import { useGroceryCart } from '../../context/GroceryCartContext';
import { useGroceryCartActions } from '../../hooks/useGroceryCartActions';
import { appStyles } from '../../theme/appStyles';
import { borderRadius, colors, spacing } from '../../theme/tokens';
import { formatEta } from '../../utils/deliveryEta';
import { cartTaxes, formatPrice } from '../../utils/groceryPrice';

const EYEBROW = 'FLEET24 · GROCERY';

/** The grocery cart. Grocery orders cannot be placed yet, so checkout only explains that. */
export function GroceryCartScreen({ onBack, onBrowse, onRequireAuth }: { onBack: () => void; onBrowse: () => void; onRequireAuth: () => void }) {
  const { cart, status, refresh } = useGroceryCart();
  const { isAuthenticated } = useAuth();
  const { addresses, selectedAddress, selectAddress, addAddress, updateAddress } = useDeliveryLocation();
  const { change, clear } = useGroceryCartActions(onRequireAuth);
  const etaText = formatEta(cart.eta);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [addressOpen, setAddressOpen] = useState(false);
  const [repinTarget, setRepinTarget] = useState<Address | null>(null);
  const taxes = cartTaxes(cart);

  // The delivery fee and ETA are live, so they are read again whenever the cart is opened.
  useEffect(() => { refresh(); }, [refresh]);

  const openAddresses = () => {
    if (!isAuthenticated) return onRequireAuth();
    setRepinTarget(selectedAddress?.needsLocationConfirmation ? selectedAddress : null);
    setAddressOpen(true);
  };
  const closeAddresses = () => {
    setAddressOpen(false);
    setRepinTarget(null);
  };
  const isUnavailable = selectedAddress?.isServiceable === false
    || (!GROCERY_USE_SAMPLE_DATA && !!selectedAddress && status === 'ready' && cart.items.length > 0 && cart.deliveryFee === null);
  const addressHint = !selectedAddress ? null
    : selectedAddress.needsLocationConfirmation ? 'Tap to confirm this location on the map'
    : selectedAddress.isServiceable === false ? 'We don’t deliver to this address yet'
    : isUnavailable ? 'Grocery delivery isn’t available for this address right now'
    : null;

  if (!cart.items.length && status === 'loading') return <View style={styles.container}><GroceryLoading /></View>;
  if (!cart.items.length && status === 'failed') {
    return <View style={styles.container}><GroceryMessage title="Couldn’t load your grocery cart" text="Please try again in a moment." onRetry={refresh} /></View>;
  }

  if (!cart.items.length) {
    return <ScreenEmptyState eyebrow={EYEBROW} icon="basket-outline" title="Your grocery cart is empty" subtitle="Add everyday items and they will show up here. Your food cart is kept separately." action="Browse groceries" onPress={onBrowse} />;
  }

  if (checkoutOpen) {
    return (
      <View style={styles.container}>
        <View style={styles.pageHeader}><ScreenHeader title="Checkout" subtitle="Grocery" onBack={() => setCheckoutOpen(false)} /></View>
        <ScreenEmptyState eyebrow={EYEBROW} icon="time-outline" title="Grocery checkout coming soon" subtitle="You can’t place grocery orders yet. No order was placed and nothing was charged. Your cart is saved." action="Back to grocery cart" onPress={() => setCheckoutOpen(false)} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.pageHeader}>
        <ScreenHeader
          title={`Grocery cart (${cart.itemCount})`}
          subtitle="Kept separate from your food cart"
          onBack={onBack}
          action={<TouchableOpacity accessibilityRole="button" accessibilityLabel="Clear grocery cart" onPress={clear} style={styles.clear}><Text style={styles.clearText}>Clear</Text></TouchableOpacity>}
        />
      </View>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <TouchableOpacity style={styles.card} activeOpacity={0.8} onPress={openAddresses} accessibilityRole="button" accessibilityLabel={selectedAddress ? `Deliver to ${selectedAddress.label || 'Home'}. Change address` : 'Select a delivery address'}>
          <View style={styles.addressHeader}>
            <Text style={styles.cardHeader}>DELIVER TO</Text>
            <Text style={styles.addressAction}>{selectedAddress ? 'Change' : 'Select'}</Text>
          </View>
          {selectedAddress ? (
            <>
              <Text style={styles.addressLabel}>{selectedAddress.label || 'Home'}</Text>
              <Text style={styles.addressLine} numberOfLines={1}>{[selectedAddress.addressLine1, selectedAddress.addressLine2].filter(Boolean).join(', ')}</Text>
            </>
          ) : <Text style={styles.addressLine}>Add or select a delivery address</Text>}
          {addressHint && <Text style={styles.addressHint}>{addressHint}</Text>}
        </TouchableOpacity>
        <View style={styles.card}>
          <Text style={styles.cardHeader}>ITEMS</Text>
          {cart.items.map((item, index) => (
            <View key={item.productId} style={[styles.item, index === cart.items.length - 1 && styles.itemLast]}>
              <View style={styles.itemInfo}>
                <Text style={styles.itemName} numberOfLines={2}>{item.name}</Text>
                <Text style={styles.itemUnit}>{item.unitLabel}</Text>
                <Text style={styles.itemPrice}>{formatPrice(item.totalPrice)}</Text>
                {!item.isAvailable && <Text style={styles.itemUnavailable}>Not available right now</Text>}
              </View>
              <QuantityStepper itemName={item.name} quantity={item.quantity} onIncrement={() => change(item, 1)} onDecrement={() => change(item, -1)} />
            </View>
          ))}
        </View>
        <View style={styles.card}>
          <Text style={styles.cardHeader}>BILL</Text>
          <View style={styles.billRow}><Text style={styles.billLabel}>Item total</Text><Text style={styles.billValue}>{formatPrice(cart.itemTotal)}</Text></View>
          <View style={styles.billRow}><Text style={styles.billLabel}>Delivery fee</Text><Text style={styles.billValue}>{cart.deliveryFee !== null ? formatPrice(cart.deliveryFee) : selectedAddress && status === 'loading' ? 'Updating…' : isUnavailable ? 'not available' : 'at checkout'}</Text></View>
          {taxes > 0 && <View style={styles.billRow}><Text style={styles.billLabel}>Taxes</Text><Text style={styles.billValue}>{formatPrice(taxes)}</Text></View>}
          {status === 'failed' && <TouchableOpacity onPress={refresh} style={styles.retry} accessibilityRole="button"><Text style={styles.addressHint}>Couldn’t update the bill. Tap to try again.</Text></TouchableOpacity>}
          {etaText && <View style={styles.billRow}><Text style={styles.billLabel}>Estimated delivery</Text><Text style={styles.billValue}>{etaText}</Text></View>}
        </View>
        <View style={styles.note}>
          <Ionicons name="information-circle-outline" size={16} color={colors.primary} />
          <Text style={styles.noteText}>If an item isn’t at the first shop, we’ll get it from another one, so delivery may be later.</Text>
        </View>
      </ScrollView>
      <View style={styles.bottomBar}>
        <View style={styles.total}>
          <Text style={styles.cardHeader}>{cart.deliveryFee === null ? 'BEFORE DELIVERY FEE' : 'TOTAL PAYABLE'}</Text>
          <Text style={styles.totalValue}>{formatPrice(cart.totalPayable)}</Text>
        </View>
        <TouchableOpacity style={styles.checkout} activeOpacity={0.88} onPress={() => setCheckoutOpen(true)} accessibilityRole="button" accessibilityLabel="Checkout">
          <Text style={styles.checkoutText}>Checkout</Text>
          <Ionicons name="arrow-forward" size={15} color="#FFFFFF" />
        </TouchableOpacity>
      </View>
      <AddressSelectionModal
        visible={addressOpen}
        addresses={addresses}
        selectedAddressId={selectedAddress?.id ?? null}
        onSelectAddress={selectAddress}
        onAddAddress={async address => { await addAddress(address); }}
        onUpdateAddress={async (id, changes) => {
          const updated = await updateAddress(id, changes);
          setRepinTarget(null);
          return updated;
        }}
        repinAddress={repinTarget}
        onClose={closeAddresses}
      />
    </View>
  );
}

const styles = appStyles({
  container: { flex: 1, backgroundColor: colors.background },
  pageHeader: { paddingHorizontal: 16, paddingTop: 14 },
  clear: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 10 },
  clearText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl },
  card: { backgroundColor: colors.surface, borderRadius: 20, padding: 18, marginBottom: 14, borderWidth: 1, borderColor: colors.borderLight },
  cardHeader: { fontSize: 11, fontWeight: '800', color: colors.textSecondary, letterSpacing: 0.6 },
  addressHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  addressAction: { fontSize: 12.5, fontWeight: '700', color: colors.primary },
  addressLabel: { fontSize: 14, lineHeight: 20, fontWeight: '700', color: colors.textPrimary },
  addressLine: { fontSize: 12, lineHeight: 18, color: colors.textSecondary },
  addressHint: { fontSize: 12, lineHeight: 17, fontWeight: '700', color: '#8C3A1C', marginTop: 4 },
  retry: { minHeight: 44, justifyContent: 'center' },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.borderLight },
  itemLast: { borderBottomWidth: 0, paddingBottom: 0 },
  itemInfo: { flex: 1, minWidth: 0 },
  itemName: { fontSize: 14, lineHeight: 19, fontWeight: '700', color: colors.textPrimary },
  itemUnit: { fontSize: 12, lineHeight: 17, color: colors.textSecondary },
  itemPrice: { fontSize: 13, lineHeight: 19, fontWeight: '700', color: colors.textPrimary, marginTop: 2 },
  itemUnavailable: { fontSize: 12, color: colors.error, marginTop: 2 },
  billRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingTop: 10 },
  billLabel: { fontSize: 13, color: colors.textSecondary },
  billValue: { fontSize: 13, fontWeight: '600', color: colors.textPrimary },
  note: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12, backgroundColor: colors.surfaceGreen },
  noteText: { flex: 1, fontSize: 12, lineHeight: 17, color: colors.primaryDark },
  bottomBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.borderLight },
  total: { flex: 1, minWidth: 0 },
  totalValue: { fontSize: 18, lineHeight: 24, fontWeight: '800', color: colors.textPrimary, letterSpacing: -0.3 },
  checkout: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 22, borderRadius: borderRadius.full, backgroundColor: colors.primary },
  checkoutText: { color: '#FFFFFF', fontSize: 14.5, fontWeight: '800' },
});
