import { appStyles } from '../theme/appStyles';
import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  AppState,
  AppStateStatus,
  Linking,
  useWindowDimensions,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useAndroidBack } from '../hooks/useAndroidBack';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, spacing, borderRadius } from '../theme/tokens';
import { success } from '../utils/haptics';
import { showToast } from '../components/ui/Toast';
import { ChangingText } from '../components/ui/ChangingText';
import { ScreenEmptyState } from '../components/ScreenEmptyState';
import { RateOrderModal } from '../components/RateOrderModal';
import { RiderCard, TrackingEnd, TrackingSkeleton, TrackingSteps, type OrderRefund } from '../components/tracking/TrackingParts';
import { apiRequest } from '../api/client';
import {
  getTrackingSocket,
  disconnectTrackingSocket,
  DELIVERY_WS_EVENTS,
  DeliveryLocationEvent,
  DeliveryRiderAssignedEvent,
  DeliveryStatusUpdatedEvent,
  DeliveryCompletedEvent,
  DeliveryCancelledEvent,
  DeliveryErrorEvent,
} from '../api/trackingSocket';
import { TrackingMap } from '../components/tracking/TrackingMap';
import { TrackingSubscriptionRecovery, TrackingSnapshotStatus } from '../api/trackingRecovery';
import { LOCATION_STALE_MS, toMapPoint, trackingStatusLabel } from '../utils/trackingMap';
import { etaMinutes } from '../utils/route';
import { useDeliveryRoute } from '../hooks/useDeliveryRoute';
import { orderWording, waitingForRider, type OrderVertical } from '../utils/orderWording';
import { ConfirmDeliveryCard } from '../components/ConfirmDeliveryCard';
import { confirmDeliveryReceived } from '../api/deliveryConfirmation';

export interface CustomerDeliveryResponse {
  orderId: string;
  orderNumber: string;
  orderStatus: string;
  vertical?: OrderVertical;
  paymentStatus?: string;
  /** Why it ended, and what happened to the money, when the server says so. */
  cancelReason?: string | null;
  refund?: OrderRefund | null;
  deliveryStatus: string;
  /** True once the rider has picked up the order; the customer can then confirm receipt. */
  canConfirmDelivery?: boolean;
  restaurant: {
    name: string;
    address: string;
    phone: string;
    latitude?: number | null;
    longitude?: number | null;
  };
  rider?: {
    fullName: string | null;
    vehicleType: string;
    vehicleNumber: string | null;
    location?: {
      latitude: number;
      longitude: number;
      accuracy?: number | null;
      heading?: number | null;
      speed?: number | null;
      capturedAt?: string | null;
      updatedAt: string;
      freshness: string;
      ageSeconds: number;
    } | null;
  } | null;
  timestamps: {
    placedAt: string | null;
    confirmedAt: string | null;
    assignedAt: string | null;
    pickedUpAt: string | null;
    arrivedCustomerAt: string | null;
    deliveredAt: string | null;
  };
  deliveryAddress: any;
}

interface DeliveryTrackingScreenProps {
  onViewOrders: () => void;
  orderId: string;
  onBack: () => void;
}

/** The map's share of the screen's height. */
const MAP_SHARE = 0.45;
/** Space under the last card. */
const SCROLL_END = 40;

