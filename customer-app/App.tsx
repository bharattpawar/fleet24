import { useFonts } from 'expo-font';
import React, { useRef, useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  Modal,
  Alert,
  Platform,
  useWindowDimensions,
} from 'react-native';

// Polyfill Alert.alert on Web for cross-platform prompt/confirm consistency
if (Platform.OS === 'web' && typeof window !== 'undefined') {
  Alert.alert = ((
    title?: string | null,
    message?: string | null,
    buttons?: Array<{ text?: string; onPress?: () => void; style?: string }>,
  ) => {
    const text = [title, message].filter(Boolean).join('\n\n');
    if (buttons && buttons.length > 1) {
      const confirmBtn = buttons.find((b) => b.style !== 'cancel') || buttons[1];
      const cancelBtn = buttons.find((b) => b.style === 'cancel') || buttons[0];
      const confirmed = window.confirm(text);
      if (confirmed) {
        confirmBtn?.onPress?.();
      } else {
        cancelBtn?.onPress?.();
      }
    } else {
      window.alert(text);
      buttons?.[0]?.onPress?.();
    }
  }) as any;
}
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { AuthProvider, useAuth } from './src/context/AuthContext';
import { EatListProvider } from './src/context/EatListContext';
import { EatListScreen } from './src/screens/EatListScreen';
import { StartupSplash } from './src/components/motion/StartupSplash';
import { ScreenEmptyState } from './src/components/ScreenEmptyState';
import { select } from './src/utils/haptics';
import { holdNativeSplash } from './src/utils/nativeSplash';
import { CartProvider, useCart } from './src/context/CartContext';
import { DeliveryLocationProvider, useDeliveryLocation } from './src/context/DeliveryLocationContext';
import { colors } from './src/theme/tokens';
import { home } from './src/theme/homeTheme';
import { OutletSummary } from './src/components/RestaurantCard';

// Screens
import { HomeScreen, type SearchEntry } from './src/screens/HomeScreen';
import { SearchScreen } from './src/screens/SearchScreen';
import { RestaurantDetailScreen } from './src/screens/RestaurantDetailScreen';
import { CartScreen } from './src/screens/CartScreen';
import { OrdersScreen } from './src/screens/OrdersScreen';
import { ProfileScreen } from './src/screens/ProfileScreen';
import { AuthModalScreen } from './src/screens/AuthModalScreen';
import { DeliveryTrackingScreen } from './src/screens/DeliveryTrackingScreen';
import { SectionProvider } from './src/context/SectionContext';
import { sectionOf, withSection, type Section } from './src/api/section';
import { apiRequest } from './src/api/client';
import type { NotificationTarget } from './src/services/notificationLink';
import { useNotificationTap } from './src/hooks/useNotificationTap';
import { FavoritesProvider } from './src/hooks/useFavorites';
import { useHomeVertical } from './src/hooks/useHomeVertical';
import { VerticalSwitch } from './src/components/home/VerticalSwitch';
import { ActiveProvider, LayerStack, coveredProps, type Layer } from './src/navigation/LayerStack';
import { useAndroidBack } from './src/hooks/useAndroidBack';
import { ScreenTransition } from './src/components/motion/ScreenTransition';
import { TwoCartsContext } from './src/components/CartSummaryBar';
import { ConfirmSheetHost } from './src/components/ui/ConfirmSheet';
import { showToast, ToastHost } from './src/components/ui/Toast';

holdNativeSplash();

/** Tab bar plus cart bar, so a toast covers neither. */
const TAB_BAR_HEIGHT = 64;
const CART_BAR_SPACE = 84;
/** Height of the two text lines in the cart bar: it grows by this much per step of text size. */
const CART_BAR_TEXT = 41;

type Tab = 'home' | 'eatlist' | 'orders' | 'profile';

