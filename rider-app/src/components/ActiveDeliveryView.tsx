import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Linking,
  Platform,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, borderRadius } from '../theme/tokens';
import { ActiveDeliveryDetails, RiderLocationUpdate } from '../api/riderApi';
import type { GpsStatus } from '../services/locationService';
import { RiderMap } from './RiderMap';
import { nextDeliveryStep, pickupWording } from '../utils/deliveryStage';
import { riderApi } from '../api/riderApi';
import { useRiderAuth } from '../context/RiderAuthContext';
import { addressDetail, addressTitle, directionsUrl, toCoordinate } from '../utils/address';
import { appStyles } from '../theme/appStyles';

interface ActiveDeliveryViewProps {
  delivery: ActiveDeliveryDetails;
  gpsStatus?: GpsStatus;
  isMockMode?: boolean;
  riderLocation?: RiderLocationUpdate | null;
  onRefresh: () => Promise<any>;
}

export const ActiveDeliveryView: React.FC<ActiveDeliveryViewProps> = ({
  delivery,
  riderLocation,
  gpsStatus,
  isMockMode,
  onRefresh,
}) => {
  const { refreshProfile, isSocketConnected, releaseActiveDelivery } = useRiderAuth();
  const [isActionLoading, setIsActionLoading] = useState(false);

  const status = (delivery?.status || (delivery as any)?.deliveryStatus || 'accepted').toLowerCase();

  const pickup = pickupWording(delivery?.vertical);

  // Map progress stages
  const STAGES = [
    { key: 'accepted', label: 'Accepted', icon: 'checkmark-circle' },
    { key: 'at_restaurant', label: pickup.arrived, icon: pickup.icon },
    { key: 'picked_up', label: 'Picked Up', icon: 'bag-check' },
    { key: 'arrived_customer', label: 'At Customer', icon: 'location' },
    { key: 'completed', label: 'Delivered', icon: 'shield-checkmark' },
  ];

  const getStageIndex = (s: string) => {
    switch (s) {
      case 'assigned':
      case 'accepted':
        return 0;
      case 'at_restaurant':
        return 1;
      case 'picked_up':
        return 2;
      case 'arrived_customer':
        return 3;
      case 'completed':
        return 4;
      default:
        return 0;
    }
  };

  const currentStageIndex = getStageIndex(status);

  // External Navigation Launcher: exact pin when known, address search otherwise, never a made-up point.
  const openDirections = () => {
    const url = directionsUrl(Platform.OS, { point: navTarget, label: navTargetName, searchText: navSearchText });
    if (!url) {
      Alert.alert(
        'Location not available',
        isDropoffStage
          ? 'This order has no map location. Call the customer for directions.'
          : pickup.noMap,
      );
      return;
    }
    Linking.openURL(url).catch(() => {
      Alert.alert('Error', 'Unable to open Google Maps or Apple Maps');
    });
  };

  const nextStep = nextDeliveryStep(status, delivery?.vertical);

  const markDelivered = async () => {
    await riderApi.completeDelivery(delivery.orderId);
    await onRefresh();
    await refreshProfile();
    Alert.alert('Delivered', 'Delivery completed. Great job!');
  };

  // Stage Action Execution
  const runStageAction = async () => {
    if (isActionLoading || !nextStep) return;
    setIsActionLoading(true);

    try {
      switch (nextStep.action) {
        case 'arrive_restaurant':
          await riderApi.confirmArrival(delivery.orderId);
          break;
        case 'pickup':
          await riderApi.confirmPickup(delivery.orderId);
          break;
        case 'arrive_customer':
          await riderApi.confirmArrivedCustomer(delivery.orderId);
          break;
        case 'mark_delivered':
          await markDelivered();
          return;
      }
      await onRefresh();
    } catch (err: any) {
      Alert.alert('Action Failed', err.message || 'Could not update delivery state');
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleStageAction = () => {
    if (nextStep?.action === 'mark_delivered') {
      // Ask once so a stray tap doesn't close the order before the handover.
      Alert.alert('Mark as delivered?', 'Only do this after you have handed the order to the customer.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Mark delivered', onPress: () => void runStageAction() },
      ]);
      return;
    }
    void runStageAction();
  };

  // Only before pickup: once the food is with the rider it cannot be handed on automatically.
  const canRelease = status === 'accepted' || status === 'assigned' || status === 'at_restaurant';
  const confirmRelease = () => {
    Alert.alert(
      "Can't complete this delivery?",
      'The order goes to another rider. Use this only if you truly cannot deliver it (breakdown, emergency). You will not get this order again.',
      [
        { text: 'Keep delivery', style: 'cancel' },
        {
          text: 'Give it up',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              if (isActionLoading) return;
              setIsActionLoading(true);
              try {
                if (await releaseActiveDelivery("Rider cannot complete the delivery")) {
                  await onRefresh();
                }
              } finally {
                setIsActionLoading(false);
              }
            })();
          },
        },
      ],
    );
  };

  const actionTitle = nextStep?.label ?? pickup.confirmArrival;

  const isDropoffStage = status === 'picked_up' || status === 'arrived_customer';
  const navTarget = isDropoffStage
    ? toCoordinate(delivery.deliveryAddress?.latitude, delivery.deliveryAddress?.longitude)
    : toCoordinate(delivery.outlet?.latitude, delivery.outlet?.longitude);
  const navTargetName = isDropoffStage ? 'Customer drop-off' : delivery.outlet?.name || pickup.place;
  const navSearchText = isDropoffStage
    ? [addressTitle(delivery.deliveryAddress, ''), addressDetail(delivery.deliveryAddress)].filter(Boolean).join(', ')
    : [delivery.outlet?.name, delivery.outlet?.address].filter(Boolean).join(', ');

  // Live distance from Rider's current GPS to next destination (only with a real target point)
  let toTargetDistanceText: string | null = null;
  const targetLat = navTarget?.latitude;
  const targetLon = navTarget?.longitude;

  if (riderLocation?.latitude && riderLocation?.longitude && targetLat !== undefined && targetLon !== undefined) {
    const latDiffKm = (targetLat - riderLocation.latitude) * 111.32;
    const lonDiffKm =
      (targetLon - riderLocation.longitude) *
      111.32 *
      Math.cos((riderLocation.latitude * Math.PI) / 180);
    const distKm = Math.sqrt(latDiffKm * latDiffKm + lonDiffKm * lonDiffKm);
    toTargetDistanceText =
      distKm < 1 ? `${Math.round(distKm * 1000)}m away` : `${distKm.toFixed(1)} km away`;
  }

  return (
    <View style={styles.container}>
    <ScrollView style={styles.container} contentContainerStyle={{ paddingBottom: 16 }} bounces={false}>
      <View style={styles.routeFocus}>
        <Text style={styles.routeEyebrow}>{isDropoffStage ? 'DELIVER TO CUSTOMER' : pickup.eyebrow}</Text>
        <Text style={styles.routeTitle}>{navTargetName}</Text>
        <Text style={styles.routeSubtitle}>{isDropoffStage ? addressTitle(delivery.deliveryAddress) : delivery.outlet?.address || 'Check pickup details below'}</Text>        <Text style={styles.routeConnection}>{isMockMode ? 'Preview delivery' : isSocketConnected ? 'Live updates connected' : 'Reconnecting to live updates'}</Text>
      </View>
      {/* Top Map Tracker (40-50% screen height) */}
      <RiderMap
        height={280}
        riderLocation={riderLocation}
        outletLocation={delivery.outlet}
        customerLocation={delivery.deliveryAddress}
        deliveryStatus={status}
        isOnline={true}
        gpsStatus={gpsStatus}
        isMockMode={isMockMode}
      />
      <View style={styles.sheetContent}>
        {/* Order Identifier & Active Status Banner */}
        <View style={styles.orderBanner}>
          <View>
            <Text style={styles.orderNumber}>ORDER #{delivery.orderNumber}</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
              <Text style={styles.orderStatusLabel}>
                {(status || 'accepted').toUpperCase().replace('_', ' ')}
              </Text>
              {delivery.vertical === 'grocery' && (
                <View style={styles.distanceBadge}>
                  <Ionicons name="basket" size={12} color={colors.primary} />
                  <Text style={styles.distanceBadgeText}>Grocery</Text>
                </View>
              )}
              <View style={styles.distanceBadge}>
                <Ionicons name="bicycle" size={12} color={colors.primary} />
                <Text style={styles.distanceBadgeText}>
                  {delivery.distanceKm ? `Trip: ${delivery.distanceKm} km` : 'Trip distance unavailable'}
                </Text>
              </View>
              {toTargetDistanceText && (
                <View style={styles.proximityBadge}>
                  <Ionicons
                    name={isDropoffStage ? 'home' : (pickup.icon as 'restaurant' | 'basket')}
                    size={11}
                    color="#D84315"
                  />
                  <Text style={styles.proximityBadgeText}>
                    {isDropoffStage ? 'Drop: ' : 'Store: '}
                    {toTargetDistanceText}
                  </Text>
                </View>
              )}
            </View>
          </View>

          <TouchableOpacity
            style={styles.navChip}
            onPress={openDirections}
            accessibilityRole="button"
            accessibilityLabel={`Directions to ${navTargetName}`}
            activeOpacity={0.8}
          >
            <Ionicons name="navigate" size={16} color={colors.primary} />
            <Text style={styles.navChipText}>Directions</Text>
          </TouchableOpacity>
        </View>

        {/* 5-Stage Status Flow */}
        <View style={styles.trackerContainer}>
          <View style={styles.trackerRow}>
            {STAGES.map((st, i) => {
              const isPast = i < currentStageIndex;
              const isCurrent = i === currentStageIndex;
              return (
                <View key={st.key} style={styles.stageItem}>
                  <View
                    style={[
                      styles.stageCircle,
                      isPast ? styles.stagePast : null,
                      isCurrent ? styles.stageCurrent : null,
                    ]}
                  >
                    <Ionicons
                      name={st.icon as any}
                      size={14}
                      color={isPast || isCurrent ? colors.textWhite : colors.textMuted}
                    />
                  </View>
                  <Text
                    style={[
                      styles.stageLabel,
                      isCurrent ? styles.stageLabelCurrent : null,
                    ]}
                    numberOfLines={1}
                  >
                    {st.label}
                  </Text>
                </View>
              );
            })}
          </View>
        </View>

        {/* Details Card */}
        <View style={styles.infoCard}>
          {/* Outlet Info */}
          <View style={styles.addressSection}>
            <View style={styles.pinCircleOutlet}>
              <Ionicons name={pickup.icon as 'restaurant' | 'basket'} size={14} color={colors.textWhite} />
            </View>
            <View style={styles.addressInfo}>
              <Text style={styles.addressType}>{pickup.section}</Text>
              <Text style={styles.addressName}>{delivery.outlet?.name || pickup.place}</Text>
              {delivery.outlet?.address ? <Text style={styles.addressSub}>{delivery.outlet.address}</Text> : null}
            </View>
            {delivery.outlet?.phone && (
              <TouchableOpacity
                style={styles.callIcon}                accessibilityRole="button" accessibilityLabel={pickup.call}
                onPress={() => Linking.openURL(`tel:${delivery.outlet.phone}`)}
              >
                <Ionicons name="call" size={16} color={colors.primary} />
              </TouchableOpacity>
            )}
          </View>

          <View style={styles.addressDivider} />

          {/* Customer Info */}
          <View style={styles.addressSection}>
            <View style={styles.pinCircleCustomer}>
              <Ionicons name="person" size={14} color={colors.textWhite} />
            </View>
            <View style={styles.addressInfo}>
              <Text style={styles.addressType}>CUSTOMER DROPOFF</Text>
              <Text style={styles.addressName}>{addressTitle(delivery.deliveryAddress, 'Delivery address')}</Text>
              {addressDetail(delivery.deliveryAddress) ? (
                <Text style={styles.addressSub}>{addressDetail(delivery.deliveryAddress)}</Text>
              ) : null}
            </View>
            {delivery.customer?.phone && (
              <TouchableOpacity
                style={styles.callIcon}
                onPress={() => Linking.openURL(`tel:${delivery.customer?.phone}`)}
              >
                <Ionicons name="call" size={16} color={colors.primary} />
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* Order Items Preview */}
        {delivery.items && delivery.items.length > 0 && (
          <View style={styles.orderItemsBox}>
            <Text style={styles.orderItemsHeader}>ITEMS IN THIS ORDER</Text>
            {delivery.items.map((item, idx) => (
              <View key={idx} style={styles.orderItemRow}>
                <Text style={styles.orderItemQty}>{item.quantity}x</Text>
                <Text style={styles.orderItemName}>{item.name}</Text>
              </View>
            ))}
          </View>
        )}

      </View>



    </ScrollView>
    {nextStep && <View style={styles.actionDock}>
      <Text style={styles.nextActionLabel}>NEXT STEP / ORDER #{delivery.orderNumber}</Text>
        {/* Contextual Action Button */}
        <TouchableOpacity
          style={[
            styles.primaryActionButton,
            status === 'arrived_customer' ? styles.actionButtonDeliver : null,
          ]}
          onPress={handleStageAction}
          disabled={isActionLoading || !nextStep}
          accessibilityRole="button"
          accessibilityState={{ busy: isActionLoading, disabled: isActionLoading || !nextStep }}
          activeOpacity={0.85}
        >
          {isActionLoading ? (
            <ActivityIndicator color={colors.textWhite} />
          ) : (
            <>
              <Ionicons
                name={
                  status === 'arrived_customer'
                    ? 'checkmark-done'
                    : status === 'picked_up'
                    ? 'home'
                    : 'checkmark-circle'
                }
                size={20}
                color={colors.textWhite}
              />
              <Text style={styles.primaryActionText}>{actionTitle}</Text>
            </>
          )}
        </TouchableOpacity>
        {canRelease && (
          <TouchableOpacity
            style={styles.releaseLink}
            onPress={confirmRelease}
            disabled={isActionLoading}
            accessibilityRole="button"
            accessibilityLabel="I cannot complete this delivery"
          >
            <Text style={styles.releaseLinkText}>I can't complete this delivery</Text>
          </TouchableOpacity>
        )}
    </View>}
    </View>
  );
};