export const DeliveryTrackingScreen: React.FC<DeliveryTrackingScreenProps> = ({
  orderId,
  onViewOrders,
  onBack,
}) => {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const [isMapExpanded, setIsMapExpanded] = useState(false);
  useAndroidBack(() => {
    if (!isMapExpanded) return false;
    setIsMapExpanded(false);
    return true;
  });
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [data, setData] = useState<CustomerDeliveryResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isWsConnected, setIsWsConnected] = useState(false);
  const [isReconnecting, setIsReconnecting] = useState(false);
  const [riderCoords, setRiderCoords] = useState<{ latitude: number; longitude: number } | null>(
    null,
  );
  const [isStaleLocation, setIsStaleLocation] = useState(false);
  /** When the rider's position was last known, on this phone's clock. */
  const locationAt = useRef<number | null>(null);
  const [locationMinutes, setLocationMinutes] = useState<number | null>(null);
  const [isRating, setIsRating] = useState(false);

  const socketRef = useRef<any>(null);
  const isSubscribedRef = useRef(false);

  // 1. Initial REST Snapshot fetch
  const fetchDeliverySnapshot = useCallback(async (options?: { silent?: boolean }): Promise<TrackingSnapshotStatus | null> => {
    try {
      const [res, order] = await Promise.all([
        apiRequest<CustomerDeliveryResponse>(`/orders/${orderId}/delivery`),
        apiRequest<{ status: string; vertical?: OrderVertical; cancellationReason?: string | null; payment?: { status: string; refunds?: OrderRefund[] } }>(`/orders/${orderId}`),
      ]);
      res.orderStatus = order.status;
      res.vertical = order.vertical;
      res.paymentStatus = order.payment?.status;
      res.cancelReason = order.cancellationReason;
      res.refund = order.payment?.refunds?.[0] ?? null;
      setData(res);

      if (res.rider?.location) {
        setRiderCoords({
          latitude: res.rider.location.latitude,
          longitude: res.rider.location.longitude,
        });
        locationAt.current = Date.now() - res.rider.location.ageSeconds * 1000;
        setIsStaleLocation(res.rider.location.ageSeconds * 1000 > LOCATION_STALE_MS);
        setLocationMinutes(Math.floor(res.rider.location.ageSeconds / 60));
      }
      return { deliveryStatus: res.deliveryStatus, orderStatus: res.orderStatus };
    } catch (err: any) {
      // Background recovery refreshes must not spam alerts; only the user-visible load does.
      if (!options?.silent) {
        showToast({ message: err.message || 'Could not load order tracking details.' });
      }
      return null;
    } finally {
      setIsLoading(false);
      setIsReconnecting(false);
    }
  }, [orderId]);

  const handleConfirmDelivery = useCallback(async () => {
    await confirmDeliveryReceived(orderId);
    success();
    setData((prev) =>
      prev
        ? {
            ...prev,
            deliveryStatus: 'completed',
            orderStatus: 'delivered',
            canConfirmDelivery: false,
          }
        : prev,
    );
  }, [orderId]);

  // Map pins: memoized so the map only re-frames when a point actually changes.
  const restaurantLat = data?.restaurant?.latitude;
  const restaurantLng = data?.restaurant?.longitude;
  const dropoffLat = data?.deliveryAddress?.latitude;
  const dropoffLng = data?.deliveryAddress?.longitude;
  const restaurantPoint = useMemo(() => toMapPoint(restaurantLat, restaurantLng), [restaurantLat, restaurantLng]);
  const dropoffPoint = useMemo(() => toMapPoint(dropoffLat, dropoffLng), [dropoffLat, dropoffLng]);

  const { route, refreshRoute } = useDeliveryRoute(orderId, data?.deliveryStatus, riderCoords);

  // Updates simply stop when the rider's phone goes quiet, so the age has to be checked here.
  useEffect(() => {
    const timer = setInterval(() => {
      if (locationAt.current === null) return;
      const age = Date.now() - locationAt.current;
      setIsStaleLocation(age > LOCATION_STALE_MS);
      setLocationMinutes(Math.floor(age / 60_000));
    }, 5000);
    return () => clearInterval(timer);
  }, []);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await Promise.all([fetchDeliverySnapshot(), refreshRoute()]);
    setIsRefreshing(false);
  };

  // 2. Setup WebSocket Connection & Event Subscriptions
  useEffect(() => {
    let isMounted = true;
    let recovery: TrackingSubscriptionRecovery | null = null;
    let detachSocketListeners: (() => void) | null = null;
    let hasConnectedBefore = false;

    async function initSocket() {
      // First fetch the REST snapshot
      await fetchDeliverySnapshot();

      if (!isMounted) return;

      const socket = await getTrackingSocket();
      if (!socket || !isMounted) return;

      socketRef.current = socket;

      recovery = new TrackingSubscriptionRecovery({
        subscribe: () => {
          if (isMounted && socket.connected) socket.emit(DELIVERY_WS_EVENTS.SUBSCRIBE, { orderId });
        },
        refreshSnapshot: () => fetchDeliverySnapshot({ silent: true }),
      });

      function onConnect() {
        if (!isMounted || !socket) return;
        setIsWsConnected(true);
        setIsReconnecting(false);

        // Subscribe to this order's delivery room
        socket.emit(DELIVERY_WS_EVENTS.SUBSCRIBE, { orderId });

        // Events sent while the socket was down are lost: refetch the REST snapshot.
        if (hasConnectedBefore) void recovery?.handleReconnect();
        hasConnectedBefore = true;
      }

      function onDisconnect() {
        if (!isMounted) return;
        setIsWsConnected(false);
        setIsReconnecting(true);
        isSubscribedRef.current = false;
      }

      function onSubscribed() {
        if (!isMounted) return;
        isSubscribedRef.current = true;
        recovery?.handleSubscribed();
      }

      function onLocationUpdated(evt: DeliveryLocationEvent) {
        if (!isMounted || evt.orderId !== orderId) return;

        setRiderCoords({
          latitude: evt.latitude,
          longitude: evt.longitude,
        });
        locationAt.current = Date.now();
        setIsStaleLocation(false);
        setLocationMinutes(0);
      }

      function onRiderAssigned(evt: DeliveryRiderAssignedEvent) {
        if (!isMounted || evt.orderId !== orderId) return;

        setData((prev) =>
          prev
            ? {
                ...prev,
                deliveryStatus: 'assigned',
                rider: {
                  fullName: evt.rider.fullName,
                  vehicleType: evt.rider.vehicleType,
                  vehicleNumber: evt.rider.vehicleNumber,
                  location: prev.rider?.location,
                },
              }
            : prev,
        );
        showToast({ message: `${evt.rider.fullName || 'Your rider'} is delivering your order` });
      }

      function onStatusUpdated(evt: DeliveryStatusUpdatedEvent) {
        if (!isMounted || evt.orderId !== orderId) return;

        setData((prev) =>
          prev
            ? {
                ...prev,
                deliveryStatus: evt.status,
                orderStatus: evt.orderStatus,
              }
            : prev,
        );
      }

      function onCompleted(evt: DeliveryCompletedEvent) {
        if (!isMounted || evt.orderId !== orderId) return;

        setData((prev) =>
          prev
            ? {
                ...prev,
                deliveryStatus: 'completed',
                orderStatus: 'delivered',
                canConfirmDelivery: false,
              }
            : prev,
        );
        success();
      }

      function onCancelled(evt: DeliveryCancelledEvent) {
        if (!isMounted || evt.orderId !== orderId) return;

        setData((prev) =>
          prev
            ? {
                ...prev,
                deliveryStatus: 'cancelled',
                orderStatus: 'cancelled',
                cancelReason: evt.reason || prev.cancelReason,
                canConfirmDelivery: false,
              }
            : prev,
        );
        // Asks once more for the reason and the refund, which the event does not carry.
        void fetchDeliverySnapshot({ silent: true });
      }

      function onError(evt: DeliveryErrorEvent) {
        if (!isMounted) return;
        if (evt.code === 'DELIVERY_NOT_TRACKABLE') {
          // Normal when order reaches terminal state
          setIsWsConnected(false);
        }
        // No rider yet (DELIVERY_UNASSIGNED) or a delivery waiting for a new rider
        // (DELIVERY_NOT_TRACKABLE): keep retrying the subscription until it is accepted,
        // the order ends, or the screen closes.
        recovery?.handleSubscribeError(evt.code);
      }

      socket.on('connect', onConnect);
      socket.on('disconnect', onDisconnect);
      socket.on(DELIVERY_WS_EVENTS.SUBSCRIBED, onSubscribed);
      socket.on(DELIVERY_WS_EVENTS.LOCATION_UPDATED, onLocationUpdated);
      socket.on(DELIVERY_WS_EVENTS.RIDER_ASSIGNED, onRiderAssigned);
      socket.on(DELIVERY_WS_EVENTS.STATUS_UPDATED, onStatusUpdated);
      socket.on(DELIVERY_WS_EVENTS.COMPLETED, onCompleted);
      socket.on(DELIVERY_WS_EVENTS.CANCELLED, onCancelled);
      socket.on(DELIVERY_WS_EVENTS.ERROR, onError);

      // Remove only THIS screen's listeners. The socket is a shared singleton whose own
      // 'connect'/'disconnect' handlers (token-refresh recovery) must survive leaving the screen.
      detachSocketListeners = () => {
        socket.off('connect', onConnect);
        socket.off('disconnect', onDisconnect);
        socket.off(DELIVERY_WS_EVENTS.SUBSCRIBED, onSubscribed);
        socket.off(DELIVERY_WS_EVENTS.LOCATION_UPDATED, onLocationUpdated);
        socket.off(DELIVERY_WS_EVENTS.RIDER_ASSIGNED, onRiderAssigned);
        socket.off(DELIVERY_WS_EVENTS.STATUS_UPDATED, onStatusUpdated);
        socket.off(DELIVERY_WS_EVENTS.COMPLETED, onCompleted);
        socket.off(DELIVERY_WS_EVENTS.CANCELLED, onCancelled);
        socket.off(DELIVERY_WS_EVENTS.ERROR, onError);
      };

      if (socket.connected) {
        onConnect();
      }
    }

    initSocket();

    // App state listener for foreground resume recovery
    const appStateSub = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState === 'active') {
        fetchDeliverySnapshot();
        if (socketRef.current && socketRef.current.connected) {
          socketRef.current.emit(DELIVERY_WS_EVENTS.SUBSCRIBE, { orderId });
        }
      }
    });

    return () => {
      isMounted = false;
      appStateSub.remove();
      recovery?.dispose();
      detachSocketListeners?.();
      if (socketRef.current) {
        socketRef.current.emit(DELIVERY_WS_EVENTS.UNSUBSCRIBE, { orderId });
      }
      isSubscribedRef.current = false;
    };
  }, [orderId, fetchDeliverySnapshot]);

  const plainHeader = (
    <View style={[styles.plainHeader, { paddingTop: insets.top }]}>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel="Go back" onPress={onBack} style={styles.heroIcon}>
        <Ionicons name="arrow-back" size={24} color={colors.textPrimary} />
      </TouchableOpacity>
    </View>
  );

  if (isLoading) return <TrackingSkeleton top={insets.top} mapHeight={Math.round(windowHeight * MAP_SHARE)} onBack={onBack} />;

  if (!data) {
    return (
      <View style={styles.container}>
        {plainHeader}
        <ScreenEmptyState
          tone="error"
          icon="cloud-offline-outline"
          title="Couldn’t load this delivery"
          subtitle="Check your connection and try again."
          action="Try again"
          onPress={() => {
            setIsLoading(true);
            void fetchDeliverySnapshot();
          }}
        />
      </View>
    );
  }

  if (data.orderStatus === 'pending_payment' || data.paymentStatus !== 'captured') {
    const ended = ['cancelled', 'rejected'].includes(data.orderStatus);
    const failed = data.paymentStatus === 'failed';
    return (
      <View style={styles.container}>
        {plainHeader}
        <ScreenEmptyState
          tone={ended || failed ? 'error' : 'warning'}
          icon={ended ? 'close-circle-outline' : failed ? 'card-outline' : 'time-outline'}
          title={ended ? 'Order cancelled' : failed ? 'Payment failed' : 'Awaiting payment confirmation'}
          subtitle={`Order #${data.orderNumber} from ${data.restaurant.name}. See Orders for its payment status.`}
          action="View orders"
          onPress={onViewOrders}
        />
      </View>
    );
  }

  const { deliveryStatus, orderNumber, restaurant, rider } = data;
  const words = orderWording(data.vertical);
  const waiting = waitingForRider(data.vertical, data.orderStatus);

  // Determine active step index
  const getStepIndex = () => {
    switch (deliveryStatus) {
      case 'unassigned':
        return -1;
      case 'assigned':
        return 0;
      case 'accepted':
        return 1;
      case 'at_restaurant':
        return 2;
      case 'picked_up':
        return 3;
      case 'arrived_customer':
        return 4;
      case 'completed':
        return 5;
      default:
        return -1;
    }
  };

  const currentStep = getStepIndex();
  const isFinished = deliveryStatus === 'completed';
  const isCancelled = deliveryStatus === 'cancelled' || ['cancelled', 'rejected'].includes(data.orderStatus);
  const canConfirm =
    data.canConfirmDelivery ?? (deliveryStatus === 'picked_up' || deliveryStatus === 'arrived_customer');
  const deliveryHeadline = isCancelled ? 'This order was cancelled' : isFinished ? words.finished :
    deliveryStatus === 'arrived_customer' ? 'Your rider is at the doorstep' : deliveryStatus === 'picked_up' ? words.onTheWay :
    deliveryStatus === 'at_restaurant' ? words.atPickup : rider ? 'Your rider is heading to pickup' : waiting.headline;

  const isLive = !isFinished && !isCancelled;
  const isMapBig = isMapExpanded && isLive;
  const eta = deliveryStatus === 'picked_up' && !isStaleLocation ? etaMinutes(route, riderCoords) : null;
  const liveLabel = !isWsConnected
    ? isReconnecting ? 'Reconnecting…' : 'Checking for updates'
    : rider ? trackingStatusLabel(!!riderCoords, isStaleLocation) : 'Live updates on';

  return (
    <View style={styles.container}>
      <StatusBar style="light" />
      {/* 1. Header */}
      <View style={[styles.hero, { paddingTop: insets.top + 8 }]}>
        <View style={styles.heroRow}>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Go back" onPress={onBack} style={styles.heroIcon}>
            <Ionicons name="arrow-back" size={22} color={colors.surface} />
          </TouchableOpacity>
          <ChangingText accessibilityRole="header" accessibilityLiveRegion="polite" style={styles.heroTitle} value={deliveryHeadline} />
          <View style={styles.heroSpacer} />
        </View>
        {isLive && (
          <View style={styles.heroChips}>
            <View style={styles.heroChip} accessibilityLiveRegion="polite">
              {eta !== null && <ChangingText style={styles.heroEta} value={`${eta} ${eta === 1 ? 'min' : 'mins'}  •  `} />}
              <ChangingText style={styles.heroChipText} value={eta !== null && isWsConnected ? 'Live' : liveLabel} />
            </View>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Refresh tracking"
              accessibilityState={{ busy: isRefreshing, disabled: isRefreshing }}
              disabled={isRefreshing}
              onPress={() => { void handleRefresh(); }}
              style={styles.heroRefresh}
            >
              {isRefreshing ? <ActivityIndicator size="small" color={colors.surface} /> : <Ionicons name="refresh" size={20} color={colors.surface} />}
            </TouchableOpacity>
          </View>
        )}
      </View>

      {/* 2. Map, while there is something to follow */}
      {isLive && (
        <TrackingMap
          restaurant={restaurantPoint}
          dropoff={dropoffPoint}
          rider={riderCoords}
          route={route}
          restaurantName={restaurant.name}
          pickupKind={data.vertical === 'grocery' ? 'shop' : 'restaurant'}
          deliveryStatus={deliveryStatus}
          isStaleLocation={isStaleLocation}
          expanded={isMapBig}
          onToggleExpanded={() => setIsMapExpanded((value) => !value)}
          style={isMapBig ? styles.mapExpanded : { height: Math.round(windowHeight * MAP_SHARE) }}
        />
      )}

      <ScrollView
        style={isMapBig ? styles.hidden : styles.details}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: SCROLL_END + insets.bottom }]}
        showsVerticalScrollIndicator={false}
      >
        {!isLive && (
          <TrackingEnd
            delivered={isFinished}
            reason={data.cancelReason}
            refund={data.refund}
            onRate={() => setIsRating(true)}
          />
        )}

        {/* 3. "I got my order": completes the delivery once the rider has picked it up */}
        {canConfirm && !isFinished && !isCancelled && (
          <ConfirmDeliveryCard onConfirm={handleConfirmDelivery} />
        )}

        {/* 4. Rider Information Card */}
        {isLive && <RiderCard rider={rider ?? null} waiting={waiting.note} locationMinutes={riderCoords ? locationMinutes : null} />}

        {/* Order and pickup contact */}
        <View style={styles.orderCard}>
          <Text style={styles.orderPlace}>{restaurant.name}</Text>
          <Text style={styles.orderNumber}>{`Order #${orderNumber}`}</Text>
          <View style={styles.trackingActions}>
            {restaurant.phone ? <TouchableOpacity accessibilityRole="button" accessibilityLabel={words.call} style={styles.trackingAction}
              onPress={() => { void Linking.openURL(`tel:${restaurant.phone}`).catch(() => Alert.alert('Unable to call', data.vertical === 'grocery' ? 'Please try calling from your phone.' : 'Please try calling the restaurant from your phone.')); }}>
              <Ionicons name="call-outline" size={17} color={colors.primary} /><Text style={styles.trackingActionText}>{words.call}</Text>
            </TouchableOpacity> : null}
            <TouchableOpacity accessibilityRole="button" onPress={onViewOrders} style={styles.trackingAction}>
              <Ionicons name="receipt-outline" size={17} color={colors.primary} /><Text style={styles.trackingActionText}>Order details</Text>
            </TouchableOpacity>
          </View>
        </View>

        {!isCancelled && (
          <TrackingSteps
            current={currentStep}
            steps={[
              { label: 'Rider Assigned', desc: 'A delivery partner has been assigned' },
              ...words.pickupSteps,
              { label: 'Arrived at Doorstep', desc: 'Rider is at your delivery address' },
              { label: 'Delivered', desc: 'Order handoff successfully completed' },
            ]}
          />
        )}
      </ScrollView>
      <RateOrderModal visible={isRating} orderId={orderId} orderNumber={orderNumber} restaurantName={restaurant.name} vertical={data.vertical} onClose={() => setIsRating(false)} />
    </View>
  );
};

