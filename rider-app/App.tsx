import { useFonts } from 'expo-font';
import { StatusBar } from 'expo-status-bar';
import React, { useRef, useState } from 'react';
import { View, Text, ActivityIndicator, useWindowDimensions } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, spacing } from './src/theme/tokens';
import { RiderAuthProvider, useRiderAuth } from './src/context/RiderAuthContext';
import { ScreenTransition } from './src/components/motion/ScreenTransition';
import { NewOrderCard } from './src/components/NewOrderCard';
import { TabBar, TAB_BAR_HEIGHT, type RiderTab } from './src/components/TabBar';
import { ConfirmSheetHost } from './src/components/ui/ConfirmSheet';
import { showToast, ToastHost } from './src/components/ui/Toast';
import { useBackPress } from './src/hooks/useBackPress';
import { backAction } from './src/utils/backPress';
import { RiderHomeScreen } from './src/screens/RiderHomeScreen';
import { RiderEarningsScreen } from './src/screens/RiderEarningsScreen';
import { RiderAccountScreen } from './src/screens/RiderAccountScreen';
import { RiderLoginScreen } from './src/screens/RiderLoginScreen';
import { RiderRegistrationScreen } from './src/screens/RiderRegistrationScreen';
import { RiderApplicationStatusScreen } from './src/screens/RiderApplicationStatusScreen';
import { RiderApprovedScreen } from './src/screens/RiderApprovedScreen';
import { riderGate, type RiderVehicleType } from './src/utils/riderOnboarding';
import { StartupSplash } from './src/components/motion/StartupSplash';
import { StateView } from './src/components/ui/StateView';
import { holdNativeSplash } from './src/utils/nativeSplash';
import { appStyles } from './src/theme/appStyles';

holdNativeSplash();

const MainNavigator: React.FC = () => {
  const { isAuthenticated, isLoading, isReconnecting, reconnect, isMockSession, needsRegistration, profile } = useRiderAuth();
  const [isEditingApplication, setIsEditingApplication] = useState(false);
  const [wasWaiting, setWasWaiting] = useState(false);

  // New riders register, then wait for admin approval before reaching the rider app.
  const gate = riderGate({
    isAuthenticated,
    isMockSession,
    needsRegistration,
    isEditingApplication,
    verificationStatus: profile?.verificationStatus ?? null,
  });
  // A profile that is still loading also reads as "pending", so only a real answer counts.
  const isWaiting = gate === 'pending' && profile?.verificationStatus === 'pending';
  if (isWaiting && !wasWaiting) setWasWaiting(true);
  if (gate === 'login' && wasWaiting) setWasWaiting(false);

  if (isLoading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={styles.loadingText}>Opening Fleet24 Rider…</Text>
      </View>
    );
  }

  if (isReconnecting) {
    return (
      <View style={styles.reconnecting}>
        <StateView icon="cloud-offline-outline" title="Can’t connect" message="Check your internet. You are still signed in, and the app opens as soon as you are back online." actionLabel="Try again" onAction={() => void reconnect()} />
      </View>
    );
  }

  if (gate === 'login') {
    return <RiderLoginScreen />;
  }

  if (gate === 'register') {
    return (
      <RiderRegistrationScreen
        initial={
          isEditingApplication && profile
            ? {
                fullName: profile.fullName ?? '',
                vehicleType: profile.vehicleType as RiderVehicleType,
                vehicleNumber: profile.vehicleNumber ?? '',
                licenseNumber: profile.licenseNumber ?? '',
              }
            : undefined
        }
        onCancel={isEditingApplication ? () => setIsEditingApplication(false) : undefined}
        onSubmitted={() => setIsEditingApplication(false)}
      />
    );
  }

  if (gate === 'pending' || gate === 'rejected') {
    return <RiderApplicationStatusScreen onEditApplication={() => setIsEditingApplication(true)} />;
  }

  // Approved while the app was open: say so once, before Home.
  if (wasWaiting) return <RiderApprovedScreen onContinue={() => setWasWaiting(false)} />;

  return <RiderTabs />;
};

