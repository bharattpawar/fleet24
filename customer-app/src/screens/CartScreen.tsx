import { appStyles } from '../theme/appStyles';
import { ScreenHeader } from '../components/ScreenHeader';
import { GuestSyncBanner } from '../components/GuestSyncBanner';
import { UnconfirmedAddsBanner } from '../components/UnconfirmedAddsBanner';
import { promptUnconfirmedAdd } from '../hooks/promptUnconfirmedAdd';
import { UnconfirmedAddError } from '../context/unconfirmedAdds';
import { confirmCartForCheckout } from '../context/checkoutPreflight';
import { ScreenEmptyState } from '../components/ScreenEmptyState';
import { useServiceAreas } from '../context/DeliveryLocationContext';
import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Alert,
  ActivityIndicator,
  AppState,
} from 'react-native';
import { colors, spacing, borderRadius, elevation } from '../theme/tokens';
import { Ionicons } from '@expo/vector-icons';
import { useCart } from '../context/CartContext';
import { withSection } from '../api/section';
import { useSection } from '../context/SectionContext';
import { sectionWording } from '../utils/sectionWording';
import { useAuth } from '../context/AuthContext';
import { Button } from '../components/Button';
import { PressableScale } from '../components/ui/PressableScale';
import { confirm } from '../components/ui/ConfirmSheet';
import { CartItems } from '../components/cart/CartItems';
import { Bill, useConfirmedBill } from '../components/cart/Bill';
import { ChangingText } from '../components/ui/ChangingText';
import { PaymentVeil } from '../components/cart/PaymentVeil';
import { billPrice } from '../utils/money';
import { warn } from '../utils/haptics';
import { apiRequest } from '../api/client';
import { USE_MOCK_DATA, MOCK_ADDRESSES, MOCK_ORDERS } from '../api/mockData';
import { useAndroidBack } from '../hooks/useAndroidBack';
import { useIsActive } from '../navigation/LayerStack';
import { Address, AddressSelectionModal } from '../components/AddressSelectionModal';
import { useDeliveryLocation } from '../context/DeliveryLocationContext';
import { DeliveryEta, formatEta } from '../utils/deliveryEta';
import * as WebBrowser from 'expo-web-browser';
import * as Linking from 'expo-linking';
import { API_BASE_URL } from '../api/client';
import {
  ConfirmedOrderDetails,
  OrderConfirmationModal,
} from '../components/OrderConfirmationModal';
import {
  PaymentConflictDetails,
  PaymentConflictModal,
} from '../components/PaymentConflictModal';
import type { ActiveOrderSummary } from '../utils/activeOrder';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CouponSection } from '../components/CouponSection';
import { PAYMENTS_UNAVAILABLE_LABEL, usePaymentsAvailable } from '../api/usePaymentsAvailable';

// Ensures in-app browser handles complete auth/checkout sessions properly
WebBrowser.maybeCompleteAuthSession();

const GROCERY_EYEBROW = 'FLEET24 · GROCERY';

interface CartScreenProps {
  onBack: () => void;
  onViewOrders: () => void;
  onTrackOrder: (orderId: string) => void;
  onRequireAuth?: () => void;
  /** Leaves the cart and whatever is under it. */
  onBackToHome?: () => void;
}

