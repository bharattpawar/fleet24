import { useFonts } from 'expo-font';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useState } from 'react';
import {
  BackHandler,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  useWindowDimensions,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, spacing, borderRadius, minTouchTarget, shadows } from './src/theme/tokens';
import { RestaurantAuthProvider, useRestaurantAuth } from './src/context/RestaurantAuthContext';
import { ScreenTransition } from './src/components/motion/ScreenTransition';
import { RestaurantLoginScreen } from './src/screens/RestaurantLoginScreen';
import { RestaurantOrdersScreen } from './src/screens/RestaurantOrdersScreen';
import { RestaurantMenuScreen } from './src/screens/RestaurantMenuScreen';
import { RestaurantOutletsScreen } from './src/screens/RestaurantOutletsScreen';
import { RestaurantProfileScreen } from './src/screens/RestaurantProfileScreen';
import { RestaurantRegistrationScreen } from './src/screens/RestaurantRegistrationScreen';
import { RestaurantApplicationStatusScreen } from './src/screens/RestaurantApplicationStatusScreen';
import { restaurantGate } from './src/utils/restaurantOnboarding';
import { partnerWording } from './src/utils/partnerWording';
import { ConfirmSheetHost } from './src/components/ui/ConfirmSheet';
import { ToastHost } from './src/components/ui/Toast';
import { StartupSplash } from './src/components/motion/StartupSplash';
import { StateView } from './src/components/ui/StateView';
import { holdNativeSplash } from './src/utils/nativeSplash';
import { appStyles } from './src/theme/appStyles';

holdNativeSplash();

type IconName = keyof typeof Ionicons.glyphMap;
/** Toasts stay clear of the bottom tabs, whose labels grow with the text size setting. */
const TOAST_CLEARANCE = 80;
const TAB_LABEL_HEIGHT = 16;

type MainTab = 'orders' | 'menu' | 'outlets' | 'profile';