const styles = appStyles({
  container: { flex: 1, backgroundColor: colors.background },
  plainHeader: { paddingHorizontal: spacing.md },
  hero: { backgroundColor: colors.primary, paddingHorizontal: spacing.md, paddingBottom: spacing.lg },
  heroRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  heroIcon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  heroSpacer: { width: 44 },
  heroTitle: { flex: 1, color: colors.surface, fontSize: 20, lineHeight: 26, fontWeight: '800', letterSpacing: -0.4, textAlign: 'center' },
  heroChips: { flexDirection: 'row', justifyContent: 'center', gap: spacing.sm, marginTop: spacing.sm },
  heroChip: { flexDirection: 'row', alignItems: 'center', minHeight: 44, paddingHorizontal: spacing.lg, borderRadius: borderRadius.md, backgroundColor: 'rgba(255,255,255,0.14)' },
  heroEta: { color: colors.surface, fontSize: 16, lineHeight: 21, fontWeight: '800' },
  heroChipText: { color: colors.surface, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  heroRefresh: { width: 44, height: 44, borderRadius: borderRadius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.14)' },
  mapExpanded: { flex: 1 },
  details: { flex: 1 },
  hidden: { display: 'none' },
  scrollContent: { paddingTop: spacing.lg, paddingHorizontal: spacing.lg, gap: spacing.md },
  orderCard: { padding: spacing.lg, backgroundColor: colors.surface, borderRadius: borderRadius.lg, borderWidth: 1, borderColor: colors.border },
  orderPlace: { fontSize: 16, lineHeight: 21, fontWeight: '700', color: colors.textPrimary },
  orderNumber: { fontSize: 12, lineHeight: 17, color: colors.textSecondary },
  trackingActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.md },
  trackingAction: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44, backgroundColor: colors.surfaceGreen, paddingHorizontal: spacing.md, borderRadius: borderRadius.md },
  trackingActionText: { color: colors.primary, fontSize: 14, lineHeight: 20, fontWeight: '600' },
});