const styles = appStyles({
  routeFocus: { backgroundColor: colors.primaryDark, padding: 20, borderRadius: 22, margin: 12, marginBottom: 10 },
  routeEyebrow: { fontSize: 11, fontWeight: '800', letterSpacing: 1.5, color: colors.limeAccent },
  routeTitle: { fontSize: 23, fontWeight: '800', lineHeight: 29, color: '#FFFFFF', marginTop: 7 },
  routeSubtitle: { fontSize: 13, lineHeight: 19, color: '#D7E7DD', marginTop: 6 },  routeConnection: { fontSize: 11, color: '#D9F078', marginTop: 11, fontWeight: '600' },
  releaseLink: { alignItems: 'center', paddingVertical: 10, marginTop: 6 },
  releaseLinkText: { fontSize: 13, fontWeight: '700', color: colors.error ?? '#C62828', textDecorationLine: 'underline' },
  actionDock: { padding: 14, paddingBottom: 18, backgroundColor: '#FFFFFF', borderTopWidth: 1, borderTopColor: colors.border },
  nextActionLabel: { fontSize: 11, fontWeight: '800', letterSpacing: 0.8, color: colors.textSecondary, marginBottom: 8 },
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  sheetContent: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: borderRadius.xl,
    borderTopRightRadius: borderRadius.xl,

    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.xxxl,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -3 },
    shadowOpacity: 0.1,
    shadowRadius: 6,
    elevation: 4,
  },
  orderBanner: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  orderNumber: {
    fontSize: 18,
    fontWeight: '900',
    color: colors.textPrimary,
  },
  orderStatusLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary,
    marginTop: 2,
  },
  distanceBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: 'rgba(40, 84, 63, 0.1)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: borderRadius.xs,
  },
  distanceBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.primary,
  },
  proximityBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#FBE9E7',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: borderRadius.xs,
  },
  proximityBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#D84315',
  },
  navChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.surfaceGreen,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: borderRadius.full,
  },
  navChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary,
  },
  trackerContainer: {
    backgroundColor: colors.surfaceMuted,
    borderRadius: borderRadius.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.sm,
    marginBottom: spacing.md,
  },
  trackerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  stageItem: {
    alignItems: 'center',
    flex: 1,
  },
  stageCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#DCDCD4',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  stagePast: {
    backgroundColor: colors.primary,
  },
  stageCurrent: {
    backgroundColor: colors.accent,
    borderWidth: 2,
    borderColor: '#FFFFFF',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.2,
    shadowRadius: 2,
    elevation: 2,
  },
  stageLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textSecondary,
    textAlign: 'center',
  },
  stageLabelCurrent: {
    color: colors.textPrimary,
    fontWeight: '800',
  },
  infoCard: {
    backgroundColor: colors.surface,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  addressSection: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  pinCircleOutlet: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinCircleCustomer: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addressInfo: {
    flex: 1,
  },
  addressType: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textSecondary,
    letterSpacing: 0.4,
  },
  addressName: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  addressSub: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  callIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.surfaceGreen,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addressDivider: {
    height: 1,
    backgroundColor: colors.borderLight,
    marginVertical: spacing.sm,
    marginLeft: 46,
  },
  orderItemsBox: {
    backgroundColor: colors.surfaceMuted,
    padding: spacing.md,
    borderRadius: borderRadius.md,
    marginBottom: spacing.lg,
  },
  orderItemsHeader: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.textSecondary,
    letterSpacing: 0.5,
    marginBottom: spacing.xs,
  },
  orderItemRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  orderItemQty: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.primary,
  },
  orderItemName: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  primaryActionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    height: 54,
    borderRadius: borderRadius.md,
    backgroundColor: colors.primary,
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 6,
    elevation: 4,
  },
  actionButtonDeliver: {
    backgroundColor: colors.accent,
    shadowColor: colors.accent,
  },
  primaryActionText: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.textWhite,
    letterSpacing: 0.5,
  },
});

