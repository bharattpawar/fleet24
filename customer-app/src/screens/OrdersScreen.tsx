import { appStyles } from '../theme/appStyles';
import { ScreenHeader } from '../components/ScreenHeader';
import { ScreenEmptyState } from '../components/ScreenEmptyState';
import { useIsActive } from '../navigation/LayerStack';
import { RateOrderModal } from '../components/RateOrderModal';
import { useServiceAreas } from '../context/DeliveryLocationContext';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  FlatList,
  RefreshControl,
  Alert,
  AppState,
} from 'react-native';
import { colors, spacing, borderRadius } from '../theme/tokens';
import { Button } from '../components/Button';
import { confirm } from '../components/ui/ConfirmSheet';
import { showToast } from '../components/ui/Toast';
import { Skeleton, SkeletonGroup } from '../components/ui/Skeleton';
import { OrderCard } from '../components/orders/OrderCard';
import { OrderDetailsSheet } from '../components/orders/OrderDetailsSheet';
import { orderRows } from '../utils/orderList';
import { cardPrice } from '../utils/money';
import * as WebBrowser from 'expo-web-browser';
import * as Linking from 'expo-linking';
import { apiRequest, API_BASE_URL } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { mergeSections, onlySection, withSection } from '../api/section';
import { type OrderVertical } from '../utils/orderWording';
import { USE_MOCK_DATA, MOCK_ORDERS } from '../api/mockData';
import { PAYMENTS_UNAVAILABLE_LABEL, usePaymentsAvailable } from '../api/usePaymentsAvailable';

WebBrowser.maybeCompleteAuthSession();

export interface OrderRefundSummary {
  amount: string | number;
  status: 'pending' | 'processed' | 'failed' | string;
  reason?: string;
  refundId?: string | null;
  createdAt?: string;
}

export interface OrderItemSummary {
  id: string;
  /** Missing on older servers, which only have restaurant orders. */
  vertical?: OrderVertical;
  orderNumber: string;
  restaurantName: string;
  outletName: string;
  status: string;
  paymentStatus?: string;
  totalPayable: string;
  itemCount: number;
  createdAt: string;
  refund?: OrderRefundSummary | null;
}

interface OrdersScreenProps {
  onRequireAuth: () => void;
  onExploreFood?: () => void;
  onTrackOrder?: (orderId: string) => void;
}

