import { appStyles } from '../theme/appStyles';
import { ScreenHeader } from '../components/ScreenHeader';
import { GuestSyncBanner } from '../components/GuestSyncBanner';
import { UnconfirmedAddsBanner } from '../components/UnconfirmedAddsBanner';
import { promptUnconfirmedAdd } from '../hooks/promptUnconfirmedAdd';
import { UnconfirmedAddError } from '../context/unconfirmedAdds';
import { confirmCartForCheckout } from '../context/checkoutPreflight';
import { ScreenEmptyState } from '../components/ScreenEmptyState';
import { useServiceAreas } from '../context/DeliveryLocationContext';
import React, { useState, useEffect } from 'react';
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
import { colors, spacing, typography, borderRadius } from '../theme/tokens';
import { Ionicons } from '@expo/vector-icons';
import { useCart } from '../context/CartContext';
import { sectionOf, withSection } from '../api/section';
import { useSection } from '../context/SectionContext';
import { sectionWording } from '../utils/sectionWording';
import { useAuth } from '../context/AuthContext';
import { Button } from '../components/Button';
import { QuantityStepper } from '../components/QuantityStepper';
import { apiRequest } from '../api/client';
import { USE_MOCK_DATA, MOCK_ADDRESSES, MOCK_ORDERS } from '../api/mockData';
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
import {
  ActiveOrderSummary,
  ActiveOrderWarningModal,
} from '../components/ActiveOrderWarningModal';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { taxLabel } from '../utils/taxes';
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
}

