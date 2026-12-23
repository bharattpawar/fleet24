import React, { useEffect, useRef, useState } from 'react';
import { Animated, Linking, Platform, ScrollView, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { riderApi, ActiveDeliveryDetails, RiderLocationUpdate } from '../api/riderApi';
import { useRiderAuth } from '../context/RiderAuthContext';
import { useShake } from '../hooks/useShake';
import { useStepSwap } from '../hooks/useStepSwap';
import type { GpsStatus } from '../services/locationService';
import { appStyles } from '../theme/appStyles';
import { borderRadius, colors, spacing } from '../theme/tokens';
import { addressDetail, addressTitle, directionsUrl, toCoordinate } from '../utils/address';
import { nextDeliveryStep, pickupWording } from '../utils/deliveryStage';
import { distanceAway, sentenceCase, tripDistance } from '../utils/riderDisplay';
import { DeliveryProgress } from './DeliveryProgress';
import { RiderMap } from './RiderMap';
import { Button } from './ui/Button';
import { confirm } from './ui/ConfirmSheet';
import { showToast } from './ui/Toast';

interface ActiveDeliveryViewProps {
  delivery: ActiveDeliveryDetails;
  gpsStatus?: GpsStatus;
  isMockMode?: boolean;
  riderLocation?: RiderLocationUpdate | null;
  onRefresh: () => Promise<any>;
  /** The server has closed this order. */
  onDelivered?: (orderNumber: string) => void;
}

const isDropoff = (status: string) => status === 'picked_up' || status === 'arrived_customer';

const call = (phone: string) => {
  Linking.openURL(`tel:${phone}`).catch(() => showToast({ message: `Could not open the phone app. The number is ${phone}.` }));
};

export const ActiveDeliveryView: React.FC<ActiveDeliveryViewProps> = ({ delivery, riderLocation, gpsStatus, isMockMode, onRefresh, onDelivered }) => {
  const { refreshProfile, isSocketConnected, releaseActiveDelivery } = useRiderAuth();
  const { height: windowHeight } = useWindowDimensions();
  const [isActionLoading, setIsActionLoading] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const { shake, shakeStyle } = useShake();

  const status = (delivery?.status || (delivery as any)?.deliveryStatus || 'accepted').toLowerCase();
  const nextStep = nextDeliveryStep(status, delivery?.vertical);
  const pickup = pickupWording(delivery?.vertical);

  // The status the reader sees; it follows `status` after a very short fade.
  const { shown, swapStyle } = useStepSwap(status);
  const isDropoffStage = isDropoff(shown);

  // A new step starts with where to go, wherever the rider had scrolled to.
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  useEffect(() => {
    scroll.current?.scrollTo({ y: 0, animated: false });
  }, [shown]);

  const outlet = delivery.outlet;
  const dropTitle = addressTitle(delivery.deliveryAddress);
  const dropDetail = addressDetail(delivery.deliveryAddress);
  const customerPhone = delivery.customer?.phone;
  // Sent by the server, but not part of the API type yet.
  const note = (delivery as { customerInstructions?: string | null }).customerInstructions?.trim();

  // Exact pin when known, address search otherwise, never a made-up point.
  const navTarget = isDropoffStage
    ? toCoordinate(delivery.deliveryAddress?.latitude, delivery.deliveryAddress?.longitude)
    : toCoordinate(outlet?.latitude, outlet?.longitude);
  const navTargetName = isDropoffStage ? 'Customer drop-off' : outlet?.name || pickup.place;
  const navSearchText = isDropoffStage
    ? [addressTitle(delivery.deliveryAddress, ''), dropDetail].filter(Boolean).join(', ')
    : [outlet?.name, outlet?.address].filter(Boolean).join(', ');
  const toTargetDistanceText = distanceAway(riderLocation, navTarget);

  const openDirections = () => {
    const url = directionsUrl(Platform.OS, { point: navTarget, label: navTargetName, searchText: navSearchText });
    if (!url) {
      showToast({ title: 'Location not available', message: isDropoffStage ? 'This order has no map location. Call the customer for directions.' : pickup.noMap });
      return;
    }
    Linking.openURL(url).catch(() => showToast({ message: 'Could not open the maps app. Try again.' }));
  };

  const runStageAction = async () => {
    if (isActionLoading || !nextStep) return;
    setIsActionLoading(true);
    setActionError(null);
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
          await riderApi.completeDelivery(delivery.orderId);
          onDelivered?.(delivery.orderNumber);
          await onRefresh();
          await refreshProfile();
          return;
      }
      await onRefresh();
    } catch (err: any) {
      setActionError(err?.message || 'Could not update the delivery. Try again.');
      shake();
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleStageAction = () => {
    if (nextStep?.action === 'mark_delivered') {
      // Ask once so a stray tap doesn't close the order before the handover.
      confirm({
        title: 'Mark as delivered?',
        message: 'Only do this after you have handed the order to the customer.',
        confirmLabel: 'Mark delivered',
        onConfirm: () => void runStageAction(),
      });
      return;
    }
    void runStageAction();
  };

  // Only before pickup: once the food is with the rider it cannot be handed on automatically.
  const canRelease = status === 'accepted' || status === 'assigned' || status === 'at_restaurant';
  const release = async () => {
    if (isActionLoading) return;
    setIsActionLoading(true);
    try {
      if (await releaseActiveDelivery('Rider cannot complete the delivery')) {
        await onRefresh();
      }
    } finally {
      setIsActionLoading(false);
    }
  };
  const confirmRelease = () => {
    confirm({
      title: "Can't complete this delivery?",
      message: 'The order goes to another rider. Use this only if you truly cannot deliver it (breakdown, emergency). You will not get this order again.',
      confirmLabel: 'Give it up',
      cancelLabel: 'Keep delivery',
      destructive: true,
      onConfirm: () => void release(),
    });
  };

  const noteCard = note ? (
    <View style={styles.note}>
      <Ionicons name="chatbox-ellipses" size={22} color={colors.warningText} />
      <View style={styles.copy}>
        <Text style={styles.noteTitle}>Note from the customer</Text>
        <Text style={styles.noteText}>{note}</Text>
      </View>
    </View>
  ) : null;

  const callPhone = isDropoffStage ? customerPhone : outlet?.phone;
  const callLabel = isDropoffStage ? 'Call customer' : pickup.call;

  return (
    <View style={styles.container}>
      <ScrollView ref={scroll} style={styles.container} contentContainerStyle={styles.content} bounces={false}>
        <View style={styles.hero}>
          <DeliveryProgress action={nextStep?.action} />
          <Animated.View style={[styles.target, swapStyle]}>
            <View style={styles.eyebrowRow}>
              <Text style={styles.eyebrow}>{isDropoffStage ? 'CUSTOMER DROP' : pickup.section}</Text>
              {delivery.vertical === 'grocery' && (
                <View style={styles.badge}>
                  <Ionicons name="basket" size={16} color={colors.primaryDark} />
                  <Text style={styles.badgeText}>Grocery</Text>
                </View>
              )}
            </View>
            <Text accessibilityRole="header" style={styles.place}>{isDropoffStage ? dropTitle : outlet?.name || pickup.place}</Text>
            {(isDropoffStage ? dropDetail : outlet?.address) ? <Text style={styles.address}>{isDropoffStage ? dropDetail : outlet.address}</Text> : null}
            <Text style={styles.meta}>{[`Order #${delivery.orderNumber}`, toTargetDistanceText].filter(Boolean).join(' · ')}</Text>
          </Animated.View>
          {isMockMode ? <Text style={styles.connection}>Preview delivery</Text> : !isSocketConnected && (
            <Text accessibilityLiveRegion="polite" style={styles.connection}>Reconnecting to live updates</Text>
          )}
        </View>

        <View style={styles.actions}>
          <Button title="Directions" icon="navigate" accessibilityLabel={`Directions to ${navTargetName}`} onPress={openDirections} style={styles.action} />
          {callPhone ? <Button title="Call" icon="call" variant="secondary" accessibilityLabel={callLabel} onPress={() => call(callPhone)} style={styles.action} /> : null}
        </View>

        {isDropoffStage && noteCard}

        <RiderMap
          height={Math.round(Math.min(Math.max(windowHeight * 0.4, 220), 380))}
          riderLocation={riderLocation}
          outletLocation={delivery.outlet}
          customerLocation={delivery.deliveryAddress}
          deliveryStatus={status}
          isOnline={true}
          gpsStatus={gpsStatus}
          isMockMode={isMockMode}
        />

        {isDropoffStage ? (
          <Stop icon={pickup.icon as 'restaurant' | 'basket'} label="PICKED UP FROM" title={outlet?.name || pickup.place} detail={outlet?.address} phone={outlet?.phone} callLabel={pickup.call} />
        ) : (
          <Stop icon="home" label="THEN DELIVER TO" title={dropTitle} detail={dropDetail} phone={customerPhone} callLabel="Call customer" />
        )}

        {!isDropoffStage && noteCard}

        <View style={styles.card}>
          <View style={styles.orderRow}>
            <Text style={styles.orderNumber}>Order #{delivery.orderNumber}</Text>
            {tripDistance(delivery.distanceKm) && <Text style={styles.trip}>{tripDistance(delivery.distanceKm)} trip</Text>}
          </View>
          {delivery.items?.map((item, index) => (
            <View key={index} style={styles.item}>
              <Text style={styles.quantity}>{item.quantity}×</Text>
              <Text style={styles.itemName}>{item.name}</Text>
            </View>
          ))}
        </View>
      </ScrollView>

      {nextStep && (
        <View style={styles.dock}>
          {actionError && (
            <Animated.View accessibilityRole="alert" style={[styles.error, shakeStyle]}>
              <Ionicons name="alert-circle" size={22} color={colors.error} />
              <Text style={styles.errorText}>{actionError}</Text>
            </Animated.View>
          )}
          <Button
            title={sentenceCase(nextStep.label)}
            icon={nextStep.action === 'mark_delivered' ? 'checkmark-done' : nextStep.action === 'arrive_customer' ? 'home' : 'checkmark-circle'}
            height={64}
            loading={isActionLoading}
            onPress={handleStageAction}
          />
          {canRelease && (
            <TouchableOpacity style={styles.release} onPress={confirmRelease} disabled={isActionLoading} accessibilityRole="button" accessibilityLabel="I cannot complete this delivery">
              <Text style={styles.releaseText}>I can’t complete this delivery</Text>
            </TouchableOpacity>
          )}
        </View>
      )}
    </View>
  );
};

/** The stop that is not the current one. */
function Stop({ icon, label, title, detail, phone, callLabel }: { icon: 'restaurant' | 'basket' | 'home'; label: string; title: string; detail?: string | null; phone?: string | null; callLabel: string }) {
  return (
    <View style={[styles.card, styles.stop]}>
      <Ionicons name={icon} size={24} color={colors.primary} />
      <View style={styles.copy}>
        <Text style={styles.stopLabel}>{label}</Text>
        <Text style={styles.stopTitle}>{title}</Text>
        {detail ? <Text style={styles.stopDetail}>{detail}</Text> : null}
      </View>
      {phone ? (
        <TouchableOpacity style={styles.callIcon} onPress={() => call(phone)} accessibilityRole="button" accessibilityLabel={callLabel}>
          <Ionicons name="call" size={22} color={colors.primary} />
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = appStyles({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.md, paddingTop: spacing.sm, paddingBottom: spacing.lg, gap: spacing.md },
  hero: { padding: spacing.lg, borderRadius: borderRadius.xl, backgroundColor: colors.primaryDark },
  target: { marginTop: spacing.md },
  eyebrowRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  eyebrow: { fontSize: 14, lineHeight: 20, fontWeight: '800', letterSpacing: 1, color: colors.textWhite },
  badge: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.sm, paddingVertical: 2, borderRadius: borderRadius.full, backgroundColor: colors.limeAccent },
  badgeText: { fontSize: 14, lineHeight: 20, fontWeight: '800', color: colors.primaryDark },
  place: { fontSize: 24, lineHeight: 30, fontWeight: '800', color: colors.textWhite, marginTop: 2 },
  address: { fontSize: 18, lineHeight: 25, fontWeight: '600', color: colors.textWhite, marginTop: spacing.xs },
  meta: { fontSize: 16, lineHeight: 22, fontWeight: '800', color: colors.limeAccent, marginTop: spacing.sm },
  connection: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.textWhite, marginTop: spacing.xs },
  // Side by side; with larger text they stack instead of squeezing the words.
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  action: { flexGrow: 1, minWidth: '45%' },
  copy: { flex: 1, minWidth: 0 },
  note: { flexDirection: 'row', gap: spacing.md, padding: spacing.lg, borderRadius: borderRadius.lg, backgroundColor: colors.warningSurface },
  noteTitle: { fontSize: 14, lineHeight: 20, fontWeight: '800', color: colors.warningText },
  noteText: { fontSize: 18, lineHeight: 25, fontWeight: '600', color: colors.textPrimary },
  card: { padding: spacing.lg, borderRadius: borderRadius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  stop: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  stopLabel: { fontSize: 14, lineHeight: 20, fontWeight: '800', letterSpacing: 0.4, color: colors.textSecondary },
  stopTitle: { fontSize: 18, lineHeight: 24, fontWeight: '800', color: colors.textPrimary },
  stopDetail: { fontSize: 16, lineHeight: 22, color: colors.textPrimary },
  callIcon: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceGreen },
  orderRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  orderNumber: { fontSize: 18, lineHeight: 24, fontWeight: '800', color: colors.textPrimary },
  trip: { fontSize: 16, lineHeight: 22, fontWeight: '600', color: colors.textSecondary },
  item: { flexDirection: 'row', gap: spacing.md, marginTop: spacing.md },
  quantity: { minWidth: 36, fontSize: 20, lineHeight: 26, fontWeight: '800', color: colors.primary },
  itemName: { flex: 1, fontSize: 18, lineHeight: 26, fontWeight: '600', color: colors.textPrimary },
  dock: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.sm, gap: spacing.xs, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border },
  error: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.md, marginBottom: spacing.xs, borderRadius: borderRadius.sm, backgroundColor: colors.errorSurface },
  errorText: { flex: 1, fontSize: 16, lineHeight: 22, fontWeight: '800', color: colors.error },
  release: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  releaseText: { fontSize: 15, lineHeight: 21, fontWeight: '600', color: colors.textSecondary, textDecorationLine: 'underline' },
});
