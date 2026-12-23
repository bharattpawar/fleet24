import { useRiderServiceArea } from '../hooks/useRiderServiceArea';
import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  RefreshControl,
  Alert,
  Linking,
  Platform,
  Modal,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, borderRadius } from '../theme/tokens';
import { useRiderAuth } from '../context/RiderAuthContext';
import { RiderHeader } from '../components/RiderHeader';
import { AvailabilityControl } from '../components/AvailabilityControl';
import { BackgroundAccessNotice } from '../components/BackgroundAccessNotice';
import { RiderMap } from '../components/RiderMap';
import { EarningsCard } from '../components/EarningsCard';
import { LocationWarning } from '../components/LocationWarning';
import { NewOrderCard } from '../components/NewOrderCard';
import { RiderStatusCard } from '../components/RiderStatusCard';
import { Button } from '../components/ui/Button';
import { ActiveDeliveryView } from '../components/ActiveDeliveryView';
import { DeliveredSheet } from '../components/DeliveredSheet';
import { riderApi, RiderEarningsSummary, RiderLocationUpdate } from '../api/riderApi';
import { riderLocationService, GpsStatus } from '../services/locationService';
import { mockRiderData } from '../api/mockData';
import { appStyles } from '../theme/appStyles';

/** How far the status card sits over the lower edge of the map. */
const STATUS_OVERLAP = 36;

interface RiderHomeScreenProps {
  onNavigateToTab?: (tab: 'earnings' | 'account') => void;
}