export const CartScreen: React.FC<CartScreenProps> = ({
  onBack,
  onViewOrders,
  onTrackOrder,
  onRequireAuth,
}) => {
  const section = useSection();
  const isGrocery = section === 'grocery';
  const words = sectionWording(section);
  // Grocery orders cannot be placed yet, so its checkout only explains that.
  const [isComingSoonOpen, setIsComingSoonOpen] = useState(false);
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

  // Proactive active order detection & warning sheet state
  const [activeOrder, setActiveOrder] = useState<ActiveOrderSummary | null>(null);
  const [isActiveOrderModalOpen, setIsActiveOrderModalOpen] = useState(false);

  // Proactively check for active fulfillment order
  const checkActiveOrder = async () => {
    if (USE_MOCK_DATA || !isAuthenticated) return;
    try {
      const res = await apiRequest<{
        hasActiveOrder: boolean;
        activeOrder: ActiveOrderSummary | null;
      }>(withSection('/orders/active', section));
      // One active order per section: an active grocery order does not hold up a food order.
      if (res && res.hasActiveOrder && res.activeOrder && sectionOf(res.activeOrder) === section) {
        setActiveOrder(res.activeOrder);
      } else {
        setActiveOrder(null);
      }
    } catch {
      // Ignore background active-order check errors
    }
  };

  useEffect(() => {
    void Promise.resolve().then(() => checkActiveOrder());
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        checkActiveOrder();
      }
    });
    return () => {
      subscription.remove();
    };
  }, [isAuthenticated, section]);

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

  const checkoutFeedback = (
    <>
      {checkoutNotice && (
        <View style={styles.paymentFeedback}>
          <Ionicons name="information-circle-outline" size={24} color={colors.primary} />
          <View style={{ flex: 1, gap: 8 }}>
            <Text accessibilityRole="alert" style={styles.paymentFeedbackTitle}>{checkoutNotice.title}</Text>
            <Text style={styles.paymentFeedbackText}>{checkoutNotice.message}</Text>
            <Button title="View order & payment status" onPress={onViewOrders} />
          </View>
        </View>
      )}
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
          onBack();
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
      <ActiveOrderWarningModal
        visible={isActiveOrderModalOpen}
        activeOrder={activeOrder}
        onTrackOrder={(orderId) => {
          setIsActiveOrderModalOpen(false);
          onTrackOrder(orderId);
        }}
        onClose={() => setIsActiveOrderModalOpen(false)}
      />
    </>
  );

  if (!cart || cart.items.length === 0) {
    return (
      <View style={[styles.emptyContainer, { paddingTop: Math.max(insets.top, 14) }]}>
        <View style={styles.pageHeader}><ScreenHeader title={words.cartTitle} subtitle={words.cartEmptyHeader} onBack={onBack} /></View>
        <GuestSyncBanner />
        <UnconfirmedAddsBanner />
        <ScreenEmptyState eyebrow={isGrocery ? GROCERY_EYEBROW : undefined} icon="cart-outline" title={words.cartEmpty} subtitle={words.cartEmptyHint(serviceAreas)} action={words.cartEmptyAction} onPress={onBack} />
        {checkoutFeedback}
      </View>
    );
  }

  if (isComingSoonOpen) {
    return (
      <View style={[styles.emptyContainer, { paddingTop: Math.max(insets.top, 14) }]}>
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
      if (err instanceof Error && 'code' in err && (err as any).code === 'ACTIVE_ORDER_IN_PROGRESS') {
        const activeOrd = (err as any).activeOrder;
        if (activeOrd) {
          setActiveOrder(activeOrd);
        }
        setIsActiveOrderModalOpen(true);
        return;
      }
      const msg = err instanceof Error ? err.message : 'Checkout failed';
      Alert.alert('Checkout Notice', msg);
    } finally {
      setIsPlacingOrder(false);
    }
  };

  return (
    <View style={styles.container}>
      {/* Top Bar */}
      <View style={[styles.pageHeader, { paddingTop: Math.max(insets.top, 14) }]}>
        <ScreenHeader title={`${words.cartTitle} (${cart.itemCount})`} subtitle={words.cartHeader} onBack={onBack} action={<TouchableOpacity accessibilityRole="button" accessibilityLabel="Clear cart" onPress={clearCart} style={styles.clearBtn}><Text style={styles.clearHeaderText}>Clear</Text></TouchableOpacity>} />
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <GuestSyncBanner />
        <UnconfirmedAddsBanner />
        <View style={styles.checkoutOverview}>
          <Text style={styles.checkoutEyebrow}>{words.cartEyebrow}</Text>
          <Text style={styles.checkoutHeading}>Review your order</Text>
          <Text style={styles.checkoutSubtitle}>{cart.itemCount} {cart.itemCount === 1 ? 'item' : 'items'} from {cart.restaurantName}</Text>
          <View style={styles.checkoutSteps}>
            {['Delivery address', 'Review items', 'Payment'].map((label, index) => (
              <View key={label} style={styles.checkoutStep}>
                <View style={styles.checkoutStepNumber}><Text style={styles.checkoutStepNumberText}>{index + 1}</Text></View>
                <Text style={styles.checkoutStepLabel}>{label}</Text>
              </View>
            ))}
          </View>
          <Text style={styles.checkoutFooter}>{cart.deliveryFeePending ? 'Delivery fee will be confirmed after selecting your address.' : etaText ? `Estimated delivery: ${etaText}` : 'Review delivery details below before paying.'}</Text>
        </View>
        {/* Proactive Active Order Warning Banner */}
        {activeOrder && (
          <TouchableOpacity
            style={styles.activeOrderBanner}
            activeOpacity={0.88}
            onPress={() => onTrackOrder(activeOrder.id)}
          >
            <View style={styles.activeOrderBannerLeft}>
              <View style={styles.activeOrderPulseDot} />
              <View style={{ flex: 1 }}>
                <Text style={styles.activeOrderBannerTitle}>
                  Order #{activeOrder.orderNumber} is in progress
                </Text>
                <Text style={styles.activeOrderBannerSub}>
                  You already have an active order in progress. Tap to track your delivery.
                </Text>
              </View>
            </View>
            <View style={styles.activeOrderTrackBtn}>
              <Text style={styles.activeOrderTrackText}>Track</Text>
              <Ionicons name="arrow-forward" size={12} color="#FFFFFF" />
            </View>
          </TouchableOpacity>
        )}

        {/* Restaurant Header */}
        <View style={styles.outletBox}>
          <View style={styles.outletIconCircle}>
            <Ionicons name={words.icon} size={17} color={colors.primary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.outletName}>{cart.restaurantName}</Text>
            <Text style={styles.outletAddress}>{cart.outletName}</Text>
          </View>
          {etaText ? (
            <View style={styles.etaPill} accessibilityLabel={`Arrives in ${etaText}`}>
              <Ionicons name="time-outline" size={12} color={colors.primary} />
              <Text style={styles.etaPillText}>{etaText}</Text>
            </View>
          ) : null}
        </View>

        {/* Delivery Address Selector Card */}
        <View style={styles.sectionCard}>
          <View style={styles.addressHeaderRow}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Ionicons name="location" size={15} color={colors.primary} />
              <Text style={styles.sectionHeader}>DELIVER TO</Text>
            </View>
            <TouchableOpacity onPress={() => setIsAddressModalOpen(true)} activeOpacity={0.7}>
              <Text style={styles.changeActionText}>
                {selectedAddress ? 'Change' : 'Select'}
              </Text>
            </TouchableOpacity>
          </View>

          {isLoadingAddresses ? (
            <ActivityIndicator size="small" color={colors.primary} style={{ marginVertical: 8 }} />
          ) : selectedAddress ? (
            <TouchableOpacity
              style={styles.selectedAddressPreview}
              activeOpacity={0.7}
              onPress={() => {
                if (selectedAddress.needsLocationConfirmation) setRepinTarget(selectedAddress);
                setIsAddressModalOpen(true);
              }}
            >
              <View style={styles.selectedAddressBadge}>
                <Text style={styles.selectedAddressBadgeText}>
                  {selectedAddress.label || 'Home'}
                </Text>
              </View>
              <Text style={styles.selectedAddress1} numberOfLines={1}>
                {selectedAddress.addressLine1}
              </Text>
              <Text style={styles.selectedAddress2} numberOfLines={1}>
                {selectedAddress.addressLine2 ? `${selectedAddress.addressLine2}, ` : ''}
                {[selectedAddress.city, selectedAddress.postalCode].filter(Boolean).join(' ')}
              </Text>
              {selectedAddress.needsLocationConfirmation ? (
                <Text style={styles.confirmLocationHint}>Tap to confirm this location on the map</Text>
              ) : selectedAddress.isServiceable === false ? (
                <Text style={styles.confirmLocationHint}>We don’t deliver to this address yet</Text>
              ) : null}
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={styles.noAddressBox}
              activeOpacity={0.8}
              onPress={() => setIsAddressModalOpen(true)}
            >
              <Ionicons name="add-circle-outline" size={20} color={colors.primary} />
              <Text style={styles.noAddressText}>Add or select a delivery address</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Item Rows */}
        <View style={styles.sectionCard}>
          <Text style={styles.sectionHeader}>ORDER ITEMS</Text>
          {cart.items.map((item, index) => (
            <View
              key={item.id}
              style={[
                styles.itemRow,
                index === cart.items.length - 1 && { borderBottomWidth: 0 },
              ]}
            >
              <View style={styles.itemInfo}>
                <Text style={styles.itemName} numberOfLines={1}>
                  {item.name}
                </Text>
                {item.packSize ? <Text style={styles.itemPackSize}>{item.packSize}</Text> : null}
                <Text style={styles.itemPrice}>
                  ₹{item.unitPrice.toFixed(0)} each
                  {item.originalUnitPrice != null && item.originalUnitPrice > item.unitPrice && (
                    <Text style={styles.itemStrikePrice}>  ₹{item.originalUnitPrice.toFixed(0)}</Text>
                  )}
                  {item.discountLabel ? <Text style={styles.itemDiscountLabel}>  {item.discountLabel}</Text> : null}
                </Text>
              </View>

              <View style={styles.itemActions}>
                <QuantityStepper
                  quantity={item.quantity}
                  onIncrement={() =>
                    updateQuantity(item.id, item.quantity + 1).catch((err) => {
                      if (!(err instanceof UnconfirmedAddError)) return;
                      promptUnconfirmedAdd(err, {
                        retry: () => retryConfirmation(err.unconfirmed.mutationId).catch(() => undefined),
                        addSeparately: () =>
                          addItem(cart.outletId, item.menuItemId, 1, undefined, { separate: true }).catch(() => undefined),
                      });
                    })
                  }
                  onDecrement={() => {
                    if (item.quantity <= 1) {
                      removeItem(item.id);
                    } else {
                      updateQuantity(item.id, item.quantity - 1);
                    }
                  }}
                />
                <Text style={styles.itemTotalText}>₹{item.totalPrice.toFixed(0)}</Text>
              </View>
            </View>
          ))}
        </View>

        {/* Delivery / Kitchen Instructions */}
        <View style={styles.sectionCard}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6 }}>
            <Ionicons name="create-outline" size={15} color={colors.primary} />
            <Text style={styles.sectionHeader}>{words.notes}</Text>
          </View>
          <TextInput
            style={styles.instructionsInput}
            placeholder={words.notesHint}
            placeholderTextColor={colors.textMuted}
            value={customerInstructions}
            onChangeText={setCustomerInstructions}
            maxLength={120}
          />
        </View>

        {/* Admin coupon codes */}
        <CouponSection
          promo={cart.promo}
          canUseCoupons={isAuthenticated && !USE_MOCK_DATA}
          onApply={applyPromo}
          onRemove={removePromo}
        />

        {/* Bill Summary */}
        <View style={styles.sectionCard}>
          <Text style={styles.sectionHeader}>BILL BREAKDOWN</Text>

          <View style={styles.billRow}>
            <Text style={styles.billLabel}>Item Total</Text>
            <Text style={styles.billValue}>₹{cart.itemTotal.toFixed(0)}</Text>
          </View>

          <View style={styles.billRow}>
            <Text style={styles.billLabel}>Delivery Partner Fee</Text>
            <Text style={styles.billValue}>{cart.deliveryFeePending ? 'at checkout' : `₹${cart.deliveryFee.toFixed(0)}`}</Text>
          </View>

          {cart.discountAmount > 0 && (
            <View style={styles.billRow}>
              <Text style={[styles.billLabel, styles.billSaving]}>
                Coupon discount{cart.promo?.code ? ` (${cart.promo.code})` : ''}
              </Text>
              <Text style={[styles.billValue, styles.billSaving]}>-₹{cart.discountAmount.toFixed(0)}</Text>
            </View>
          )}

          <View style={styles.billRow}>
            <Text style={styles.billLabel}>{taxLabel(cart.taxes)}</Text>
            <Text style={styles.billValue}>₹{cart.taxAmount.toFixed(0)}</Text>
          </View>

          <View style={[styles.billRow, styles.totalRow]}>
            <Text style={styles.totalLabel}>To Pay</Text>
            <Text style={styles.totalValue}>₹{cart.totalPayable.toFixed(2)}</Text>
          </View>

          {(cart.dishSavings ?? 0) + cart.discountAmount > 0 && (
            <Text style={styles.savingsNote}>
              You save ₹{((cart.dishSavings ?? 0) + cart.discountAmount).toFixed(0)} on this order
            </Text>
          )}
        </View>

        {/* Payment Policy Notice */}
        <View style={styles.noticeBox}>
          <Ionicons name="shield-checkmark" size={16} color={colors.accent} />
          <Text style={styles.noticeText}>
            {isGrocery ? 'Grocery checkout is coming soon. Your cart stays saved until then.' : 'Review your final amount before continuing to payment. UPI, cards and netbanking are available at checkout.'}
          </Text>
        </View>
      </ScrollView>

      {/* Sticky Bottom Checkout Action */}
      <View style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, 14) }]}>
        <View style={styles.bottomTotalCol}>
          <Text style={styles.bottomLabel}>{cart.deliveryFeePending ? 'BEFORE DELIVERY FEE' : 'TOTAL PAYABLE'}</Text>
          <Text style={styles.bottomTotal}>₹{cart.totalPayable.toFixed(2)}</Text>
        </View>

        <TouchableOpacity
          style={[styles.checkoutBtn, !paymentsAvailable && { opacity: 0.55 }]}
          accessibilityRole="button"
          accessibilityState={{ busy: isPlacingOrder || isSyncing, disabled: isPlacingOrder || isSyncing || !paymentsAvailable }}
          activeOpacity={0.88}
          disabled={isPlacingOrder || isSyncing || !paymentsAvailable}
          onPress={handleCheckout}
        >
          {isPlacingOrder ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <>
              <Text style={styles.checkoutBtnText}>
                {isGrocery
                  ? 'Checkout'
                  : !paymentsAvailable
                  ? PAYMENTS_UNAVAILABLE_LABEL
                  : !isAuthenticated
                  ? 'Sign In to Order'
                  : !selectedAddress
                  ? 'Select Address'
                  : selectedAddress.needsLocationConfirmation
                  ? 'Confirm delivery location'
                  : selectedAddress.isServiceable === false
                  ? 'Change address'
                  : isSyncing
                  ? 'Updating cart…'
                  : 'Proceed to Pay'}
              </Text>
              <Ionicons name="arrow-forward" size={15} color="#FFFFFF" />
            </>
          )}
        </TouchableOpacity>
      </View>

      {/* Address Selection Modal */}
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

      {/* Order Confirmation Modal */}
      {checkoutFeedback}
    </View>
  );
};

