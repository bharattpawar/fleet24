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
import { colors, spacing, typography, borderRadius } from '../theme/tokens';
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
  const [lastLocationTime, setLastLocationTime] = useState<string | null>(null);

  const socketRef = useRef<any>(null);
  const isSubscribedRef = useRef(false);
  const verticalRef = useRef<OrderVertical | undefined>(undefined);

  // 1. Initial REST Snapshot fetch
  const fetchDeliverySnapshot = useCallback(async (options?: { silent?: boolean }): Promise<TrackingSnapshotStatus | null> => {
    try {
      const [res, order] = await Promise.all([
        apiRequest<CustomerDeliveryResponse>(`/orders/${orderId}/delivery`),
        apiRequest<{ status: string; vertical?: OrderVertical; payment?: { status: string } }>(`/orders/${orderId}`),
      ]);
      res.orderStatus = order.status;
      res.vertical = order.vertical;
      verticalRef.current = order.vertical;
      res.paymentStatus = order.payment?.status;
      setData(res);

      if (res.rider?.location) {
        setRiderCoords({
          latitude: res.rider.location.latitude,
          longitude: res.rider.location.longitude,
        });
        locationAt.current = Date.now() - res.rider.location.ageSeconds * 1000;
        setIsStaleLocation(res.rider.location.ageSeconds * 1000 > LOCATION_STALE_MS);
        setLastLocationTime(res.rider.location.updatedAt);
      }
      return { deliveryStatus: res.deliveryStatus, orderStatus: res.orderStatus };
    } catch (err: any) {
      // Background recovery refreshes must not spam alerts; only the user-visible load does.
      if (!options?.silent) {
        Alert.alert('Tracking Unavailable', err.message || 'Could not load order tracking details.');
      }
      return null;
    } finally {
      setIsLoading(false);
      setIsReconnecting(false);
    }
  }, [orderId]);

  const handleConfirmDelivery = useCallback(async () => {
    await confirmDeliveryReceived(orderId);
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
      if (locationAt.current !== null) setIsStaleLocation(Date.now() - locationAt.current > LOCATION_STALE_MS);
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
        setLastLocationTime(evt.updatedAt);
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
        Alert.alert('Delivered!', verticalRef.current === 'grocery' ? 'Your groceries have been delivered.' : evt.message || 'Your order has been delivered. Enjoy your meal!');
      }

      function onCancelled(evt: DeliveryCancelledEvent) {
        if (!isMounted || evt.orderId !== orderId) return;

        setData((prev) =>
          prev
            ? {
                ...prev,
                deliveryStatus: 'cancelled',
                orderStatus: 'cancelled',
                canConfirmDelivery: false,
              }
            : prev,
        );
        Alert.alert('Order Cancelled', evt.reason || 'This delivery has been cancelled.');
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

  if (isLoading) {
    return (
      <View style={[styles.centerContainer, { paddingTop: insets.top }]}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={styles.loadingText}>Connecting to live delivery...</Text>
      </View>
    );
  }

  if (!data) {
    return (
      <View style={[styles.centerContainer, { paddingTop: insets.top }]}>
        <Ionicons name="alert-circle-outline" size={48} color={colors.error} />
        <Text style={styles.errorText}>Order delivery details not found.</Text>
        <TouchableOpacity style={styles.backButton} onPress={onBack}>
          <Text style={styles.backButtonText}>Go Back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (data.orderStatus === 'pending_payment' || data.paymentStatus !== 'captured') {
    return (
      <View style={[styles.centerContainer, { paddingTop: insets.top }]}>
        <Text style={styles.errorText}>
          {['cancelled', 'rejected'].includes(data.orderStatus) ? 'Order cancelled' :
            data.paymentStatus === 'failed' ? 'Payment failed' : 'Awaiting payment confirmation'}
        </Text>
        <TouchableOpacity style={styles.backButton} onPress={onViewOrders}>
          <Text style={styles.backButtonText}>View Orders</Text>
        </TouchableOpacity>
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
            <Ionicons name="arrow-back" size={22} color="#FFFFFF" />
          </TouchableOpacity>
          <Text accessibilityRole="header" style={styles.heroTitle}>{deliveryHeadline}</Text>
          <View style={styles.heroSpacer} />
        </View>
        {isLive && (
          <View style={styles.heroChips}>
            <View style={styles.heroChip} accessibilityLiveRegion="polite">
              {eta !== null && <Text style={styles.heroEta}>{`${eta} ${eta === 1 ? 'min' : 'mins'}  •  `}</Text>}
              <Text style={styles.heroChipText}>{eta !== null && isWsConnected ? 'Live' : liveLabel}</Text>
            </View>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Refresh tracking"
              accessibilityState={{ busy: isRefreshing, disabled: isRefreshing }}
              disabled={isRefreshing}
              onPress={() => { void handleRefresh(); }}
              style={styles.heroRefresh}
            >
              {isRefreshing ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Ionicons name="refresh" size={20} color="#FFFFFF" />}
            </TouchableOpacity>
          </View>
        )}
      </View>

      {/* 2. Map */}
      <TrackingMap
        restaurant={restaurantPoint}
        dropoff={dropoffPoint}
        rider={isLive ? riderCoords : null}
        route={isLive ? route : null}
        restaurantName={restaurant.name}
        pickupKind={data.vertical === 'grocery' ? 'shop' : 'restaurant'}
        deliveryStatus={deliveryStatus}
        isStaleLocation={isStaleLocation}
        expanded={isMapExpanded}
        onToggleExpanded={() => setIsMapExpanded((value) => !value)}
        style={isMapExpanded ? styles.mapExpanded : { height: Math.round(windowHeight * 0.45) }}
      />

      <ScrollView
        style={isMapExpanded ? styles.hidden : styles.details}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: SCROLL_END + insets.bottom }]}
        showsVerticalScrollIndicator={false}
      >
        {/* 3. "I got my order": completes the delivery once the rider has picked it up */}
        {canConfirm && !isFinished && !isCancelled && (
          <ConfirmDeliveryCard onConfirm={handleConfirmDelivery} />
        )}

        {/* 4. Rider Information Card */}
        {rider ? (
          <View style={styles.riderCard}>
            <View style={styles.riderAvatar}>
              <Ionicons name="person" size={24} color="#FFFFFF" />
            </View>
            <View style={styles.riderDetails}>
              <Text style={styles.riderName}>{rider.fullName || 'Fleet24 Rider'}</Text>
              <Text style={styles.riderVehicle}>
                {rider.vehicleType.toUpperCase()} {rider.vehicleNumber ? `• ${rider.vehicleNumber}` : ''}
              </Text>
              {lastLocationTime && isLive && (
                <Text style={styles.locationFreshnessText}>
                  {`${isStaleLocation ? 'Last known location' : 'GPS updated'} · ${new Date(lastLocationTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`}
                </Text>
              )}
            </View>
            <View style={styles.verifiedBadge}>
              <Ionicons name="shield-checkmark" size={16} color={colors.primary} />
              <Text style={styles.verifiedBadgeText}>Verified</Text>
            </View>
          </View>
        ) : !isCancelled && (
          <View style={styles.riderWaitingCard}>
            <ActivityIndicator size="small" color={colors.primary} />
            <Text style={styles.riderWaitingText}>{waiting.note}</Text>
          </View>
        )}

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

        {/* 5. Delivery Progress Timeline */}
        <View style={styles.timelineCard}>
          <Text style={styles.timelineHeading}>Delivery Progress</Text>

          {[
            { label: 'Rider Assigned', desc: 'A delivery partner has been assigned' },
            ...words.pickupSteps,
            { label: 'Arrived at Doorstep', desc: 'Rider is at your delivery address' },
            { label: 'Delivered', desc: 'Order handoff successfully completed' },
          ].map((step, idx) => {
            const isCompletedStep = currentStep >= idx && !isCancelled;
            const isCurrent = currentStep === idx && !isCancelled;

            return (
              <View key={idx} style={styles.timelineStepRow}>
                <View style={styles.stepIndicatorCol}>
                  <View
                    style={[
                      styles.stepDot,
                      isCompletedStep && styles.stepDotCompleted,
                      isCurrent && styles.stepDotCurrent,
                    ]}
                  >
                    {isCompletedStep ? (
                      <Ionicons name="checkmark" size={12} color="#FFFFFF" />
                    ) : (
                      <View style={styles.stepDotInner} />
                    )}
                  </View>
                  {idx < 5 && (
                    <View
                      style={[
                        styles.stepLine,
                        currentStep > idx && !isCancelled && styles.stepLineCompleted,
                      ]}
                    />
                  )}
                </View>

                <View style={styles.stepInfoCol}>
                  <Text
                    style={[
                      styles.stepLabel,
                      isCompletedStep && styles.stepLabelCompleted,
                      isCurrent && styles.stepLabelCurrent,
                    ]}
                  >
                    {step.label}
                  </Text>
                  <Text style={styles.stepDesc}>{step.desc}</Text>
                </View>
              </View>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
};

const styles = appStyles({
  trackingActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  trackingAction: { flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 44, backgroundColor: '#F2F7EC', paddingHorizontal: 13, borderRadius: 14 },
  trackingActionText: { color: colors.primary, fontSize: 12, fontWeight: '700' },
  hero: { backgroundColor: colors.primary, paddingHorizontal: 12, paddingBottom: 16 },
  heroRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  heroIcon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  heroSpacer: { width: 44 },
  heroTitle: { flex: 1, color: '#FFFFFF', fontSize: 21, lineHeight: 27, fontWeight: '800', letterSpacing: -0.4, textAlign: 'center' },
  heroChips: { flexDirection: 'row', justifyContent: 'center', gap: 10, marginTop: 8 },
  heroChip: { flexDirection: 'row', alignItems: 'center', minHeight: 44, paddingHorizontal: 16, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.14)' },
  heroEta: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  heroChipText: { color: '#FFFFFF', fontSize: 15, fontWeight: '600' },
  heroRefresh: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.14)' },
  mapExpanded: { flex: 1 },
  details: { flex: 1 },
  hidden: { display: 'none' },
  orderCard: { marginHorizontal: spacing.lg, marginBottom: spacing.md, padding: spacing.lg, backgroundColor: colors.surface, borderRadius: borderRadius.md, borderWidth: 1, borderColor: colors.border },
  orderPlace: { fontSize: 16, fontWeight: '700', color: colors.textPrimary },
  orderNumber: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.xl,
    backgroundColor: colors.background,
  },
  loadingText: {
    ...typography.body,
    marginTop: spacing.md,
    color: colors.textSecondary,
  },
  errorText: {
    ...typography.body,
    marginTop: spacing.md,
    color: colors.error,
    textAlign: 'center',
  },
  backButton: {
    marginTop: spacing.lg,
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    borderRadius: borderRadius.md,
  },
  backButtonText: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  headerBackBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.md,
  },
  headerTitleBox: {
    flex: 1,
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  scrollContent: {
    paddingTop: spacing.lg,
  },
  riderCard: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: spacing.lg,
    marginBottom: spacing.md,
    backgroundColor: colors.surface,
    padding: spacing.md,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: colors.cardShadow,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 1,
    shadowRadius: 4,
    elevation: 2,
  },
  riderAvatar: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.md,
  },
  riderDetails: {
    flex: 1,
  },
  riderName: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  riderVehicle: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  locationFreshnessText: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 3,
    fontWeight: '500',
  },
  verifiedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: colors.surfaceGreen,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: borderRadius.full,
  },
  verifiedBadgeText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.primary,
  },
  riderWaitingCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    marginHorizontal: spacing.lg,
    marginBottom: spacing.md,
    backgroundColor: colors.surfaceMuted,
    padding: spacing.md,
    borderRadius: borderRadius.md,
  },
  riderWaitingText: {
    fontSize: 13,
    color: colors.textSecondary,
    fontWeight: '500',
  },
  timelineCard: {
    marginHorizontal: spacing.lg,
    backgroundColor: colors.surface,
    padding: spacing.lg,
    borderRadius: borderRadius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: colors.cardShadow,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 1,
    shadowRadius: 4,
    elevation: 2,
  },
  timelineHeading: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: spacing.md,
  },
  timelineStepRow: {
    flexDirection: 'row',
    minHeight: 52,
  },
  stepIndicatorCol: {
    alignItems: 'center',
    width: 28,
  },
  stepDot: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: colors.border,
  },
  stepDotCompleted: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  stepDotCurrent: {
    borderColor: colors.primary,
    backgroundColor: colors.surfaceGreen,
  },
  stepDotInner: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.border,
  },
  stepLine: {
    width: 2,
    flex: 1,
    backgroundColor: colors.borderLight,
    marginVertical: 2,
  },
  stepLineCompleted: {
    backgroundColor: colors.primary,
  },
  stepInfoCol: {
    flex: 1,
    marginLeft: spacing.sm,
    paddingBottom: spacing.sm,
  },
  stepLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  stepLabelCompleted: {
    color: colors.textPrimary,
  },
  stepLabelCurrent: {
    color: colors.primary,
    fontWeight: '700',
  },
  stepDesc: {
    fontSize: 12,
    color: colors.textMuted,
    marginTop: 2,
  },
});