export const OrdersScreen: React.FC<OrdersScreenProps> = ({
  onRequireAuth,
  onExploreFood,
  onTrackOrder,
}) => {
  const serviceAreas = useServiceAreas();
  const { isAuthenticated } = useAuth();
  const [orders, setOrders] = useState<OrderItemSummary[]>(USE_MOCK_DATA ? MOCK_ORDERS : []);
  const [isLoading, setIsLoading] = useState(!USE_MOCK_DATA);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [payingOrderId, setPayingOrderId] = useState<string | null>(null);
  const paymentsAvailable = usePaymentsAvailable();
  const [ratingOrder, setRatingOrder] = useState<{ id: string; orderNumber: string; restaurantName: string; vertical?: OrderVertical } | null>(null);

  const [details, setDetails] = useState<{ order: OrderItemSummary; open: boolean } | null>(null);
  /** The last request failed, so an empty list does not mean there are no orders. */
  const [loadFailed, setLoadFailed] = useState(false);

  const requestVersion = useRef(0);
  const retryLock = useRef(false);
  const [paymentNotice, setPaymentNotice] = useState<string>();
  const [verifyingOrderId, setVerifyingOrderId] = useState<string>();
  const fetchOrders = useCallback(async () => {
    const version = ++requestVersion.current;
    if (USE_MOCK_DATA) {
      setOrders(MOCK_ORDERS);
      setIsLoading(false);
      setIsRefreshing(false);
      return;
    }

    if (!isAuthenticated) {
      setIsLoading(false);
      return;
    }
    try {
      // The server lists one section per call. A grocery failure must not hide food orders.
      const [food, grocery] = await Promise.all([
        apiRequest<{ orders: OrderItemSummary[] }>('/orders'),
        apiRequest<{ orders: OrderItemSummary[] }>(withSection('/orders', 'grocery')).catch(() => null),
      ]);
      if (version === requestVersion.current) {
        setLoadFailed(false);
        setOrders(previous => mergeSections(food.orders || [], onlySection(grocery ? grocery.orders || [] : previous, 'grocery')));
      }
    } catch {
      // Keep the last snapshot if a background refresh fails.
      if (version === requestVersion.current) setLoadFailed(true);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [isAuthenticated]);

  const isActive = useIsActive();
  useEffect(() => {
    // Tracking and the cart open over this list: refresh it when the customer comes back.
    if (!isActive) return;
    void Promise.resolve().then(() => fetchOrders());
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') fetchOrders();
    });
    return () => {
      requestVersion.current++;
      subscription.remove();
    };
  }, [fetchOrders, isActive]);

  const hasPending = orders.some(
    (order) =>
      (order.status === 'pending_payment' &&
        (order.paymentStatus !== 'failed' || order.id === verifyingOrderId)) ||
      order.status === 'payment_conflict' ||
      (order.refund && order.refund.status === 'pending'),
  );
  useEffect(() => {
    if (!isAuthenticated || USE_MOCK_DATA || !hasPending || payingOrderId) return;
    let attempts = 0;
    const timer = setInterval(() => {
      if (++attempts >= 12) {
        clearInterval(timer);
        setVerifyingOrderId(undefined);
      }
      fetchOrders();
    }, 5000);
    return () => clearInterval(timer);
  }, [fetchOrders, hasPending, isAuthenticated, payingOrderId]);

  const onRefresh = () => {
    setIsRefreshing(true);
    fetchOrders();
  };

  const handlePayNow = async (order: OrderItemSummary) => {
    if (retryLock.current || (verifyingOrderId === order.id && order.paymentStatus !== 'failed')) return;
    if (USE_MOCK_DATA) {
      Alert.alert('Payment (Mock Mode)', 'Mock payment successful! Order marked as placed.');
      setOrders((prev) =>
        prev.map((o) => (o.id === order.id ? { ...o, status: 'placed' } : o)),
      );
      return;
    }

    retryLock.current = true;
    try {
      setPayingOrderId(order.id);
      setPaymentNotice(undefined);
      setVerifyingOrderId(undefined);
      const latest = await apiRequest<{ status: string; payment?: { status: string } }>(`/orders/${order.id}`);
      if (latest.status !== 'pending_payment' || latest.payment?.status === 'captured') {
        return;
      }

      // 1. Request Payment Session
      const session = await apiRequest<{
        orderId: string;
        orderNumber: string;
        razorpayOrderId: string;
        keyId: string;
        amount: number;
        currency: string;
        status: string;
        checkoutUrl?: string;
      }>(`/orders/${order.id}/payment-session`, {
        method: 'POST',
      });

      // 2. Open Hosted Razorpay Checkout
      const returnUrl = Linking.createURL('payment-callback');
      const checkoutEndpoint = `${API_BASE_URL}/payments/checkout/${order.id}?returnUrl=${encodeURIComponent(returnUrl)}`;

      const browserResult = await WebBrowser.openAuthSessionAsync(checkoutEndpoint, returnUrl);

      // 3. Process Result
      if (browserResult.type === 'success' && browserResult.url) {
        const parsed = Linking.parse(browserResult.url);
        const params = parsed.queryParams || {};

        if (params.status === 'failed') {
          const reason = typeof params.reason === 'string' && params.reason.trim() ? params.reason.trim() : 'Payment failed.';
          setPaymentNotice(`${reason} Tap Complete Payment to try again.`);
          return;
        }

        if (params.status === 'cancelled') {
          setPaymentNotice('Checkout cancelled. Check the order below for the latest payment status.');
          return;
        }

        setVerifyingOrderId(order.id);
        const rzpPaymentId = params.razorpay_payment_id as string;
        const rzpOrderId = (params.razorpay_order_id as string) || session.razorpayOrderId;
        const rzpSignature = params.razorpay_signature as string;

        if (rzpPaymentId && rzpSignature) {
          const verifyResult = await apiRequest<{
            verified: boolean;
            orderId: string;
            orderStatus: string;
            paymentStatus: string;
            isConflict?: boolean;
          }>('/payments/verify', {
            method: 'POST',
            body: JSON.stringify({
              razorpayOrderId: rzpOrderId,
              razorpayPaymentId: rzpPaymentId,
              razorpaySignature: rzpSignature,
            }),
          });

          if (verifyResult.verified && verifyResult.orderId === order.id && verifyResult.paymentStatus === 'captured' && verifyResult.orderStatus === 'placed') {
            Alert.alert('Payment Successful!', `Order #${order.orderNumber} is confirmed.`);
            return;
          }

          if (
            verifyResult.verified &&
            verifyResult.orderId === order.id &&
            verifyResult.paymentStatus === 'captured' &&
            (verifyResult.orderStatus === 'payment_conflict' || verifyResult.isConflict)
          ) {
            setPaymentNotice(
              `Payment for order #${order.orderNumber} was captured while another order was already active. It is under review for a refund.`,
            );
            return;
          }
        }
        setPaymentNotice('Verifying payment. This order will update once capture is confirmed.');
      } else {
        setPaymentNotice('Checkout closed. Check the order below for the latest payment status.');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Payment attempt failed';
      setPaymentNotice(msg + ' Check the order below for the latest payment status.');
    } finally {
      await fetchOrders();
      retryLock.current = false;
      setPayingOrderId(null);
    }
  };

  const handleCancelOrder = (orderId: string) => {
    confirm({
      title: 'Cancel order?',
      message: 'Are you sure you want to cancel this order?',
      confirmLabel: 'Yes, cancel',
      cancelLabel: 'Keep order',
      destructive: true,
      onConfirm: async () => {
        if (USE_MOCK_DATA) {
          setOrders((prev) =>
            prev.map((o) => (o.id === orderId ? { ...o, status: 'cancelled' } : o)),
          );
          showToast({ message: 'Your order was cancelled.' });
          return;
        }

        try {
          await apiRequest(`/orders/${orderId}/cancel`, {
            method: 'POST',
            body: JSON.stringify({ reason: 'Customer requested cancellation from app' }),
          });
          showToast({ message: 'Your order was cancelled.' });
          fetchOrders();
        } catch (err: unknown) {
          showToast({ message: err instanceof Error ? err.message : 'Cannot cancel order' });
        }
      },
    });
  };

  if (!isAuthenticated && !USE_MOCK_DATA) {
    return (
      <ScreenEmptyState icon="receipt-outline" title="Sign in to view your orders" subtitle="Follow your food from the kitchen to your door, and see what you ordered before." action="Sign in" onPress={onRequireAuth} />
    );
  }

  const renderActions = (item: OrderItemSummary) => {
    // Strictly NO Pay Now, NO Retry, NO Live Tracking for conflict orders
    if (item.status === 'payment_conflict') return null;
    const cancel = (
      <Button key="cancel" title="Cancel" variant="quiet" size="sm" onPress={() => handleCancelOrder(item.id)} />
    );
    if (item.status === 'pending_payment') {
      const verifying = verifyingOrderId === item.id && item.paymentStatus !== 'failed';
      return (
        <View style={styles.actions}>
          <Button
            title={paymentsAvailable ? `Pay ${cardPrice(parseFloat(item.totalPayable))} now` : PAYMENTS_UNAVAILABLE_LABEL}
            size="sm"
            style={styles.wide}
            loading={payingOrderId === item.id || verifying}
            disabled={!paymentsAvailable || Boolean(payingOrderId) || verifying}
            onPress={() => handlePayNow(item)}
          />
          {cancel}
        </View>
      );
    }
    const trackable =
      ['placed', 'confirmed', 'preparing', 'ready_for_pickup', 'out_for_delivery'].includes(item.status) &&
      (USE_MOCK_DATA || item.paymentStatus === 'captured');
    if (item.status === 'delivered') {
      return (
        <View style={styles.actions}>
          <Button
            title="Rate order or report a problem"
            variant="secondary"
            size="sm"
            style={styles.wide}
            onPress={() => setRatingOrder({ id: item.id, orderNumber: item.orderNumber, restaurantName: item.restaurantName, vertical: item.vertical })}
          />
        </View>
      );
    }
    if (!trackable && item.status !== 'placed') return null;
    return (
      <View style={styles.actions}>
        {trackable && <Button title="Track" size="sm" style={styles.wide} onPress={() => onTrackOrder?.(item.id)} />}
        {item.status === 'placed' && cancel}
      </View>
    );
  };

  const header = (
    <ScreenHeader title="Your orders">
      {paymentNotice && <Text accessibilityRole="alert" style={styles.paymentNotice}>{paymentNotice}</Text>}
    </ScreenHeader>
  );

  return (
    <View style={styles.container}>
      {isLoading ? (
        <View style={styles.list}>
          {header}
          <SkeletonGroup style={styles.skeleton}>
            {[0, 1, 2, 3].map((row) => <Skeleton key={row} height={124} radius={borderRadius.lg} />)}
          </SkeletonGroup>
        </View>
      ) : (
        <FlatList
          data={orderRows(orders)}
          keyExtractor={(row) => row.id}
          ListHeaderComponent={header}
          contentContainerStyle={styles.list}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={onRefresh}
              tintColor={colors.primary}
              colors={[colors.primary]}
            />
          }
          renderItem={({ item: row }) =>
            row.kind === 'heading' ? (
              <Text accessibilityRole="header" style={styles.heading}>{row.title}</Text>
            ) : (
              <View style={styles.row}>
                <OrderCard order={row.order} verifying={verifyingOrderId === row.order.id} onPress={() => setDetails({ order: row.order, open: true })}>
                  {renderActions(row.order)}
                </OrderCard>
              </View>
            )
          }
          ListEmptyComponent={
            loadFailed ? (
              <ScreenEmptyState
                compact
                tone="error"
                icon="cloud-offline-outline"
                title="Couldn’t load your orders"
                subtitle="Check your connection and try again."
                action="Try again"
                onPress={() => {
                  setIsLoading(true);
                  void fetchOrders();
                }}
              />
            ) : (
              <ScreenEmptyState
                compact
                icon="receipt-outline"
                title="No orders yet"
                subtitle={`Your orders from restaurants and shops in ${serviceAreas} will be listed here.`}
                action={onExploreFood ? 'Browse restaurants' : undefined}
                onPress={onExploreFood}
              />
            )
          }
        />
      )}
      {details && (
        <OrderDetailsSheet key={details.order.id} order={details.order} visible={details.open} onClose={() => setDetails({ ...details, open: false })} />
      )}
      <RateOrderModal
        visible={!!ratingOrder}
        orderId={ratingOrder?.id ?? null}
        orderNumber={ratingOrder?.orderNumber}
        restaurantName={ratingOrder?.restaurantName}
        vertical={ratingOrder?.vertical}
        onClose={() => setRatingOrder(null)}
      />
    </View>
  );
};

const styles = appStyles({
  container: { flex: 1, backgroundColor: colors.background },
  list: { flexGrow: 1, paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl },
  skeleton: { gap: spacing.md, paddingTop: spacing.md },
  heading: { fontSize: 16, lineHeight: 21, fontWeight: '700', color: colors.textPrimary, paddingTop: spacing.md, paddingBottom: spacing.sm },
  row: { paddingBottom: spacing.md },
  actions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  wide: { flex: 1 },
  paymentNotice: { padding: spacing.md, borderRadius: borderRadius.md, backgroundColor: colors.warningSurface, fontSize: 14, lineHeight: 20, color: colors.warningText },
});