export const RiderHomeScreen: React.FC<RiderHomeScreenProps> = ({ onNavigateToTab }) => {
  const {
    profile,
    isMockSession,
    isOnline,
    isSocketConnected,
    activeDelivery,
    newAssignment,
    dismissNewAssignment,
    toggleAvailability,
    refreshProfile,
    refreshActiveDelivery,
    connectToLiveBackend,
  } = useRiderAuth();

  const { height: windowHeight } = useWindowDimensions();
  const mapHeight = Math.round(Math.min(Math.max(windowHeight * 0.45, 240), 420));
  const [earningsSummary, setEarningsSummary] = useState<RiderEarningsSummary | null>(null);
  const [earningsFailed, setEarningsFailed] = useState(false);
  const [currentLocation, setCurrentLocation] = useState<RiderLocationUpdate | null>(null);
  const serviceArea = useRiderServiceArea(currentLocation);
  const targetPhone = profile?.user?.phone;
  const [gpsStatus, setGpsStatus] = useState<GpsStatus>('initializing');
  const [availabilityError, setAvailabilityError] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isTogglingStatus, setIsTogglingStatus] = useState(false);
  const [isMapExpanded, setIsMapExpanded] = useState(false);
  const [isConnectingLive, setIsConnectingLive] = useState(false);
  const [connectionError, setConnectionError] = useState<string | null>(null);

  // Lives here because the delivery screen is gone as soon as the order is closed. It is the second
  // child of both returns below, so it stays open while the screen behind it changes.
  const [delivered, setDelivered] = useState({ visible: false, orderNumber: '' });
  const deliveredSheet = (
    <DeliveredSheet {...delivered} onDone={() => setDelivered((last) => ({ ...last, visible: false }))} />
  );

  // 1. Request foreground permission & obtain initial real GPS position on mount
  useEffect(() => {
    let isMounted = true;

    (async () => {
      const permResult = await riderLocationService.requestForegroundPermission();
      if (permResult.status === 'granted') {
        const initialPos = await riderLocationService.getCurrentPosition();
        if (isMounted && initialPos) {
          setCurrentLocation(initialPos);
        }
      } else {
        if (isMounted) setGpsStatus('permission_denied');
      }
    })();

    // Listen to live GPS coordinate changes with change deduplication to prevent render loops
    const unsubLocation = riderLocationService.onLocationChange((loc) => {
      if (isMounted) {
        setCurrentLocation((prev) => {
          if (
            prev &&
            prev.latitude === loc.latitude &&
            prev.longitude === loc.longitude &&
            prev.heading === loc.heading
          ) {
            return prev;
          }
          return loc;
        });
      }
    });

    // Listen to live GPS service/permission status changes
    const unsubStatus = riderLocationService.onStatusChange((status) => {
      if (isMounted) setGpsStatus(status);
    });

    return () => {
      isMounted = false;
      unsubLocation();
      unsubStatus();
    };
  }, []);

  // Sync position immediately when mock session is active or restored
  useEffect(() => {
    if (isMockSession) {
      riderLocationService.setMockMode(true);
      riderLocationService.getCurrentPosition().then((pos) => {
        if (pos) setCurrentLocation(pos);
      });
    }
  }, [isMockSession]);

  const loadData = useCallback(async () => {
    if (isMockSession) {
      setEarningsSummary(mockRiderData.getSummary());
      return;
    }
    await Promise.all([
      riderApi.getEarningsSummary()
        .then((summary) => {
          setEarningsSummary(summary);
          setEarningsFailed(false);
        })
        .catch(() => setEarningsFailed(true)),
      refreshActiveDelivery(),
    ]);
  }, [isMockSession, refreshActiveDelivery]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      await Promise.all([
        refreshProfile(),
        loadData(),
        refreshActiveDelivery(),
        riderLocationService.getCurrentPosition(),
      ]);
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleToggle = async () => {
    if (isTogglingStatus) return; // Prevent rapid multiple taps

    if (activeDelivery) {
      Alert.alert(
        'Delivery In Progress',
        'You cannot go offline while delivering active orders. Complete your delivery first.',
      );
      return;
    }

    setAvailabilityError(null);
    setIsTogglingStatus(true);
    try {
      const ok = await toggleAvailability();
      if (ok) void refreshActiveDelivery();
      if (!ok) setAvailabilityError('Could not update availability. Try again.');
      if (ok && !currentLocation) {
        const loc = await riderLocationService.getCurrentPosition();
        if (loc) setCurrentLocation(loc);
      }
    } catch {
      setAvailabilityError('Could not update availability. Try again.');
    } finally {
      setIsTogglingStatus(false);
    }
  };

  const handleRecenter = async () => {
    if (isOnline || activeDelivery) await riderLocationService.startTracking();
    const loc = await riderLocationService.getCurrentPosition();
    if (loc) {
      setCurrentLocation(loc);
    }
  };

  const handleOpenSettings = () => {
    // Location switched off is a phone setting, not one of the app's permissions.
    if (gpsStatus === 'services_disabled' && Platform.OS === 'android') {
      Linking.sendIntent('android.settings.LOCATION_SOURCE_SETTINGS').catch(() => Linking.openSettings());
      return;
    }
    Linking.openSettings();
  };

  const handleConnectLive = async () => {
    if (isConnectingLive || !targetPhone) return;
    setIsConnectingLive(true);
    setConnectionError(null);

    const result = await connectToLiveBackend(targetPhone);

    if (result.success) {
      Alert.alert(
        'Connected to Live Backend',
        `Successfully authenticated as ${profile?.fullName || 'Demo Rider'} (${targetPhone}). You are now ONLINE on the Fleet24 live dispatch network.`,
      );
      await loadData();
    } else {
      const errMsg = result.error || 'Failed to connect to backend.';
      setConnectionError(errMsg);
      Alert.alert('Connection Failed', errMsg);
    }
    setIsConnectingLive(false);
  };

  // If rider has an active delivery in progress, present the Active Delivery View
  if (activeDelivery) {
    return (
      <>
      <SafeAreaView style={styles.safeArea} edges={['top']}>
      <View style={styles.frame}>
        {!isMockSession && <BackgroundAccessNotice inset />}
        <LocationWarning gpsStatus={gpsStatus} isDelivering onFix={handleOpenSettings} />
        {newAssignment && <NewOrderCard delivery={activeDelivery} actionLabel="OK" onAction={dismissNewAssignment} />}
        <ActiveDeliveryView
          delivery={activeDelivery}
          gpsStatus={gpsStatus}
          isMockMode={isMockSession}
          riderLocation={currentLocation}
          onRefresh={async () => {
            await refreshActiveDelivery();
            await loadData();
          }}
          onDelivered={(orderNumber) => setDelivered({ visible: true, orderNumber })}
        />
        </View>
      </SafeAreaView>
      {deliveredSheet}
      </>
    );
  }

  return (
    <>
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <View style={styles.frame}>
      <RiderHeader
          serviceArea={serviceArea}
          profileImageUrl={profile?.profileImageUrl}
          onProfilePress={() => onNavigateToTab?.('account')}
        />

      {isOnline && !isMockSession && <BackgroundAccessNotice inset />}
      <LocationWarning gpsStatus={gpsStatus} isDelivering={false} onFix={handleOpenSettings} />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={handleRefresh}
            tintColor={colors.primary}
          />
        }
      >
        {isMockSession && (
          <View style={styles.demo}>
            <Text style={styles.demoTitle}>Preview mode</Text>
            <Text style={styles.demoText}>Real orders do not reach this preview.</Text>
            {connectionError ? <Text accessibilityRole="alert" style={styles.demoError}>{connectionError}</Text> : null}
            <Button
              title={targetPhone ? 'Connect to live backend' : 'Add a phone number to connect'}
              variant="secondary"
              loading={isConnectingLive}
              disabled={!targetPhone}
              onPress={handleConnectLive}
            />
          </View>
        )}

        <View>
          <RiderMap
            height={mapHeight}
            bottomInset={STATUS_OVERLAP}
            riderLocation={currentLocation}
            isOnline={isOnline}
            isMockMode={isMockSession}
            gpsStatus={gpsStatus}
            onRecenter={handleRecenter}
            onExpand={() => setIsMapExpanded(true)}
          />
          <View style={styles.status}>
            <RiderStatusCard
              isOnline={isOnline}
              isUpdating={isTogglingStatus}
              gpsStatus={gpsStatus}
              isConnected={isSocketConnected}
              isPreview={isMockSession}
            />
          </View>
        </View>

        {isOnline && !isSocketConnected && !isMockSession && (
          <View style={styles.notice} accessibilityLiveRegion="polite">
            <Text style={styles.noticeText}>Live connection lost. We still check for a new order every few seconds.</Text>
            <Button title="Check now" variant="secondary" loading={isRefreshing} onPress={handleRefresh} />
          </View>
        )}

        {/* Orders are assigned to the nearest free rider; there is nothing to pick from. */}
        {isOnline && (
          <View style={styles.nextOrder}>
            <Ionicons name="bicycle" size={26} color={colors.primary} />
            <View style={styles.nextOrderCopy}>
              <Text accessibilityRole="header" style={styles.nextOrderTitle}>Your next order</Text>
              <Text style={styles.nextOrderText}>Stay online. It opens here by itself, with a notification.</Text>
            </View>
          </View>
        )}

        <EarningsCard
          summary={earningsSummary}
          failed={earningsFailed}
          onViewDetails={() => onNavigateToTab?.('earnings')}
        />
      </ScrollView>

      <AvailabilityControl isOnline={isOnline} isLoading={isTogglingStatus} error={availabilityError} onToggle={handleToggle} />

      {/* Expandable Full-Screen Map Modal */}
      <Modal
        visible={isMapExpanded}
        animationType="slide"
        presentationStyle="fullScreen"
        onRequestClose={() => setIsMapExpanded(false)}
      >
        <View style={styles.fullScreenMapContainer}>
          <RiderMap
            riderLocation={currentLocation}
            isOnline={isOnline}
            gpsStatus={gpsStatus}
            isMockMode={isMockSession}
            isExpanded={true}
            onCloseExpanded={() => setIsMapExpanded(false)}
            onRecenter={handleRecenter}
            onRequestPermission={handleOpenSettings}
          />
        </View>
      </Modal>

      </View>
    </SafeAreaView>
    {deliveredSheet}
    </>
  );
};