const MainNavigator: React.FC = () => {
  const { width } = useWindowDimensions();
  const isWide = width >= 1000;

  const { isAuthenticated, isLoading, isReconnecting, reconnect, applicationStatus, vertical } = useRestaurantAuth();
  const words = partnerWording(vertical);
  const [currentTab, setCurrentTab] = useState<MainTab>('orders');
  const [isEditingApplication, setIsEditingApplication] = useState(false);

  // Android back goes to the orders first, and leaves the app from there.
  useEffect(() => {
    if (currentTab === 'orders') return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      setCurrentTab('orders');
      return true;
    });
    return () => back.remove();
  }, [currentTab]);

  if (isLoading) {
    return (
      <View style={styles.loadingContainer}>
        <StatusBar style="light" />
        <View style={styles.loadingIconCircle}>
          <Ionicons name="storefront" size={32} color={colors.limeAccent} />
        </View>
        <ActivityIndicator size="large" color={colors.limeAccent} />
        <Text style={styles.loadingText}>Opening Fleet24</Text>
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

  // New restaurants register, then wait for admin approval before the kitchen opens.
  const gate = restaurantGate({ isAuthenticated, applicationStatus, isEditingApplication });

  if (gate === 'login') {
    return <RestaurantLoginScreen />;
  }

  if (gate === 'register') {
    return (
      <RestaurantRegistrationScreen
        onCancel={isEditingApplication ? () => setIsEditingApplication(false) : undefined}
        onSubmitted={() => setIsEditingApplication(false)}
      />
    );
  }

  if (gate !== 'app') {
    return <RestaurantApplicationStatusScreen onEditApplication={() => setIsEditingApplication(true)} />;
  }

  const navItems: Array<{ key: MainTab; label: string; icon: keyof typeof Ionicons.glyphMap; iconActive: keyof typeof Ionicons.glyphMap }> = [
    { key: 'orders', label: words.ordersTab, icon: words.ordersIcon as IconName, iconActive: words.ordersIconActive as IconName },
    { key: 'menu', label: words.itemsTab, icon: words.itemsIcon as IconName, iconActive: words.itemsIconActive as IconName },
    { key: 'outlets', label: 'Outlets', icon: 'storefront-outline', iconActive: 'storefront' },
    { key: 'profile', label: 'Profile', icon: 'person-outline', iconActive: 'person' },
  ];

  return (
    <SafeAreaView style={[styles.container, isWide && styles.railLayout]} edges={isWide ? ['top', 'left', 'right', 'bottom'] : ['top', 'left', 'right']}>
      {!isWide && <StatusBar style="light" />}
      {/* Desktop / Tablet Header Nav (Rendered on wide screens) */}
      {isWide && (
        <View style={styles.desktopNavBar}>
          <View style={styles.desktopNavInner}>
            <View style={styles.desktopBrandCol}>
              <View style={styles.desktopLogoBox}>
                <Ionicons name={words.ordersIconActive as IconName} size={18} color={colors.limeAccent} />
              </View>
              <View>
                <Text style={styles.desktopBrandTitle}>Fleet24</Text>
                <Text style={styles.desktopBrandSub}>{words.operations}</Text>
              </View>
            </View>

            {/* Desktop Tabs */}
            <View style={styles.desktopTabsRow}>
              {navItems.map((tab) => {
                const isActive = currentTab === tab.key;
                return (
                  <TouchableOpacity
                    key={tab.key}
                    style={[styles.desktopTabBtn, isActive && styles.desktopTabBtnActive]}
                    onPress={() => setCurrentTab(tab.key)}
                    activeOpacity={0.8}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: isActive }}
                  >
                    <Ionicons
                      name={isActive ? tab.iconActive : tab.icon}
                      size={18}
                      color={isActive ? colors.primary : colors.textPrimary}
                    />
                    <Text
                      style={[
                        styles.desktopTabLabel,
                        isActive && styles.desktopTabLabelActive,
                      ]}
                    >
                      {tab.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

          </View>
        </View>
      )}

      {/* Screen Body */}
      <View style={styles.content}>
        <ScreenTransition screenKey={currentTab}>
        {currentTab === 'orders' && (
          <RestaurantOrdersScreen onNavigateToOutlets={() => setCurrentTab('outlets')} />
        )}
        {currentTab === 'menu' && (
          <RestaurantMenuScreen onNavigateToOutlets={() => setCurrentTab('outlets')} />
        )}
        {currentTab === 'outlets' && (
          <RestaurantOutletsScreen onOutletSelected={() => setCurrentTab('orders')} />
        )}
        {currentTab === 'profile' && (
          <RestaurantProfileScreen onNavigateToOutlets={() => setCurrentTab('outlets')} />
        )}
        </ScreenTransition>
      </View>

      {/* Mobile Bottom Navigation Bar (Rendered on screens < 768px) */}
      {!isWide && (
        <SafeAreaView edges={['bottom']} style={styles.bottomNavArea}>
        <View style={styles.bottomNav}>
          {navItems.map((tab) => {
            const isActive = currentTab === tab.key;
            return (
              <TouchableOpacity
                key={tab.key}
                style={styles.navItem}
                onPress={() => setCurrentTab(tab.key)}
                activeOpacity={0.7}
                accessibilityRole="tab"
                accessibilityState={{ selected: isActive }}
              >
                {/* Android draws a background added later without its round corners, so the chosen tab gets a new view. */}
                <View key={isActive ? 'on' : 'off'} style={[styles.navIconContainer, isActive && styles.navIconActive]}>
                  <Ionicons
                    name={isActive ? tab.iconActive : tab.icon}
                    size={20}
                    color={isActive ? colors.primary : colors.textSecondary}
                  />
                </View>
                <Text
                  maxFontSizeMultiplier={1.3}
                  numberOfLines={1}
                  style={[
                    styles.navLabel,
                    isActive ? styles.navLabelActive : null,
                  ]}
                >
                  {tab.key === 'menu' ? words.itemsTabShort : tab.label}
                </Text>
                {isActive && <View style={styles.navIndicator} />}
              </TouchableOpacity>
            );
          })}
        </View>
        </SafeAreaView>
      )}
    </SafeAreaView>
  );
};

function AppExperience({ fontsReady }: { fontsReady: boolean }) {
  const { isLoading } = useRestaurantAuth();
  const { bottom } = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const labelGrowth = TAB_LABEL_HEIGHT * Math.max(0, fontScale - 1);
  return (
    <View style={styles.container}>
      <MainNavigator />
      <ToastHost bottom={bottom + TOAST_CLEARANCE + labelGrowth} />
      <ConfirmSheetHost />
      <StartupSplash ready={fontsReady && !isLoading} />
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
      {/* Dark icons on light screens; the dark-topped kitchen shell overrides this. */}
      <StatusBar style="dark" />
      <RestaurantAuthProvider>
        <AppExperience fontsReady={fontsLoaded || Boolean(fontError)} />
      </RestaurantAuthProvider>
    </SafeAreaProvider>
  );
}

const styles = appStyles({
  container: {
    flex: 1,
    backgroundColor: colors.surfaceDark,
  },
  content: {
    flex: 1,
    backgroundColor: colors.background,
  },
  reconnecting: { flex: 1, backgroundColor: colors.background },
  loadingContainer: {
    flex: 1,
    backgroundColor: colors.surfaceDark,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
  },
  loadingIconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.lg,
    borderWidth: 2,
    borderColor: colors.limeAccent,
  },
  loadingText: {
    color: colors.limeAccent,
    marginTop: spacing.md,
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  railLayout: { flexDirection: 'row', backgroundColor: colors.surface },
  desktopNavBar: { width: 190, padding: 12, borderRightWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  desktopNavInner: { gap: 36, paddingTop: 18 },
  desktopBrandCol: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  desktopLogoBox: { backgroundColor: colors.primary, width: 34, height: 34, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  desktopBrandTitle: { color: colors.textPrimary, fontSize: 22, fontWeight: '900' },
  desktopBrandSub: { color: colors.textSecondary, fontSize: 12 },
  desktopTabsRow: { gap: 6 },
  desktopTabBtn: { flexDirection: 'row', gap: 10, alignItems: 'center', minHeight: 46, borderRadius: 8, paddingHorizontal: 10 },
  desktopTabBtnActive: { backgroundColor: colors.surfaceGreen },
  desktopTabLabel: { color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
  desktopTabLabelActive: { color: colors.primary, fontWeight: '800' },
  bottomNavArea: { backgroundColor: colors.surface },
  bottomNav: {
    flexDirection: 'row',
    minHeight: 62,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingBottom: Platform.OS === 'web' ? 10 : 6,
    paddingTop: 6,
    ...shadows.card,
  },
  navIndicator: {
    width: 40,
    height: 3,
    borderRadius: 2,
    backgroundColor: colors.primary,
    position: 'absolute',
    bottom: -4,
  },
  navItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: minTouchTarget,
  },
  navIconContainer: {
    paddingHorizontal: 12,
    paddingVertical: 2,
    borderRadius: borderRadius.full,
  },
  navIconActive: {
    backgroundColor: colors.surfaceGreen,
  },
  navLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
    marginTop: 2,
  },
  navLabelActive: {
    color: colors.primary,
    fontWeight: '800',
  },
});
