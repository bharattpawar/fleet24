import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const mockBack: { press: (() => boolean) | null } = { press: null };
const mockToasts: string[] = [];
const mockHomeMounts = { count: 0 };
const mockCarts: Record<string, any> = { food: null, grocery: null };
jest.mock('react-native', () => ({
  ...jest.requireActual('./test/react-native-mock.js'),
  Platform: { OS: 'android', select: (options: any) => options.android ?? options.default },
  useWindowDimensions: () => ({ width: 360, height: 800, fontScale: 1 }),
  BackHandler: {
    addEventListener: (_: string, handler: () => boolean) => {
      mockBack.press = handler;
      return { remove: () => { mockBack.press = null; } };
    },
  },
}));
jest.mock('expo-font', () => ({ useFonts: () => [true, null] }));
jest.mock('./assets/fonts/DMSans-400.ttf', () => 1, { virtual: true });
jest.mock('./assets/fonts/DMSans-600.ttf', () => 1, { virtual: true });
jest.mock('./assets/fonts/DMSans-800.ttf', () => 1, { virtual: true });
jest.mock('expo-status-bar', () => ({ StatusBar: 'StatusBar' }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaProvider: ({ children }: any) => children,
  SafeAreaView: 'SafeAreaView',
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('./src/context/AuthContext', () => ({ AuthProvider: ({ children }: any) => children, useAuth: () => ({ isLoading: false, user: null }) }));
jest.mock('./src/context/EatListContext', () => ({ EatListProvider: ({ children }: any) => children }));
jest.mock('./src/context/DeliveryLocationContext', () => ({ DeliveryLocationProvider: ({ children }: any) => children }));
jest.mock('./src/context/CartContext', () => ({ CartProvider: ({ children }: any) => children, useCart: (section: string) => ({ cart: mockCarts[section] }) }));
jest.mock('./src/components/CartSummaryBar', () => ({ TwoCartsContext: jest.requireActual('react').createContext(false) }));
jest.mock('./src/components/motion/StartupSplash', () => ({ StartupSplash: () => null }));
jest.mock('./src/components/ui/ConfirmSheet', () => ({ ConfirmSheetHost: () => null }));
jest.mock('./src/components/ui/Toast', () => ({ ToastHost: () => null, showToast: ({ message }: any) => mockToasts.push(message) }));
jest.mock('./src/hooks/useFavorites', () => ({ FavoritesProvider: ({ children }: any) => children }));
jest.mock('./src/hooks/useHomeVertical', () => ({
  useHomeVertical: () => {
    const [vertical, chooseVertical] = jest.requireActual('react').useState('food');
    return { vertical, chooseVertical, isReady: true };
  },
}));
/** Stand-ins that show which section a screen was given and expose its callbacks. */
function mockScreen(name: string) {
  return function Stub(props: any) {
    const react = jest.requireActual('react');
    const section = jest.requireActual('./src/context/SectionContext').useSection();
    react.useEffect(() => { if (name === 'Home') mockHomeMounts.count += 1; }, []);
    return react.createElement(name, { ...props, section });
  };
}
jest.mock('./src/screens/HomeScreen', () => ({ HomeScreen: mockScreen('Home') }));
jest.mock('./src/screens/SearchScreen', () => ({ SearchScreen: mockScreen('Search') }));
jest.mock('./src/screens/RestaurantDetailScreen', () => ({ RestaurantDetailScreen: mockScreen('Outlet') }));
jest.mock('./src/screens/CartScreen', () => ({ CartScreen: mockScreen('Cart') }));
jest.mock('./src/screens/OrdersScreen', () => ({ OrdersScreen: mockScreen('Orders') }));
jest.mock('./src/screens/ProfileScreen', () => ({ ProfileScreen: mockScreen('Profile') }));
jest.mock('./src/screens/EatListScreen', () => ({ EatListScreen: mockScreen('EatList') }));
jest.mock('./src/screens/AuthModalScreen', () => ({ AuthModalScreen: mockScreen('Auth') }));
jest.mock('./src/screens/DeliveryTrackingScreen', () => ({ DeliveryTrackingScreen: mockScreen('Tracking') }));

import App from './App';

const SCREENS = ['Home', 'Search', 'Orders', 'EatList', 'Profile', 'Outlet', 'Cart', 'Tracking'];
let renderer: TestRenderer.ReactTestRenderer;
const screens = () => SCREENS.filter((name) => renderer.root.findAllByType(name as any).length > 0);
const screen = (name: string) => renderer.root.findByType(name as any).props;
const tap = (label: string) => act(() => renderer.root.findAllByProps({ accessibilityLabel: label })[0].props.onPress());
const back = () => { let handled = false; act(() => { handled = !!mockBack.press?.(); }); return handled; };
const food = { id: 'outlet-1', vertical: 'food' };
const shop = { id: 'shop-1', vertical: 'grocery' };

beforeEach(async () => {
  mockToasts.length = 0;
  mockHomeMounts.count = 0;
  await act(async () => { renderer = TestRenderer.create(<App />); });
});
afterEach(() => { jest.restoreAllMocks(); act(() => renderer.unmount()); });

it('goes back through tracking, cart and restaurant to the same Home', () => {
  act(() => screen('Home').onSelectOutlet(food));
  act(() => screen('Outlet').onViewCart());
  act(() => screen('Cart').onTrackOrder('order-1'));
  expect(screens()).toEqual(['Home', 'Outlet', 'Cart', 'Tracking']);
  back();
  expect(screens()).toEqual(['Home', 'Outlet', 'Cart']);
  back();
  back();
  expect(screens()).toEqual(['Home']);
  expect(mockHomeMounts.count).toBe(1);
});

it('opens tracking over Orders and comes back to Orders, then Home', () => {
  tap('Reorder');
  act(() => screen('Orders').onTrackOrder('order-1'));
  back();
  expect(screens()).toEqual(['Home', 'Orders']);
  back();
  expect(screens()).toEqual(['Home']);
  expect(mockHomeMounts.count).toBe(1);
});

it('asks before closing the app, and forgets the question after two seconds', () => {
  const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
  expect(back()).toBe(true);
  expect(mockToasts).toEqual(['Press back again to exit']);
  now.mockReturnValue(1_002_500);
  expect(back()).toBe(true);
  now.mockReturnValue(1_003_000);
  expect(back()).toBe(false);
});

it('gives each layer the section of what opened it', () => {
  tap('Grocery section');
  act(() => screen('Home').onSelectOutlet(shop));
  act(() => screen('Outlet').onViewCart());
  expect([screen('Outlet').section, screen('Cart').section]).toEqual(['grocery', 'grocery']);
  back();
  back();
  // The Eat List only holds food, whatever Home shows.
  tap('Eat List');
  act(() => screen('EatList').onSelectOutlet(food));
  act(() => screen('Outlet').onViewCart());
  expect([screen('Home').section, screen('Outlet').section, screen('Cart').section]).toEqual(['grocery', 'food', 'food']);
});

it('search stays under what was opened from it, in its own section', () => {
  tap('Grocery section');
  act(() => screen('Home').onOpenSearch({ coordinates: '', hints: [], categories: [] }));
  act(() => screen('Search').onSelectOutlet(shop, 'rice'));
  expect(screens()).toEqual(['Home', 'Search', 'Outlet']);
  expect([screen('Search').section, screen('Outlet').featuredDishId]).toEqual(['grocery', 'rice']);
  back();
  act(() => screen('Search').onViewCart());
  expect(screen('Cart').section).toBe('grocery');
  back();
  back();
  expect(screens()).toEqual(['Home']);
});

it('shows Orders, with nothing over it, when the cart asks for them', () => {
  act(() => screen('Home').onSelectOutlet(food));
  act(() => screen('Outlet').onViewCart());
  act(() => screen('Cart').onViewOrders());
  expect(screens()).toEqual(['Home', 'Orders']);
});

it('only the Food tab pressed on Home resets Home', () => {
  tap('Reorder');
  tap('Food');
  expect(screen('Home').navigationRequest).toBeUndefined();
  tap('Food');
  expect(screen('Home').navigationRequest.action).toBe('food');
});