const styles = appStyles({
  safeArea: { flex: 1, backgroundColor: colors.background },
  frame: { flex: 1, alignSelf: 'center', width: '100%', maxWidth: 680 },
  scroll: { flex: 1 },
  scrollContent: { paddingHorizontal: spacing.md, paddingTop: spacing.xs, paddingBottom: spacing.lg, gap: spacing.md },
  status: { marginTop: -STATUS_OVERLAP, marginHorizontal: spacing.sm },
  notice: { padding: spacing.md, gap: spacing.md, borderRadius: borderRadius.lg, backgroundColor: colors.warningSurface },
  noticeText: { fontSize: 15, lineHeight: 21, fontWeight: '600', color: colors.warningText },
  nextOrder: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderRadius: borderRadius.lg, backgroundColor: colors.surfaceGreen },
  nextOrderCopy: { flex: 1, minWidth: 0 },
  nextOrderTitle: { fontSize: 17, lineHeight: 23, fontWeight: '800', color: colors.textPrimary },
  nextOrderText: { fontSize: 15, lineHeight: 21, color: colors.textPrimary },
  demo: { padding: spacing.md, gap: spacing.sm, borderRadius: borderRadius.lg, backgroundColor: colors.warningSurface },
  demoTitle: { fontSize: 16, lineHeight: 22, fontWeight: '800', color: colors.warningText },
  demoText: { fontSize: 14, lineHeight: 20, color: colors.warningText },
  demoError: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.error },
  fullScreenMapContainer: { flex: 1, backgroundColor: colors.surfaceGreen },
});