export const CartScreen: React.FC<CartScreenProps> = ({
  onBack,
  onViewOrders,
  onTrackOrder,
  onRequireAuth,
  onBackToHome = onBack,
}) => {
  const section = useSection();
  const isGrocery = section === 'grocery';
  const words = sectionWording(section);
  // Grocery orders cannot be placed yet, so its checkout only explains that.
  const [isComingSoonOpen, setIsComingSoonOpen] = useState(false);
  useAndroidBack(() => {
    if (!isComingSoonOpen) return false;
    setIsComingSoonOpen(false);
    return true;
  });
  const serviceAreas = useServiceAreas();
  const insets = useSafeAreaInsets();
  const { cart, updateQuantity, removeItem, clearCart, fetchCart, applyPromo, removePromo, isSyncing, flushCart, addItem, hasUnresolvedAdds, retryConfirmation } = useCart();
  const canPay = usePaymentsAvailable();
  const paymentsAvailable = isGrocery || canPay;
  const { isAuthenticated } = useAuth();

  const delivery = useDeliveryLocation();
  // Mock mode keeps a local address list; live mode shares the selected address with Home.
  const [mockAddresses, setMockAddresses] = useState<Address[]>(USE_MOCK_DATA ? MOCK_ADDRESSES : []);
  const [mockSelected, setMockSelected] = useState<Address | null>(
    USE_MOCK_DATA ? MOCK_ADDRESSES.find((a) => a.isDefault) || MOCK_ADDRESSES[0] || null : null,
  );
  const addresses = USE_MOCK_DATA ? mockAddresses : delivery.addresses;
  const selectedAddress = USE_MOCK_DATA ? mockSelected : delivery.selectedAddress;
  const setSelectedAddress = (addr: Address | null) =>
    USE_MOCK_DATA ? setMockSelected(addr) : addr && delivery.selectAddress(addr);
  const [customerInstructions, setCustomerInstructions] = useState('');
  const [isAddressModalOpen, setIsAddressModalOpen] = useState(false);
  const [repinTarget, setRepinTarget] = useState<Address | null>(null);
  const [eta, setEta] = useState<DeliveryEta | null>(null);
  const [isPlacingOrder, setIsPlacingOrder] = useState(false);
  const isLoadingAddresses = !USE_MOCK_DATA && delivery.isLoading;

  // Confirmed order modal state
  const [checkoutNotice, setCheckoutNotice] = useState<{ title: string; message: string }>();
  const [confirmedOrder, setConfirmedOrder] = useState<ConfirmedOrderDetails | null>(null);
  const [isConfirmationOpen, setIsConfirmationOpen] = useState(false);
  const [conflictDetails, setConflictDetails] = useState<PaymentConflictDetails | null>(null);
  const [isConflictModalOpen, setIsConflictModalOpen] = useState(false);

  // A customer may have several active orders at once (food and grocery): show the latest and a count.
  const [activeOrders, setActiveOrders] = useState<ActiveOrderSummary[]>([]);
  const activeOrder = activeOrders[0] ?? null;

  // Proactively check for active fulfillment order
  const checkActiveOrder = async () => {
    if (USE_MOCK_DATA || !isAuthenticated) return;
    try {
      const res = await apiRequest<{ count: number; orders: ActiveOrderSummary[] }>('/orders/active/all');
      setActiveOrders(res?.orders ?? []);
    } catch {
      // Ignore background active-order check errors
    }
  };

  const isActive = useIsActive();
  useEffect(() => {
    // Tracking opens over the cart: look again when the customer comes back.
    if (!isActive) return;
    void Promise.resolve().then(() => checkActiveOrder());
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        checkActiveOrder();
      }
    });
    return () => {
      subscription.remove();
    };
  }, [isAuthenticated, isActive, section]);

  // Delivery time from the cart's outlet to the selected address (prep + pickup + road travel).
  const cartOutletId = cart?.outletId;
  const cartItemCount = cart?.items.length ?? 0;
  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => active && setEta(null));
    if (USE_MOCK_DATA || !isAuthenticated || !selectedAddress?.id || !cartOutletId || cartItemCount === 0) return;
    if (selectedAddress.needsLocationConfirmation || selectedAddress.isServiceable === false) return;
    apiRequest<{ deliveryEta: DeliveryEta | null }>(
      withSection(`/cart/delivery-estimate?addressId=${encodeURIComponent(selectedAddress.id)}`, section),
    )
      .then((res) => active && setEta(res.deliveryEta))
      .catch(() => active && setEta(null));
    return () => {
      active = false;
    };
  }, [isAuthenticated, selectedAddress?.id, selectedAddress?.needsLocationConfirmation, selectedAddress?.isServiceable, cartOutletId, cartItemCount, section]);
  const etaText = formatEta(eta);

  const handleAddNewAddress = async (newAddressDto: Omit<Address, 'id'>) => {
    if (USE_MOCK_DATA) {
      const mockCreated: Address = { id: `addr-mock-${Date.now()}`, ...newAddressDto };
      setMockAddresses((prev) => [mockCreated, ...prev]);
      setMockSelected(mockCreated);
      return;
    }
    await delivery.addAddress(newAddressDto);
  };

  const handleUpdateAddress = async (addressId: string, changes: Partial<Omit<Address, 'id'>>) => {
    const updated = await delivery.updateAddress(addressId, changes);
    setRepinTarget(null);
    return updated;
  };

  // The notice sits at the top of the page, so bring it into view.
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  useEffect(() => {
    if (!checkoutNotice) return;
    warn();
    scrollRef.current?.scrollTo({ y: 0, animated: true });
  }, [checkoutNotice]);

  const { bill, dimmed, hasTotal } = useConfirmedBill(cart, isSyncing);

  const askToClear = () =>
    confirm({
      title: 'Clear your cart?',
      message: 'All items will be removed.',
      confirmLabel: 'Clear cart',
      cancelLabel: 'Keep items',
      destructive: true,
      onConfirm: clearCart,
    });

  const notice = checkoutNotice && (
    <View style={styles.paymentFeedback}>
      <Ionicons name="information-circle-outline" size={24} color={colors.primary} />
      <View style={{ flex: 1, gap: 8 }}>
        <Text accessibilityRole="alert" style={styles.paymentFeedbackTitle}>{checkoutNotice.title}</Text>
        <Text style={styles.paymentFeedbackText}>{checkoutNotice.message}</Text>
        <Button title="View order & payment status" onPress={onViewOrders} />
      </View>
    </View>
  );

  const checkoutFeedback = (
    <>
      <OrderConfirmationModal
        visible={isConfirmationOpen}
        order={confirmedOrder}
        onTrackOrder={confirmedOrder?.paymentStatus === 'captured' && confirmedOrder.status === 'placed' ? () => {
          setIsConfirmationOpen(false);
          onTrackOrder(confirmedOrder.id);
        } : undefined}
        onViewOrders={() => {
          setIsConfirmationOpen(false);
          if (confirmedOrder) {
            onViewOrders();
          }
        }}
        onClose={() => {
          setIsConfirmationOpen(false);
          onBackToHome();
        }}
      />
      <PaymentConflictModal
        visible={isConflictModalOpen}
        conflict={conflictDetails}
        onViewOrders={() => {
          setIsConflictModalOpen(false);
          onViewOrders();
        }}
        onClose={() => {
          setIsConflictModalOpen(false);
          onBack();
        }}
      />
    </>
  );

  if (!cart || cart.items.length === 0) {
    return (
      <View style={[styles.container, { paddingTop: insets.top }]}>
        <View style={styles.pageHeader}><ScreenHeader title={words.cartTitle} subtitle={words.cartEmptyHeader} onBack={onBack} /></View>
        <View style={styles.page}>
          <View style={styles.banners}>
            <GuestSyncBanner />
            <UnconfirmedAddsBanner />
            {notice}
          </View>
          <ScreenEmptyState eyebrow={isGrocery ? GROCERY_EYEBROW : undefined} icon="cart-outline" title={words.cartEmpty} subtitle={words.cartEmptyHint(serviceAreas)} action={words.cartEmptyAction} onPress={onBack} />
          {/* The server empties the cart as soon as the order exists, before the payment page is ready. */}
          <PaymentVeil visible={isPlacingOrder} />
        </View>
        {checkoutFeedback}
      </View>
    );
  }

  if (isComingSoonOpen) {
    return (
      <View style={[styles.container, { paddingTop: insets.top }]}>
        <View style={styles.pageHeader}><ScreenHeader title="Checkout" subtitle="Grocery" onBack={() => setIsComingSoonOpen(false)} /></View>
        <ScreenEmptyState eyebrow={GROCERY_EYEBROW} icon="time-outline" title="Grocery checkout coming soon" subtitle="You can’t place grocery orders yet. No order was placed and nothing was charged. Your cart is saved." action="Back to grocery cart" onPress={() => setIsComingSoonOpen(false)} />
      </View>
    );
  }

  const handleCheckout = async () => {
    if (isGrocery) {
      setIsComingSoonOpen(true);
      return;
    }

    if (!isAuthenticated && !USE_MOCK_DATA) {
      if (onRequireAuth) {
        onRequireAuth();
      } else {
        Alert.alert('Sign In Required', 'Please sign in to place your order.');
      }
      return;
    }

    if (!selectedAddress) {
      setIsAddressModalOpen(true);
      return;
    }

    if (selectedAddress.needsLocationConfirmation) {
      setRepinTarget(selectedAddress);
      setIsAddressModalOpen(true);
      return;
    }

    if (selectedAddress.isServiceable === false) {
      Alert.alert(
        'We don’t deliver here yet',
        `Fleet24 currently delivers in ${serviceAreas}. Choose another address.`,
      );
      setIsAddressModalOpen(true);
      return;
    }

    try {
      setIsPlacingOrder(true);

      if (USE_MOCK_DATA) {
        setTimeout(async () => {
          setIsPlacingOrder(false);
          const mockOrderNum = `FLT-${new Date().getFullYear()}-${Math.floor(
            1000 + Math.random() * 9000,
          )}`;
          const mockId = `ord-mock-${Date.now()}`;

          const createdSummary: ConfirmedOrderDetails = {
            id: mockId,
            orderNumber: mockOrderNum,
            status: 'pending_payment',
            totalPayable: cart.totalPayable.toFixed(2),
            itemTotal: cart.itemTotal.toFixed(2),
            deliveryFee: cart.deliveryFee.toFixed(2),
            taxAmount: cart.taxAmount.toFixed(2),
            restaurantName: cart.restaurantName,
            outletName: cart.outletName,
            deliveryAddress: {
              label: selectedAddress.label,
              addressLine1: selectedAddress.addressLine1,
              addressLine2: selectedAddress.addressLine2,
              city: selectedAddress.city,
              postalCode: selectedAddress.postalCode,
            },
            itemCount: cart.itemCount,
            placedAt: new Date().toISOString(),
            paymentStatus: 'pending',
            customerInstructions: customerInstructions.trim() || undefined,
          };

          // Append to mock orders list so it immediately appears in the Orders tab
          MOCK_ORDERS.unshift({
            id: mockId,
            orderNumber: mockOrderNum,
            restaurantName: cart.restaurantName,
            outletName: cart.outletName,
            status: 'pending_payment',
            totalPayable: cart.totalPayable.toFixed(2),
            itemCount: cart.itemCount,
            createdAt: new Date().toISOString(),
          });

          await clearCart();
          setConfirmedOrder(createdSummary);
          setIsConfirmationOpen(true);
        }, 600);
        return;
      }

      // 0. Wait for every pending cart change and confirm the server's own cart matches what is
      //    on screen. The order is built by the server from that cart with server pricing.
      const preflight = await confirmCartForCheckout(flushCart, cart, hasUnresolvedAdds);
      if (!preflight.ok) {
        setCheckoutNotice({ title: preflight.title, message: preflight.message });
        return;
      }

      // 1. Live Backend Order Creation (pending_payment)
      const order = await apiRequest<{
        id: string;
        orderNumber: string;
        status: string;
        itemTotal: string;
        deliveryFee: string;
        taxAmount: string;
        discountAmount: string;
        totalPayable: string;
        deliveryAddressSnapshot: Address;
        placedAt: string;
        paymentStatus: string;
      }>('/orders', {
        method: 'POST',
        body: JSON.stringify({
          deliveryAddressId: selectedAddress.id,
          customerInstructions: customerInstructions.trim() || undefined,
          idempotencyKey: `ord_${Date.now()}_${Math.random().toString(36).substring(7)}`,
        }),
      });

      // Clear local/backend cart state now that order is safely created
      await fetchCart();

      // 2. Request Payment Session for Razorpay
      let paymentSession: {
        orderId: string;
        orderNumber: string;
        razorpayOrderId: string;
        keyId: string;
        amount: number;
        currency: string;
        status: string;
        checkoutUrl?: string;
      };

      try {
        paymentSession = await apiRequest(`/orders/${order.id}/payment-session`, {
          method: 'POST',
        });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Failed to initialize payment session';
        setCheckoutNotice({ title: 'Payment Notice', message: `${msg}. Your order #${order.orderNumber} is saved under Orders. You can pay from there.` });
        return;
      }

      // 3. Launch Razorpay Checkout in WebBrowser
      const returnUrl = Linking.createURL('payment-callback');
      const checkoutEndpoint = `${API_BASE_URL}/payments/checkout/${order.id}?returnUrl=${encodeURIComponent(returnUrl)}`;

      let browserResult: WebBrowser.WebBrowserAuthSessionResult;
      try {
        browserResult = await WebBrowser.openAuthSessionAsync(checkoutEndpoint, returnUrl);
      } catch (launchErr: unknown) {
        const msg = launchErr instanceof Error ? launchErr.message : 'Browser launch failed';
        const isPopupBlocked = msg.toLowerCase().includes('popup') || msg.toLowerCase().includes('blocked');
        setCheckoutNotice({
          title: isPopupBlocked ? 'Popup Blocked' : 'Checkout Notice',
          message: isPopupBlocked
            ? `Your browser blocked the payment popup for order #${order.orderNumber}. Allow popups or tap "View order & payment status" to complete payment.`
            : `${msg}. You can complete payment later from Orders.`,
        });
        return;
      }

      // 4. Verify Gateway Callback Result
      if (browserResult.type === 'success' && browserResult.url) {
        const parsed = Linking.parse(browserResult.url);
        const params = parsed.queryParams || {};

        if (params.status === 'failed') {
          const reason = typeof params.reason === 'string' && params.reason.trim() ? params.reason.trim() : 'Payment could not be completed.';
          setCheckoutNotice({
            title: 'Payment Failed',
            message: `${reason} Order #${order.orderNumber} is saved in Orders so you can retry payment anytime.`,
          });
          return;
        }

        if (params.status === 'cancelled') {
          setCheckoutNotice({ title: 'Checkout Cancelled', message: `Order #${order.orderNumber} is saved in your orders. You can complete payment whenever you are ready.` });
          return;
        }

        const rzpPaymentId = params.razorpay_payment_id as string;
        const rzpOrderId = (params.razorpay_order_id as string) || paymentSession.razorpayOrderId;
        const rzpSignature = params.razorpay_signature as string;

        if (!rzpPaymentId || !rzpSignature) {
          setCheckoutNotice({ title: 'Verifying Payment', message: 'We did not receive a direct callback signature. Open Orders to check the latest payment status.',
           });
          return;
        }

        // 5. Submit to Backend for Authoritative HMAC Verification
        try {
          const verifyResult = await apiRequest<{
            verified: boolean;
            orderId: string;
            orderNumber: string;
            orderStatus: string;
            paymentId: string;
            paymentStatus: string;
            amount: string;
            isConflict?: boolean;
          }>('/payments/verify', {
            method: 'POST',
            body: JSON.stringify({
              razorpayOrderId: rzpOrderId,
              razorpayPaymentId: rzpPaymentId,
              razorpaySignature: rzpSignature,
            }),
          });

          // Case A: Confirmed Placement into Fulfillment Queue
          if (
            verifyResult.verified &&
            verifyResult.orderId === order.id &&
            verifyResult.paymentStatus === 'captured' &&
            verifyResult.orderStatus === 'placed'
          ) {
            const confirmedSummary: ConfirmedOrderDetails = {
              id: order.id,
              orderNumber: order.orderNumber,
              status: 'placed',
              totalPayable: order.totalPayable,
              itemTotal: order.itemTotal,
              deliveryFee: order.deliveryFee,
              taxAmount: order.taxAmount,
              discountAmount: order.discountAmount,
              restaurantName: cart.restaurantName,
              outletName: cart.outletName,
              deliveryAddress: {
                label: order.deliveryAddressSnapshot.label,
                addressLine1: order.deliveryAddressSnapshot.addressLine1,
                addressLine2: order.deliveryAddressSnapshot.addressLine2,
                city: order.deliveryAddressSnapshot.city,
                postalCode: order.deliveryAddressSnapshot.postalCode,
              },
              itemCount: cart.itemCount,
              placedAt: order.placedAt,
              paymentStatus: 'captured',
              customerInstructions: customerInstructions.trim() || undefined,
            };

            setConfirmedOrder(confirmedSummary);
            setIsConfirmationOpen(true);
            return;
          }

          // Case B: Captured Payment Conflict (Dual Active Fulfillment Order Detected)
          if (
            verifyResult.verified &&
            verifyResult.orderId === order.id &&
            verifyResult.paymentStatus === 'captured' &&
            (verifyResult.orderStatus === 'payment_conflict' || verifyResult.isConflict)
          ) {
            setConflictDetails({
              orderId: order.id,
              orderNumber: order.orderNumber,
              capturedAmount: verifyResult.amount || order.totalPayable,
              currency: 'INR',
              paymentId: verifyResult.paymentId,
              providerPaymentId: rzpPaymentId,
              restaurantName: cart.restaurantName,
              outletName: cart.outletName,
              detectedAt: new Date().toISOString(),
            });
            setIsConflictModalOpen(true);
            return;
          }

          // Case C: Authorized / Awaiting Webhook Finalization / Unresolved Gateway Capture
          setCheckoutNotice({
            title: 'Verifying Payment',
            message:
              'Payment capture is being confirmed by your bank. Check Orders for the latest status.',
          });
        } catch (verifyErr: unknown) {
          const msg = verifyErr instanceof Error ? verifyErr.message : 'Verification failed';
          setCheckoutNotice({
            title: 'Payment Verification Notice',
            message: `${msg}. If money was debited, your order will update automatically via webhook.`,
          });
          return;
        }
      } else {
        // User closed the browser session manually
        setCheckoutNotice({
          title: 'Checkout Dismissed',
          message: `Order #${order.orderNumber} is pending payment. You can pay from the Orders tab whenever you're ready.`,
        });
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Checkout failed';
      Alert.alert('Checkout Notice', msg);
    } finally {
      setIsPlacingOrder(false);
    }
  };

  const buttonLabel = isGrocery
    ? 'Checkout'
    : !paymentsAvailable
    ? PAYMENTS_UNAVAILABLE_LABEL
    : !isAuthenticated
    ? 'Sign in to order'
    : !selectedAddress
    ? 'Add delivery address'
    : selectedAddress.needsLocationConfirmation
    ? 'Confirm delivery location'
    : selectedAddress.isServiceable === false
    ? 'Change address'
    : isSyncing
    ? 'Updating cart…'
    : 'Proceed to Pay';

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <View style={styles.pageHeader}>
        <ScreenHeader
          title={words.cartTitle}
          subtitle={cart.restaurantName}
          onBack={onBack}
          action={
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Clear cart" onPress={askToClear} style={styles.clear}>
              <Text style={styles.clearText}>Clear</Text>
            </TouchableOpacity>
          }
        />
      </View>

      <View style={styles.page}>
        <ScrollView ref={scrollRef} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          <GuestSyncBanner />
          <UnconfirmedAddsBanner />
          {notice}

          {activeOrder && (
            <TouchableOpacity style={styles.activeOrder} activeOpacity={0.88} accessibilityRole="button" onPress={() => onTrackOrder(activeOrder.id)}>
              <View style={styles.grow}>
                <Text style={styles.activeOrderTitle}>
                  {activeOrders.length > 1
                    ? `${activeOrders.length} orders in progress · latest #${activeOrder.orderNumber}`
                    : `Order #${activeOrder.orderNumber} is in progress`}
                </Text>
                <Text style={styles.activeOrderText}>You can still place another order. Tap to track your latest delivery.</Text>
              </View>
              <Text style={styles.activeOrderTrack}>Track</Text>
              <Ionicons name="chevron-forward" size={16} color={colors.warningText} />
            </TouchableOpacity>
          )}

          <TouchableOpacity
            style={[styles.card, styles.address]}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityHint={selectedAddress ? 'Changes the delivery address' : undefined}
            onPress={() => {
              if (selectedAddress?.needsLocationConfirmation) setRepinTarget(selectedAddress);
              setIsAddressModalOpen(true);
            }}
          >
            <View style={styles.addressIcon}><Ionicons name="location" size={20} color={colors.primary} /></View>
            {isLoadingAddresses ? (
              <ActivityIndicator size="small" color={colors.primary} style={styles.grow} />
            ) : selectedAddress ? (
              <View style={styles.grow}>
                <Text style={styles.addressTitle} numberOfLines={1}>
                  {etaText ? `Delivery in ${etaText}` : 'Deliver'} to {selectedAddress.label || 'Home'}
                </Text>
                <Text style={styles.addressText} numberOfLines={2}>
                  {[selectedAddress.addressLine1, selectedAddress.addressLine2, [selectedAddress.city, selectedAddress.postalCode].filter(Boolean).join(' ')].filter(Boolean).join(', ')}
                </Text>
                {selectedAddress.needsLocationConfirmation ? (
                  <Text style={styles.addressProblem}>Tap to confirm this location on the map</Text>
                ) : selectedAddress.isServiceable === false ? (
                  <Text style={styles.addressProblem}>We don’t deliver to this address yet</Text>
                ) : null}
              </View>
            ) : (
              <Text style={[styles.addressTitle, styles.grow]}>Add or select a delivery address</Text>
            )}
            <Text style={styles.link}>{selectedAddress ? 'Change' : 'Select'}</Text>
          </TouchableOpacity>

          <View style={[styles.card, styles.items]}>
            <CartItems
              items={cart.items}
              onRemove={(item) => void removeItem(item.id)}
              onIncrement={(item) =>
                void updateQuantity(item.id, item.quantity + 1).catch((err) => {
                  if (!(err instanceof UnconfirmedAddError)) return;
                  promptUnconfirmedAdd(err, {
                    retry: () => retryConfirmation(err.unconfirmed.mutationId).catch(() => undefined),
                    addSeparately: () =>
                      addItem(cart.outletId, item.menuItemId, 1, undefined, { separate: true }).catch(() => undefined),
                  });
                })
              }
              onDecrement={(item) => {
                if (item.quantity <= 1) {
                  removeItem(item.id);
                } else {
                  updateQuantity(item.id, item.quantity - 1);
                }
              }}
            />
            <TouchableOpacity style={styles.addMore} onPress={onBack} accessibilityRole="button">
              <Ionicons name="add" size={20} color={colors.primary} />
              <Text style={styles.link}>Add more items</Text>
            </TouchableOpacity>
          </View>

          <View style={[styles.card, styles.note]}>
            <Ionicons name="create-outline" size={20} color={colors.textSecondary} />
            <TextInput
              style={styles.noteInput}
              accessibilityLabel={isGrocery ? 'Delivery note' : 'Cooking or delivery note'}
              placeholder={words.notesHint}
              placeholderTextColor={colors.textMuted}
              value={customerInstructions}
              onChangeText={setCustomerInstructions}
              maxLength={120}
              multiline
            />
          </View>

          <CouponSection
            promo={cart.promo}
            canUseCoupons={isAuthenticated && !USE_MOCK_DATA}
            onApply={applyPromo}
            onRemove={removePromo}
          />

          <View style={styles.card}>
            <Bill bill={bill ?? cart} dimmed={dimmed} hasTotal={hasTotal} />
          </View>

          <Text style={styles.policy}>
            {isGrocery ? 'Grocery checkout is coming soon. Your cart stays saved until then.' : 'Review your final amount before continuing to payment. UPI, cards and netbanking are available at checkout.'}
          </Text>
        </ScrollView>

        <View style={[styles.payBar, { paddingBottom: insets.bottom + spacing.md }]}>
          <View style={styles.payTotal}>
            <Text style={styles.payLabel} numberOfLines={1}>{(bill ?? cart).deliveryFeePending ? 'Before delivery fee' : 'To pay'}</Text>
            <ChangingText value={hasTotal ? billPrice((bill ?? cart).totalPayable) : 'Updating…'} dimmed={dimmed} style={styles.payAmount} />
          </View>
          <PressableScale
            containerStyle={styles.payTarget}
            style={[styles.payButton, isPlacingOrder && styles.payBusy]}
            accessibilityLabel={buttonLabel}
            accessibilityState={{ busy: isPlacingOrder || isSyncing, disabled: isPlacingOrder || isSyncing || !paymentsAvailable }}
            disabled={isPlacingOrder || isSyncing || !paymentsAvailable}
            onPress={handleCheckout}
          >
            {isPlacingOrder ? <ActivityIndicator size="small" color={colors.surface} /> : <Text style={styles.payText}>{buttonLabel}</Text>}
          </PressableScale>
        </View>
        <PaymentVeil visible={isPlacingOrder} />
      </View>

      <AddressSelectionModal
        visible={isAddressModalOpen}
        addresses={addresses}
        selectedAddressId={selectedAddress?.id || null}
        onSelectAddress={(addr) => setSelectedAddress(addr)}
        onAddAddress={handleAddNewAddress}
        onUpdateAddress={handleUpdateAddress}
        repinAddress={repinTarget}
        onClose={() => {
          setIsAddressModalOpen(false);
          setRepinTarget(null);
        }}
      />

      {checkoutFeedback}
    </View>
  );
};