/** From bottom to top. */
const LAYER_ORDER = ['search', 'outlet', 'cart', 'tracking'] as const;
const NO_LAYERS = { search: false, outlet: false, cart: false, tracking: false };
/** A second back press within this time closes the app. */
const EXIT_WINDOW = 2000;

const tabs: {
  id: 'home' | 'eatlist' | 'orders' | 'cart';
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  activeIcon: keyof typeof Ionicons.glyphMap;
}[] = [
  { id: 'home', label: 'Food', icon: 'fast-food-outline', activeIcon: 'fast-food' },
  { id: 'eatlist', label: 'Eat List', icon: 'bookmark-outline', activeIcon: 'bookmark' },
  { id: 'orders', label: 'Orders', icon: 'receipt-outline', activeIcon: 'receipt' },
  { id: 'cart', label: 'Cart', icon: 'cart-outline', activeIcon: 'cart' },
];

/** The first tab while the Grocery section is chosen. */
const groceryTab: (typeof tabs)[number] = { id: 'home', label: 'Grocery', icon: 'basket-outline', activeIcon: 'basket' };

function MainApp({ fontsReady }: { fontsReady: boolean }) {
  const { isLoading: isAuthLoading, isReconnecting, reconnect, user } = useAuth();
  const carts = { food: useCart('food').cart, grocery: useCart('grocery').cart };
  const { vertical, chooseVertical, isReady: isVerticalReady } = useHomeVertical();
  const [activeTab, setActiveTab] = useState<Tab>('home');
  const [navigationRequest, setNavigationRequest] = useState<{action: 'favourites' | 'food'; sequence: number}>();
  // The layers over the tabs. What a layer shows is kept while it closes; `openLayers` says what is open.
  const [openLayers, setOpenLayers] = useState(NO_LAYERS);
  const [searchView, setSearchView] = useState<(SearchEntry & { section: Section }) | null>(null);
  const [outletView, setOutletView] = useState<{ outlet: OutletSummary; dishId?: string } | null>(null);
  // Usually the active section's cart; a restaurant opened from Eat List always shows the food cart.
  const [cartVertical, setCartVertical] = useState<Section>('food');
  const [trackingOrderId, setTrackingOrderId] = useState<string | null>(null);
  const [isAuthModalVisible, setIsAuthModalVisible] = useState(false);
  // Veg mode is shared by Home and restaurant menus for the whole session.
  const [vegMode, setVegMode] = useState(false);
  const insets = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();

  const setLayer = (layer: keyof typeof NO_LAYERS, open: boolean) => setOpenLayers((current) => ({ ...current, [layer]: open }));
  const openOutlet = (outlet: OutletSummary, dishId?: string) => {
    setOutletView({ outlet, dishId });
    setLayer('outlet', true);
  };
  const openSearch = (entry: SearchEntry) => {
    setSearchView({ ...entry, section: vertical });
    setLayer('search', true);
  };
  const openCart = (next: Section) => {
    setCartVertical(next);
    setLayer('cart', true);
  };
  const openTracking = (orderId: string) => {
    setTrackingOrderId(orderId);
    setLayer('tracking', true);
  };
  const requireAuth = () => setIsAuthModalVisible(true);

  /** Shows a tab, closing whatever is open over it. */
  const handleTabChange = (tab: Tab) => {
    setOpenLayers(NO_LAYERS);
    setActiveTab(tab);
  };

  const exploreFood = () => {
    chooseVertical('food');
    handleTabChange('home');
  };

  const { location } = useDeliveryLocation();
  /** Looks for the shop near the delivery address first, which also gives its distance and time. */
  const openOutletById = async (outletId: string) => {
    const near = location?.latitude && location.longitude
      ? `?latitude=${encodeURIComponent(location.latitude)}&longitude=${encodeURIComponent(location.longitude)}` : '';
    try {
      for (const query of near ? [near, ''] : ['']) {
        const lists = await Promise.all((['food', 'grocery'] as const).map((section) => apiRequest<OutletSummary[]>(withSection(`/public/outlets${query}`, section))));
        const outlet = lists.flat().find(({ id }) => id === outletId);
        if (outlet) { openOutlet(outlet); return; }
      }
      showToast({ message: 'This place is not on Fleet24 right now.' });
    } catch {
      showToast({ message: 'The page did not open. Check your internet and try again.' });
    }
  };
  useNotificationTap(!isAuthLoading && isVerticalReady, (target: NotificationTarget) => {
    if (target.page === 'orders') { handleTabChange('orders'); return; }
    if (target.page === 'home' || target.page === 'grocery') chooseVertical(target.page === 'grocery' ? 'grocery' : 'food');
    handleTabChange('home');
    if (target.page === 'outlet') void openOutletById(target.outletId);
  });

  const exitPressedAt = useRef(0);
  useAndroidBack(() => {
    const top = LAYER_ORDER.findLast((layer) => openLayers[layer]);
    if (top) { setLayer(top, false); return true; }
    if (activeTab !== 'home') { setActiveTab('home'); return true; }
    if (Date.now() - exitPressedAt.current < EXIT_WINDOW) return false;
    exitPressedAt.current = Date.now();
    showToast({ message: 'Press back again to exit', stay: EXIT_WINDOW });
    return true;
  }, { shell: true });

  const layers: Layer[] = [
    {
      id: 'search',
      open: openLayers.search,
      from: 'fade',
      render: () => searchView && (
        <SectionProvider key={searchView.section} section={searchView.section}>
          <View style={[styles.body, { paddingBottom: insets.bottom }]}>
            <SearchScreen
              coordinates={searchView.coordinates}
              hints={searchView.hints}
              categories={searchView.categories}
              vegMode={vegMode && searchView.section === 'food'}
              onToggleVeg={() => setVegMode(v => !v)}
              onBack={() => setLayer('search', false)}
              onSelectOutlet={openOutlet}
              onViewCart={() => openCart(searchView.section)}
              onRequireAuth={requireAuth}
            />
          </View>
        </SectionProvider>
      ),
    },
    {
      id: 'outlet',
      open: openLayers.outlet,
      from: 'right',
      render: () => outletView && (
        <SectionProvider section={sectionOf(outletView.outlet)}>
          <View style={[styles.body, { paddingBottom: insets.bottom }]}>
            <RestaurantDetailScreen
              key={outletView.outlet.id}
              featuredDishId={outletView.dishId}
              outlet={outletView.outlet}
              onBack={() => setLayer('outlet', false)}
              onViewCart={() => openCart(sectionOf(outletView.outlet))}
              onRequireAuth={requireAuth}
              vegOnly={vegMode && sectionOf(outletView.outlet) === 'food'}
              onToggleVegOnly={() => setVegMode(v => !v)}
            />
          </View>
        </SectionProvider>
      ),
    },
    {
      id: 'cart',
      open: openLayers.cart,
      from: 'bottom',
      render: () => (
        <SectionProvider key={cartVertical} section={cartVertical}>
          <CartScreen
            onBack={() => setLayer('cart', false)}
            onRequireAuth={requireAuth}
            onViewOrders={() => handleTabChange('orders')}
            onTrackOrder={openTracking}
            onBackToHome={() => handleTabChange('home')}
          />
        </SectionProvider>
      ),
    },
    {
      id: 'tracking',
      open: openLayers.tracking,
      from: 'right',
      render: () => trackingOrderId && (
        <DeliveryTrackingScreen
          key={trackingOrderId}
          onViewOrders={() => handleTabChange('orders')}
          orderId={trackingOrderId}
          onBack={() => setLayer('tracking', false)}
        />
      ),
    },
  ];
  const isLayerOpen = layers.some((layer) => layer.open);

  const onHome = activeTab === 'home';
  const cartCount = carts[vertical]?.itemCount ?? 0;

  return (
    <TwoCartsContext.Provider value={!!carts.food?.items.length && !!carts.grocery?.items.length}>
    <EatListProvider authVisible={isAuthModalVisible} onRequireAuth={requireAuth} onOpenList={() => handleTabChange('eatlist')}>
    <View style={styles.container}>
      <StatusBar style={onHome && !isLayerOpen ? 'light' : 'dark'} />
      <LayerStack layers={layers}>
        <SafeAreaView edges={['top', 'left', 'right']} style={[styles.container, onHome && styles.homeTop]}>
          {onHome && <VerticalSwitch value={vertical} onChange={chooseVertical} />}

          <ScreenTransition screenKey={onHome ? `home-${vertical}` : activeTab}>
            {/* Home stays mounted under the other tabs, so it keeps its place. */}
            <View style={[styles.body, !onHome && styles.hiddenHome]} {...coveredProps(!onHome)}>
              <ActiveProvider active={onHome}>
                <SectionProvider key={vertical} section={vertical}>
                  <HomeScreen
                    navigationRequest={navigationRequest}
                    onSelectOutlet={openOutlet}
                    onViewCart={() => openCart(vertical)}
                    onRequireAuth={requireAuth}
                    onOpenProfile={() => handleTabChange('profile')}
                    onOpenOrders={() => handleTabChange('orders')}
                    onOpenSearch={openSearch}
                    vegMode={vegMode && vertical === 'food'}
                    onToggleVeg={() => setVegMode(v => !v)}
                  />
                </SectionProvider>
              </ActiveProvider>
            </View>
            {!onHome && (
              <View style={styles.tabScreen}>
                {activeTab === 'eatlist' && <EatListScreen key={user?.id || 'guest'} onRequireAuth={requireAuth} onExploreFood={exploreFood} onSelectOutlet={openOutlet} />}
                {activeTab === 'orders' && <OrdersScreen onRequireAuth={requireAuth} onExploreFood={exploreFood} onTrackOrder={openTracking} />}
                {activeTab === 'profile' && (
                  <ProfileScreen
                    onRequireAuth={requireAuth}
                    onOpenOrders={() => handleTabChange('orders')}
                    onOpenEatList={() => handleTabChange('eatlist')}
                    onOpenFavourites={() => {
                      exploreFood();
                      setNavigationRequest({ action: 'favourites', sequence: Date.now() });
                    }}
                  />
                )}
              </View>
            )}
          </ScreenTransition>

          <View style={[styles.bottomNavBar, { paddingBottom: Math.max(insets.bottom, 6) }]} accessibilityRole="tablist" accessibilityLabel="Main navigation">
            {tabs.map(tab => (tab.id === 'home' && vertical === 'grocery' ? groceryTab : tab)).map(({ id, label, icon, activeIcon }) => {
              const selected = activeTab === id;
              return (
                <TouchableOpacity
                  key={id}
                  style={styles.navTab}
                  onPress={() => {
                    select();
                    if (id === 'cart') openCart(vertical);
                    // Home's own tab, pressed while on Home, clears its filters and goes to the top.
                    else if (id === 'home' && onHome) setNavigationRequest({ action: 'food', sequence: Date.now() });
                    else handleTabChange(id);
                  }}
                  accessibilityRole="tab"
                  accessibilityLabel={label}
                  accessibilityState={{ selected }}
                  aria-selected={selected}
                  activeOpacity={0.7}
                >
                  {/* Android draws a background added later without its round corners, so the chosen tab gets a new view. */}
                  <View key={selected ? 'on' : 'off'} style={[styles.navIcon, selected && styles.navIconActive]}>
                    <Ionicons name={selected ? activeIcon : icon} size={23} color={selected ? home.accent : colors.textSecondary} />
                    {id === 'cart' && cartCount > 0 && <View style={styles.cartCount}><Text style={styles.cartCountText}>{Math.min(cartCount, 99)}</Text></View>}
                  </View>
                  <Text style={[styles.navLabel, selected && styles.navLabelActive]} maxFontSizeMultiplier={1.5} numberOfLines={1}>{label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </SafeAreaView>
      </LayerStack>

      {/* Auth Modal Overlay */}
      <Modal
        visible={isAuthModalVisible}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setIsAuthModalVisible(false)}
      >
        <StatusBar style="dark" />
        {/* Android draws this sheet full screen, under the status bar and camera. */}
        <View style={[styles.authSheet, Platform.OS === 'android' && { paddingTop: insets.top }]}>
          <AuthModalScreen
            onClose={() => setIsAuthModalVisible(false)}
            onSuccess={() => setIsAuthModalVisible(false)}
          />
        </View>
      </Modal>
      <ToastHost bottom={insets.bottom + CART_BAR_SPACE + Math.max(0, fontScale - 1) * CART_BAR_TEXT + (isLayerOpen ? 0 : TAB_BAR_HEIGHT)} />
      <ConfirmSheetHost />
      {isReconnecting && (
        <View style={styles.reconnecting}>
          <StatusBar style="dark" />
          <ScreenEmptyState icon="cloud-offline-outline" title="Can’t connect" subtitle="Check your internet. You are still signed in, and Fleet24 opens as soon as you are back online." action="Try again" onPress={() => void reconnect()} />
        </View>
      )}
      <StartupSplash ready={fontsReady && !isAuthLoading && isVerticalReady} />
    </View>
    </EatListProvider>
    </TwoCartsContext.Provider>
  );
}

export default function App() {
  const [fontsLoaded, fontError] = useFonts({
    HomeRegular: require('./assets/fonts/DMSans-400.ttf'),
    HomeMedium: require('./assets/fonts/DMSans-600.ttf'),
    HomeBold: require('./assets/fonts/DMSans-800.ttf'),
  });
  return (
    <SafeAreaProvider style={{ backgroundColor: '#FFFFFF' }}>
      <AuthProvider>
        <CartProvider>
          <CartProvider section="grocery">
            <DeliveryLocationProvider>
              <FavoritesProvider>
                <MainApp fontsReady={fontsLoaded || Boolean(fontError)} />
              </FavoritesProvider>
            </DeliveryLocationProvider>
          </CartProvider>
        </CartProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
    width: '100%',
  },
  body: {
    flex: 1,
  },
  hiddenHome: { opacity: 0 },
  tabScreen: { ...StyleSheet.absoluteFill, backgroundColor: colors.background },
  reconnecting: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, zIndex: 50, elevation: 50, backgroundColor: colors.background },
  authSheet: { flex: 1, backgroundColor: colors.background },
  homeTop: { backgroundColor: home.headerTop, paddingTop: Platform.OS === 'web' ? 8 : 0 },
  bottomNavBar: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    boxShadow: '0px -2px 10px rgba(25, 59, 44, 0.06)',
  },
  navTab: {
    flex: 1,
    minHeight: 64,
    paddingTop: 7,
    paddingBottom: 5,
    gap: 3,
    alignItems: 'center',
    justifyContent: 'flex-start',
  },
  navIcon: { minWidth: 52, height: 30, alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
  navIconActive: { backgroundColor: colors.surfaceGreen },
  cartCount: { position: 'absolute', right: 1, top: -2, minWidth: 16, height: 16, paddingHorizontal: 3, borderRadius: 8, backgroundColor: colors.primary, borderWidth: 1, borderColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  cartCountText: { color: '#FFFFFF', fontSize: 9, lineHeight: 12, fontFamily: 'HomeBold' },
  navLabel: { fontSize: 11, fontFamily: 'HomeMedium', fontWeight: '600', color: colors.textSecondary },
  navLabelActive: { color: home.accent, fontFamily: 'HomeBold', fontWeight: '800' },
});