/** Room for the button at the bottom of Home, so a message never covers the next action. */
const HOME_ACTION_HEIGHT = 96;
const DELIVERY_ACTION_HEIGHT = 152;

function RiderTabs() {
  const { activeDelivery, newAssignment, dismissNewAssignment } = useRiderAuth();
  const [currentTab, setCurrentTab] = useState<RiderTab>('home');
  const insets = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const lastBackPress = useRef(0);
  const isDelivering = !!activeDelivery;

  useBackPress(() => {
    const now = Date.now();
    const action = backAction({ tab: currentTab, isDelivering, lastPress: lastBackPress.current, now });
    if (action === 'leave') return false;
    if (action === 'home') setCurrentTab('home');
    else {
      lastBackPress.current = now;
      showToast({ message: 'You have an active delivery. Press back again to leave the app.' });
    }
    return true;
  });

  // The buttons grow with the system text size, so the room for them does too.
  const actionHeight = (currentTab !== 'home' ? 0 : isDelivering ? DELIVERY_ACTION_HEIGHT : HOME_ACTION_HEIGHT) * Math.max(1, fontScale);

  return (
    <View style={styles.container}>
      <View style={styles.content}>
        <ScreenTransition screenKey={currentTab}>
          {currentTab === 'home' && <RiderHomeScreen onNavigateToTab={setCurrentTab} />}
          {currentTab === 'earnings' && <RiderEarningsScreen />}
          {currentTab === 'account' && <RiderAccountScreen />}
        </ScreenTransition>
      </View>
      {/* Home shows its own card; on the other tabs the order must not go unnoticed. */}
      {newAssignment && activeDelivery && currentTab !== 'home' && (
        <View style={[styles.newOrder, { top: insets.top }]}>
          <NewOrderCard
            delivery={activeDelivery}
            actionLabel="Show order"
            onAction={() => {
              dismissNewAssignment();
              setCurrentTab('home');
            }}
          />
        </View>
      )}
      <TabBar current={currentTab} onChange={setCurrentTab} bottomInset={insets.bottom} />
      <ToastHost bottom={insets.bottom + TAB_BAR_HEIGHT + actionHeight + spacing.md} />
    </View>
  );
}

function AppExperience({ fontsReady }: { fontsReady: boolean }) {
  const { isLoading, activeDelivery } = useRiderAuth();
  return (
    <View style={styles.container}>
      <MainNavigator />
      <ConfirmSheetHost />
      <StartupSplash ready={fontsReady && !isLoading} isUrgent={!!activeDelivery} />
    </View>
  );
}

export default function App() {
  const [fontsLoaded, fontError] = useFonts({
    InstrumentSerifItalic: require('./assets/fonts/InstrumentSerif-Italic.ttf'),
    StartupRegular: require('./assets/fonts/DMSans-400.ttf'),
    StartupBold: require('./assets/fonts/DMSans-800.ttf'),
    // Same typeface family as the customer app (see src/theme/appStyles.ts).
    HomeRegular: require('./assets/fonts/DMSans-400.ttf'),
    HomeMedium: require('./assets/fonts/DMSans-600.ttf'),
    HomeBold: require('./assets/fonts/DMSans-800.ttf'),
  });

  return (
    <SafeAreaProvider>
      {/* Dark clock and battery icons on the app's light background. */}
      <StatusBar style="dark" />
      <RiderAuthProvider>
        <AppExperience fontsReady={fontsLoaded || Boolean(fontError)} />
      </RiderAuthProvider>
    </SafeAreaProvider>
  );
}

const styles = appStyles({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    flex: 1,
  },
  newOrder: { position: 'absolute', left: 0, right: 0, zIndex: 10 },
  reconnecting: { flex: 1, backgroundColor: colors.background },
  loadingContainer: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
  },
  loadingText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textSecondary,
  },
});