const styles = appStyles({
  itemPackSize: { fontSize: 12, lineHeight: 17, color: colors.textSecondary },
  checkoutOverview: { backgroundColor: colors.primaryDark, borderRadius: 26, padding: 22, marginBottom: 18 },
  checkoutEyebrow: { color: colors.citrusLime, fontSize: 11, fontWeight: '800', letterSpacing: 1.5 },
  checkoutHeading: { color: '#FFFFFF', fontSize: 28, fontWeight: '800', marginTop: 7, letterSpacing: -0.7 },
  checkoutSubtitle: { color: '#D7E7DD', fontSize: 13, marginTop: 5 },
  checkoutSteps: { flexDirection: 'row', gap: 6, marginTop: 16, marginBottom: 4 },
  checkoutStep: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 34 },
  checkoutStepNumber: { width: 22, height: 22, borderRadius: 11, backgroundColor: '#365E49', alignItems: 'center', justifyContent: 'center' },
  checkoutStepNumberText: { fontSize: 11, fontWeight: '700', color: colors.citrusLime },
  checkoutStepLabel: { flex: 1, fontSize: 11, lineHeight: 14, color: '#FFFFFF', fontWeight: '600' },
  checkoutFooter: { fontSize: 11, lineHeight: 17, color: '#D7E7DD', marginTop: 12 },
  paymentFeedback: { flexDirection: 'row', gap: 12, padding: 18, margin: 16, borderRadius: 20, backgroundColor: colors.surfaceGreen, borderWidth: 1, borderColor: colors.border },
  paymentFeedbackTitle: { fontSize: 16, fontWeight: '800', color: colors.textPrimary },
  paymentFeedbackText: { fontSize: 13, lineHeight: 20, color: colors.textSecondary },
  confirmLocationHint: {
    marginTop: 4,
    fontSize: 12,
    fontWeight: '700',
    color: '#8C3A1C',
  },
  pageHeader: { paddingHorizontal: 16, paddingTop: 12 },
  clearHeaderText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm + 4,
    backgroundColor: colors.background,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
    zIndex: 10,
  },
  navIconButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 2,
  },
  topTitle: {
    fontSize: 16.5,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  clearBtn: {
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  clearText: {
    fontSize: 13,
    color: colors.error,
    fontWeight: '700',
  },
  scrollContent: {
    padding: spacing.lg,
    paddingBottom: 120,
  },
  outletBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#FFFFFF',
    padding: 16,
    borderRadius: 20,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: colors.borderLight,
    shadowColor: colors.charcoal,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 2,
  },
  outletIconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.surfaceGreen,
    alignItems: 'center',
    justifyContent: 'center',
  },
  outletName: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.charcoal,
  },
  outletAddress: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  etaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.surfaceGreen,
    paddingHorizontal: 9,
    paddingVertical: 4.5,
    borderRadius: 12,
  },
  etaPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primary,
  },
  sectionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 18,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: colors.borderLight,
    shadowColor: colors.charcoal,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 2,
  },
  sectionHeader: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.textMuted,
    letterSpacing: 0.6,
  },
  addressHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.xs,
  },
  changeActionText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.primary,
  },
  selectedAddressPreview: {
    marginTop: spacing.xs,
    paddingTop: 4,
  },
  selectedAddressBadge: {
    alignSelf: 'flex-start',
    backgroundColor: colors.surfaceGreen,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: borderRadius.sm,
    marginBottom: 4,
  },
  selectedAddressBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.primaryDark,
  },
  selectedAddress1: {
    fontSize: 13.5,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  selectedAddress2: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  noAddressBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: spacing.sm,
    marginTop: 4,
  },
  noAddressText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.primary,
  },
  instructionsInput: {
    backgroundColor: '#FAF9F5',
    borderWidth: 1,
    borderColor: colors.borderLight,
    borderRadius: borderRadius.md,
    paddingHorizontal: spacing.sm + 4,
    paddingVertical: 9,
    fontSize: 13,
    color: colors.textPrimary,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.sm + 2,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
  },
  itemInfo: {
    flex: 1,
    paddingRight: spacing.sm,
  },
  itemName: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  itemPrice: {
    fontSize: 12.5,
    color: colors.textSecondary,
    marginTop: 2,
  },
  itemStrikePrice: {
    textDecorationLine: 'line-through',
    color: colors.textMuted,
  },
  itemDiscountLabel: {
    color: colors.success,
    fontWeight: '700',
  },
  billSaving: {
    color: colors.success,
    fontWeight: '700',
  },
  savingsNote: {
    marginTop: 10,
    textAlign: 'center',
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.success,
    backgroundColor: colors.surfaceGreen,
    borderRadius: 10,
    paddingVertical: 6,
  },
  itemActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  itemTotalText: {
    fontSize: 14.5,
    fontWeight: '800',
    color: colors.textPrimary,
    minWidth: 45,
    textAlign: 'right',
  },
  billRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 5,
  },
  billLabel: {
    fontSize: 13,
    color: colors.textSecondary,
  },
  billValue: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  totalRow: {
    borderTopWidth: 1,
    borderTopColor: colors.borderLight,
    paddingTop: spacing.sm + 2,
    marginTop: spacing.xs,
  },
  totalLabel: {
    fontSize: 15.5,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  totalValue: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.primary,
  },
  noticeBox: {
    flexDirection: 'row',
    gap: spacing.sm,
    backgroundColor: '#FAF3E8',
    padding: spacing.md,
    borderRadius: borderRadius.lg,
    borderWidth: 1,
    borderColor: '#EBD7BE',
    alignItems: 'center',
  },
  noticeText: {
    fontSize: 12,
    color: colors.textSecondary,
    flex: 1,
    lineHeight: 16.5,
  },
  bottomBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: colors.borderLight,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -3 },
    shadowOpacity: 0.06,
    shadowRadius: 6,
    elevation: 8,
  },
  bottomTotalCol: {
    flexDirection: 'column',
  },
  bottomLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.textMuted,
    letterSpacing: 0.6,
  },
  bottomTotal: {
    fontSize: 20,
    fontWeight: '800',
    color: colors.textPrimary,
    letterSpacing: -0.3,
  },
  checkoutBtn: {
    flexShrink: 1,
    marginLeft: 12,
    justifyContent: 'center',
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.primary,
    paddingVertical: 12,
    paddingHorizontal: 22,
    borderRadius: borderRadius.full,
    shadowColor: colors.primaryDark,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.2,
    shadowRadius: 5,
    elevation: 3,
  },
  checkoutBtnText: {
    textAlign: 'center',
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  emptyContainer: {
    flex: 1,
    backgroundColor: colors.background,
  },
  emptyContent: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
  },
  emptyIconCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: colors.surfaceGreen,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  emptyTitle: {
    fontSize: 19,
    fontWeight: '800',
    color: colors.textPrimary,
    marginTop: spacing.xs,
  },
  emptySubtitle: {
    fontSize: 13.5,
    color: colors.textSecondary,
    textAlign: 'center',
    marginTop: spacing.xs,
    lineHeight: 19,
    maxWidth: 280,
  },
  exploreBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.primary,
    paddingVertical: 12,
    paddingHorizontal: 22,
    borderRadius: borderRadius.full,
    marginTop: spacing.lg,
    shadowColor: colors.primaryDark,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.18,
    shadowRadius: 5,
    elevation: 3,
  },
  exploreBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  activeOrderBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: borderRadius.lg,
    padding: spacing.md,
    marginBottom: spacing.md,
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  activeOrderBannerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flex: 1,
  },
  activeOrderPulseDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#D97706',
  },
  activeOrderBannerTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#92400E',
  },
  activeOrderBannerSub: {
    fontSize: 11,
    color: '#78350F',
    marginTop: 1,
    lineHeight: 15,
  },
  activeOrderTrackBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primary,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: borderRadius.full,
  },
  activeOrderTrackText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