const styles = appStyles({
  container: { flex: 1, backgroundColor: colors.background },
  pageHeader: { paddingHorizontal: spacing.lg },
  page: { flex: 1 },
  banners: { paddingHorizontal: spacing.lg, gap: spacing.md },
  grow: { flex: 1, minWidth: 0 },
  clear: { minHeight: 44, minWidth: 44, justifyContent: 'center', alignItems: 'flex-end' },
  clearText: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.textSecondary },
  scrollContent: { padding: spacing.lg, paddingTop: spacing.xs, gap: spacing.md },
  paymentFeedback: { flexDirection: 'row', gap: spacing.md, padding: spacing.lg, borderRadius: borderRadius.lg, backgroundColor: colors.surfaceGreen, borderWidth: 1, borderColor: colors.border },
  paymentFeedbackTitle: { fontSize: 16, lineHeight: 21, fontWeight: '800', color: colors.textPrimary },
  paymentFeedbackText: { fontSize: 14, lineHeight: 20, color: colors.textSecondary },
  activeOrder: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.md, borderRadius: borderRadius.lg, backgroundColor: colors.warningSurface },
  activeOrderTitle: { fontSize: 14, lineHeight: 20, fontWeight: '700', color: colors.warningText },
  activeOrderText: { fontSize: 12, lineHeight: 17, color: colors.warningText },
  activeOrderTrack: { fontSize: 14, lineHeight: 20, fontWeight: '700', color: colors.warningText },
  card: { backgroundColor: colors.surface, borderRadius: borderRadius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.lg },
  address: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  addressIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.surfaceGreen, alignItems: 'center', justifyContent: 'center' },
  addressTitle: { fontSize: 14, lineHeight: 20, fontWeight: '700', color: colors.textPrimary },
  addressText: { fontSize: 12, lineHeight: 17, color: colors.textSecondary },
  addressProblem: { marginTop: spacing.xs, fontSize: 12, lineHeight: 17, fontWeight: '700', color: colors.accentText },
  link: { fontSize: 14, lineHeight: 20, fontWeight: '700', color: colors.primary, flexShrink: 0 },
  items: { paddingVertical: spacing.xs },
  addMore: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: spacing.xs, borderTopWidth: 1, borderTopColor: colors.borderLight },
  note: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.xs },
  noteInput: { flex: 1, minHeight: 48, paddingVertical: spacing.md, fontSize: 14, lineHeight: 20, color: colors.textPrimary },
  policy: { fontSize: 12, lineHeight: 17, color: colors.textSecondary, paddingHorizontal: spacing.xs, paddingBottom: spacing.md },
  payBar: { minHeight: 76, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingTop: spacing.md, backgroundColor: colors.surface, boxShadow: elevation.sheet },
  payTotal: { flexShrink: 1, minWidth: 96 },
  payLabel: { fontSize: 12, lineHeight: 17, color: colors.textSecondary },
  payAmount: { fontSize: 20, lineHeight: 26, fontWeight: '800', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  payTarget: { flex: 1 },
  payButton: { minHeight: 52, borderRadius: borderRadius.md, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.md },
  payBusy: { opacity: 1 },
  payText: { fontSize: 16, lineHeight: 22, fontWeight: '700', color: colors.surface, textAlign: 'center' },
});
