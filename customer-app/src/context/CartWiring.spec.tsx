import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

/**
 * React-level wiring tests for the customer cart. They render the REAL CartProvider, the real menu
 * card (ADD button + quantity stepper) through the real useMenuCartActions hook, the real cart bar,
 * the guest-sync banner and the checkout pre-flight, against an in-memory fake of the cart API that
 * can delay, fail, or "drop the connection" (applied or not) on any call.
 *
 * What this does NOT cover: CartScreen itself (it is not rendered; it only calls
 * confirmCartForCheckout, which is exercised here), real network behaviour, or a real device.
 */
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('react-native', () => ({
  ...jest.requireActual('../../test/animated-mock.js'),
  View: 'View',
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  ScrollView: 'ScrollView',
  ActivityIndicator: 'ActivityIndicator',
  TextInput: 'TextInput',
  AppState: { addEventListener: () => ({ remove: () => undefined }) },
  Alert: { alert: jest.fn() },
  Platform: { OS: 'ios', select: (o: any) => o.ios ?? o.default },
  StyleSheet: { create: (styles: any) => styles },
}));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('../components/ExplorePhoto', () => ({ ExplorePhoto: 'ExplorePhoto' }));
jest.mock('../components/VegBadge', () => ({ VegBadge: 'VegBadge' }));
jest.mock('../components/eat-list/SaveDishButton', () => ({ SaveDishButton: 'SaveDishButton' }));
jest.mock('../api/mockData', () => ({ USE_MOCK_DATA: false, MOCK_CART: null, MOCK_MENUS: {}, DEFAULT_MOCK_MENU: [], MOCK_ADDRESSES: [], MOCK_ORDERS: [] }));
// CartScreen's surroundings (its own checkout logic is the real code under test).
const mockAddress = { id: 'addr-1', label: 'Home', addressLine1: 'Flat 1', city: 'Greater Noida', postalCode: '201310', isServiceable: true };
jest.mock('./DeliveryLocationContext', () => ({
  useServiceAreas: () => 'Greater Noida',
  useDeliveryLocation: () => ({ addresses: [mockAddress], selectedAddress: mockAddress, isLoading: false, selectAddress: () => undefined }),
}));
jest.mock('../components/home/HomeImage', () => ({ HomeImage: 'HomeImage' }));
jest.mock('../components/ScreenHeader', () => ({ ScreenHeader: 'ScreenHeader' }));
jest.mock('../components/ScreenEmptyState', () => ({ ScreenEmptyState: 'ScreenEmptyState' }));
jest.mock('../components/Button', () => ({ Button: 'Button' }));
jest.mock('../components/AddressSelectionModal', () => ({ AddressSelectionModal: 'AddressSelectionModal' }));
jest.mock('../components/OrderConfirmationModal', () => ({ OrderConfirmationModal: 'OrderConfirmationModal' }));
jest.mock('../components/PaymentConflictModal', () => ({ PaymentConflictModal: 'PaymentConflictModal' }));
jest.mock('../components/CouponSection', () => ({ CouponSection: 'CouponSection' }));
jest.mock('expo-web-browser', () => ({ maybeCompleteAuthSession: () => undefined, openAuthSessionAsync: async () => ({ type: 'cancel' }) }));
jest.mock('expo-linking', () => ({ createURL: () => 'fleet24://payment-callback', parse: () => ({ queryParams: {} }) }));

// Guest cart storage (SecureStore on native).
const mockStore = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  getItemAsync: async (key: string) => mockStore.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => void mockStore.set(key, value),
  deleteItemAsync: async (key: string) => void mockStore.delete(key),
}));

const mockAuth = { isAuthenticated: true, user: { id: 'acct-a' } };
jest.mock('./AuthContext', () => ({ useAuth: () => mockAuth }));

// ---------------------------------------------------------------------------------------------
// Fake cart API
// ---------------------------------------------------------------------------------------------
type Fault =
  | { kind: 'delay'; gate: Promise<void> }
  | { kind: 'fail'; status: number; message: string }
  | { kind: 'drop-after-apply' }
  | { kind: 'drop-before-apply' };

const mockServer = {
  outletId: 'outlet-1' as string,
  activeOrder: null as object | null,
  items: [] as Array<{ id: string; menuItemId: string; quantity: number }>,
  unavailable: new Set<string>(),
  calls: [] as string[],
  inFlight: 0,
  maxInFlight: 0,
  faults: new Map<string, Fault[]>(),
  applied: new Set<string>(),
  voided: new Set<string>(),
  sentIds: [] as string[],
  nextId: 1,
  reset() {
    this.applied = new Set();
    this.voided = new Set();
    this.sentIds = [];
    this.outletId = 'outlet-1';
    this.activeOrder = null;
    this.items = [];
    this.grocery = { outletId: '', items: [] };
    this.knowsSections = true;
    this.unavailable = new Set();
    this.calls = [];
    this.inFlight = 0;
    this.maxInFlight = 0;
    this.faults = new Map();
    this.nextId = 1;
  },
  fault(route: string, fault: Fault) {
    this.faults.set(route, [...(this.faults.get(route) ?? []), fault]);
  },
  snapshot() {
    if (this.items.length === 0) return null;
    const items = this.items.map((i) => ({
      id: i.id,
      menuItemId: i.menuItemId,
      name: i.menuItemId,
      quantity: i.quantity,
      unitPrice: 100,
      totalPrice: 100 * i.quantity,
      isAvailable: true,
      imageUrl: null,
    }));
    const itemTotal = items.reduce((sum, i) => sum + i.totalPrice, 0);
    return {
      cartId: 'cart-1',
      outletId: this.outletId,
      restaurantName: 'Kulcha Hub',
      outletName: 'Alpha',
      isOutletOperational: true,
      items,
      itemCount: items.reduce((sum, i) => sum + i.quantity, 0),
      itemTotal,
      deliveryFee: 30,
      deliveryFeePending: false,
      taxAmount: 0,
      discountAmount: 0,
      totalPayable: itemTotal + 30,
    };
  },
  apply(method: string, route: string, body: any) {
    const path = route.replace(/[?&]vertical=grocery$/, '');
    if (path !== route && !this.knowsSections) return this.applyTo(method, path, body);
    return path === route ? this.applyTo(method, path, body) : this.inGroceryCart(() => this.applyTo(method, path, body));
  },
  /** The grocery cart lives beside the food cart, as on the server. */
  grocery: { outletId: '', items: [] as Array<{ id: string; menuItemId: string; quantity: number }> },
  knowsSections: true,
  inGroceryCart(run: () => any) {
    const food = { outletId: this.outletId, items: this.items };
    Object.assign(this, this.grocery);
    try {
      const reply = run();
      return reply?.cartId ? { ...reply, vertical: 'grocery' } : reply;
    } finally {
      this.grocery = { outletId: this.outletId, items: this.items };
      Object.assign(this, food);
    }
  },
  applyTo(method: string, path: string, body: any): any {
    const settle = path.match(/^\/cart\/mutations\/([^/]+)\/resolve$/);
    if (settle) {
      if (this.applied.has(settle[1])) return { outcome: this.voided.has(settle[1]) ? 'cancelled' : 'applied' };
      this.applied.add(settle[1]); // voided: a late copy is ignored by the id check below
      this.voided.add(settle[1]);
      return { outcome: 'cancelled' };
    }
    if (method === 'GET' && path === '/orders/active/all') return { count: this.activeOrder ? 1 : 0, orders: this.activeOrder ? [this.activeOrder] : [] };
    if (method === 'GET' && path.startsWith('/cart/delivery-estimate')) return { deliveryEta: null };
    if (method === 'POST' && path === '/orders') {
      return { id: 'order-1', orderNumber: 'F24-1', status: 'pending_payment', totalPayable: '130.00', deliveryAddressSnapshot: mockAddress };
    }
    if (method === 'GET' && path === '/cart') return this.snapshot();
    if (method === 'POST' && path === '/cart/items') {
      if (body.mutationId && this.applied.has(body.mutationId)) return this.snapshot(); // server-side idempotency
      if (this.items.length > 0 && this.outletId !== body.outletId) {
        throw new MockApiError('Your cart contains items from another outlet. Clear your cart before switching outlets.', 409);
      }
      if (this.unavailable.has(body.menuItemId)) throw new MockApiError(`'${body.menuItemId}' is currently unavailable.`, 400);
      this.outletId = body.outletId;
      if (body.mutationId) this.applied.add(body.mutationId);
      const existing = this.items.find((i) => i.menuItemId === body.menuItemId);
      if (existing) {
        if (existing.quantity + body.quantity > 50) throw new MockApiError('Maximum quantity of 50 exceeded for this item.', 400);
        existing.quantity += body.quantity;
      } else {
        this.items.push({ id: `line-${this.nextId++}`, menuItemId: body.menuItemId, quantity: body.quantity });
      }
      return this.snapshot();
    }
    const lineMatch = path.match(/^\/cart\/items\/(.+)$/);
    if (lineMatch && method === 'PATCH') {
      const line = this.items.find((i) => i.id === lineMatch[1]);
      if (!line) throw new MockApiError('Item not found in your cart.', 404);
      line.quantity = body.quantity;
      return this.snapshot();
    }
    if (lineMatch && method === 'DELETE') {
      this.items = this.items.filter((i) => i.id !== lineMatch[1]);
      return this.snapshot();
    }
    if (method === 'DELETE' && path === '/cart') {
      this.items = [];
      return { message: 'Cart cleared successfully' };
    }
    throw new MockApiError(`Unhandled ${method} ${path}`, 500);
  },
};

jest.mock('../api/client', () => {
  // Defined inside the factory: the provider checks `instanceof ApiError` against this class.
  class ApiError extends Error {
    statusCode: number;
    constructor(message: string, statusCode: number) {
      super(message);
      this.name = 'ApiError';
      this.statusCode = statusCode;
    }
  }
  return {
  ApiError,
  API_BASE_URL: 'https://test/api/v1',
  apiRequest: async (path: string, options: { method?: string; body?: string } = {}) => {
    const method = options.method ?? 'GET';
    const route = `${method} ${path.replace(/\/cart\/items\/[^/?]+/, '/cart/items/:id')}`;
    const body = options.body ? JSON.parse(options.body) : undefined;
    mockServer.calls.push(route);
    if (route === 'POST /cart/items') mockServer.sentIds.push(body.mutationId);
    mockServer.inFlight += 1;
    mockServer.maxInFlight = Math.max(mockServer.maxInFlight, mockServer.inFlight);
    try {
      const fault = mockServer.faults.get(route)?.shift();
      if (fault?.kind === 'fail') throw new ApiError(fault.message, fault.status);
      if (fault?.kind === 'drop-before-apply') throw new ApiError('Network error', 0);
      if (fault?.kind === 'delay') await fault.gate;
      const result = mockServer.apply(method, path, body);
      if (fault?.kind === 'drop-after-apply') throw new ApiError('Network error', 0);
      return result;
    } finally {
      mockServer.inFlight -= 1;
    }
  },
  };
});

const MockApiError = jest.requireMock('../api/client').ApiError as new (message: string, statusCode: number) => Error;

import { Alert } from 'react-native';
import { CartProvider, useCart } from './CartContext';
import { SectionProvider } from './SectionContext';
import { ItemGridCard } from '../components/ItemGridCard';
import { CartSummaryBar } from '../components/CartSummaryBar';
import { GuestSyncBanner } from '../components/GuestSyncBanner';
import { MenuItemCard, type MenuItemData } from '../components/MenuItemCard';
import { useMenuCartActions } from '../hooks/useMenuCartActions';
import { confirmCartForCheckout } from './checkoutPreflight';
import { CartScreen } from '../screens/CartScreen';
import { UnconfirmedAddsBanner } from '../components/UnconfirmedAddsBanner';

const alertMock = Alert.alert as jest.Mock;

const outlet = { id: 'outlet-1', outletName: 'Alpha', restaurantName: 'Kulcha Hub', isAcceptingOrders: true };
const dish = (id: string): MenuItemData => ({
  id,
  name: id,
  description: null,
  basePrice: '100.00',
  effectivePrice: '100.00',
  isVeg: true,
  imageUrl: null,
  effectiveIsAvailable: true,
});

let cartApi: ReturnType<typeof useCart>;
let renderer: TestRenderer.ReactTestRenderer;

const Harness: React.FC<{ dishes: MenuItemData[] }> = ({ dishes }) => {
  const cartCtx = useCart();
  cartApi = cartCtx;
  const { handleAddItem, getQuantityForMenu, handleIncrement, handleDecrement } = useMenuCartActions(outlet, cartCtx);
  return (
    <>
      {dishes.map((item) => (
        <MenuItemCard
          key={item.id}
          outletId={outlet.id}
          restaurantName={outlet.restaurantName}
          item={item}
          isOutletOpen
          quantityInCart={getQuantityForMenu(item.id)}
          onAdd={() => handleAddItem(item)}
          onIncrement={() => handleIncrement(item.id)}
          onDecrement={() => handleDecrement(item.id)}
        />
      ))}
      <GuestSyncBanner />
      <CartSummaryBar onPress={() => undefined} />
    </>
  );
};

const flush = async () => {
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
};
const settle = async () => {
  await act(async () => {
    await flush();
    await new Promise<void>((resolve) => setImmediate(() => resolve()));
    await flush();
  });
};

/** The client re-sends an unconfirmed add after 0.5 s and 2 s. */
const waitForRetries = async () => {
  for (let i = 0; i < 2; i += 1) {
    await act(async () => {
      await new Promise<void>((resolve) => setTimeout(resolve, i === 0 ? 700 : 2200));
      await flush();
    });
  }
  await settle();
};

const texts = () =>
  renderer.root
    .findAllByType('Text' as any)
    .map((node) => [].concat(node.props.children).join(''))
    .join(' | ');

const pressByLabel = async (label: string) => {
  const node = renderer.root.findAllByProps({ accessibilityLabel: label }).find((n) => typeof n.props.onPress === 'function')!;
  await act(async () => {
    node.props.onPress();
    await flush();
  });
};
const pressStepper = async (symbol: '+' | '−', index = 0) => {
  const buttons = renderer.root
    .findAllByType('TouchableOpacity' as any)
    .filter((node) => node.findAllByType('Text' as any).some((t) => t.props.children === symbol));
  await act(async () => {
    buttons[index].props.onPress();
    await flush();
  });
};
const pressText = async (label: string) => {
  const node = renderer.root
    .findAllByType('TouchableOpacity' as any)
    .find((n) => n.findAllByType('Text' as any).some((t) => [].concat(t.props.children).join('').includes(label)))!;
  await act(async () => {
    node.props.onPress();
    await flush();
  });
};

const deferred = () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  return { gate, release };
};

async function mountCart(dishes = [dish('kulcha')]) {
  await act(async () => {
    renderer = TestRenderer.create(
      <CartProvider>
        <Harness dishes={dishes} />
      </CartProvider>,
    );
    await flush();
  });
  await settle();
}

beforeEach(() => {
  mockServer.reset();
  mockStore.clear();
  mockAuth.isAuthenticated = true;
  mockAuth.user = { id: 'acct-a' };
  alertMock.mockClear();
});
afterEach(() => act(() => renderer?.unmount()));

describe('menu ADD, stepper and cart bar (real components)', () => {
  it('ADD shows in the cart bar immediately, before the server answers, and settles when it does', async () => {
    const hold = deferred();
    mockServer.fault('POST /cart/items', { kind: 'delay', gate: hold.gate });
    await mountCart();

    await pressByLabel('Add kulcha to cart');

    // Optimistic: the line and the bar already show it; the total is labelled as an estimate.
    expect(texts()).toContain('1 ITEM');
    expect(texts()).toContain('Updating…');
    expect(mockServer.items).toHaveLength(0); // the server has not even finished the request

    await act(async () => {
      hold.release();
      await flush();
    });
    await settle();

    expect(mockServer.items.map((i) => [i.menuItemId, i.quantity])).toEqual([['kulcha', 1]]);
    expect(texts()).toContain('₹130'); // confirmed server pricing, no longer an estimate
    expect(texts()).not.toContain('Updating…');
  });

  it('rapid + taps show the latest quantity at once and reach the server one request at a time, in order', async () => {
    const firstAdd = deferred();
    mockServer.fault('POST /cart/items', { kind: 'delay', gate: firstAdd.gate });
    await mountCart();
    await pressByLabel('Add kulcha to cart'); // line is optimistic: pending id

    await pressStepper('+');
    await pressStepper('+');
    await pressStepper('+');
    expect(texts()).toContain('4 ITEMS');

    await act(async () => {
      firstAdd.release();
      await flush();
    });
    await settle();

    // Requests never overlapped, and the confirmed quantity equals what was tapped.
    expect(mockServer.maxInFlight).toBe(1);
    expect(mockServer.items.map((i) => i.quantity)).toEqual([4]);
    expect(mockServer.calls.filter((c) => c === 'POST /cart/items')).toHaveLength(1);
    expect(texts()).toContain('4 ITEMS');
  });

  it('a refused add is undone alone and the customer is told why; a change made after it still goes through', async () => {
    mockServer.unavailable.add('sold-out');
    await mountCart([dish('kulcha'), dish('sold-out')]);

    await pressByLabel('Add sold-out to cart');
    await pressByLabel('Add kulcha to cart');
    await settle();

    expect(alertMock).toHaveBeenCalledWith('Unable to add item', expect.stringContaining('unavailable'));
    expect(mockServer.items.map((i) => i.menuItemId)).toEqual(['kulcha']);
    expect(texts()).toContain('1 ITEM');
  });

  it('a failed stepper change snaps back and shows the reason, without an unhandled rejection', async () => {
    await mountCart();
    await pressByLabel('Add kulcha to cart');
    await settle();
    mockServer.fault('PATCH /cart/items/:id', { kind: 'fail', status: 400, message: 'Maximum quantity of 50 exceeded for this item.' });

    await pressStepper('+');
    await settle();

    expect(alertMock).toHaveBeenCalledWith('Could not update your cart', expect.stringContaining('Maximum quantity'));
    expect(mockServer.items[0].quantity).toBe(1);
    expect(texts()).toContain('1 ITEM');
  });

  it('after a dropped connection where the add DID land, the same id is re-sent and it is counted once', async () => {
    mockServer.fault('POST /cart/items', { kind: 'drop-after-apply' });
    await mountCart();

    await pressByLabel('Add kulcha to cart');
    await waitForRetries();

    expect(mockServer.items.map((i) => [i.menuItemId, i.quantity])).toEqual([['kulcha', 1]]);
    expect(mockServer.calls.filter((c) => c === 'POST /cart/items')).toHaveLength(2);
    expect(texts()).toContain('1 ITEM');
    expect(alertMock).not.toHaveBeenCalled();
  });

  it('after a connection that keeps dropping, the customer is told the add is unconfirmed', async () => {
    for (let i = 0; i < 3; i += 1) mockServer.fault('POST /cart/items', { kind: 'drop-before-apply' });
    await mountCart();

    await pressByLabel('Add kulcha to cart');
    await waitForRetries();

    expect(alertMock).toHaveBeenCalledWith('Unable to add item', expect.stringContaining('could not confirm'));
    expect(mockServer.items).toHaveLength(0);
    expect(mockServer.calls.filter((c) => c === 'POST /cart/items')).toHaveLength(3); // re-sent with the same id, then reported as unknown
    expect(texts()).not.toContain('1 ITEM');
    expect(texts()).toContain('1 TO CONFIRM');
  });

  it('adding from another restaurant offers to replace the cart, and "Clear & Add" runs in order', async () => {
    mockServer.items.push({ id: 'line-0', menuItemId: 'old', quantity: 1 });
    mockServer.outletId = 'outlet-other';
    await mountCart();

    await pressByLabel('Add kulcha to cart');
    await settle();

    expect(alertMock).toHaveBeenCalledWith('Replace Cart?', expect.any(String), expect.any(Array));
    const buttons = alertMock.mock.calls.find((c) => c[0] === 'Replace Cart?')![2] as Array<{ text: string; onPress?: () => Promise<void> }>;
    await act(async () => {
      await buttons.find((b) => b.text === 'Clear & Add')!.onPress!();
      await flush();
    });
    await settle();

    expect(mockServer.items.map((i) => i.menuItemId)).toEqual(['kulcha']);
    expect(mockServer.outletId).toBe('outlet-1');
  });
});

describe('checkout waits for the cart to be confirmed', () => {
  it('flushCart waits for a delayed change, then returns the server cart that checkout uses', async () => {
    const hold = deferred();
    mockServer.fault('POST /cart/items', { kind: 'delay', gate: hold.gate });
    await mountCart();
    await pressByLabel('Add kulcha to cart');

    let result: Awaited<ReturnType<typeof confirmCartForCheckout>> | undefined;
    const displayed = cartApi.cart!; // what the customer is looking at (provisional)
    const pending = confirmCartForCheckout(cartApi.flushCart, displayed).then((r) => (result = r));
    await act(async () => {
      await flush();
    });
    expect(result).toBeUndefined(); // still waiting for the in-flight change

    await act(async () => {
      hold.release();
      await pending;
    });

    expect(mockServer.items).toHaveLength(1);
    // The provisional view and the confirmed cart differ (estimate vs server price), so checkout asks
    // the customer to look again rather than charging from the estimate.
    expect(result).toMatchObject({ ok: false, title: 'Cart updated' });
  });

  it('lets checkout continue when the confirmed cart is exactly what is on screen', async () => {
    mockServer.items.push({ id: 'line-0', menuItemId: 'kulcha', quantity: 2 });
    await mountCart();

    const result = await confirmCartForCheckout(cartApi.flushCart, cartApi.cart!);

    expect(result.ok).toBe(true);
  });

  it('stops checkout with an explanation when the confirmed cart differs from the screen', async () => {
    mockServer.items.push({ id: 'line-0', menuItemId: 'kulcha', quantity: 2 });
    await mountCart();
    const displayed = { ...cartApi.cart!, itemCount: 5, totalPayable: 999 };

    const result = await confirmCartForCheckout(cartApi.flushCart, displayed);

    expect(result).toMatchObject({ ok: false, title: 'Cart updated' });
  });

  it('stops checkout when a pending change failed and left the cart empty', async () => {
    mockServer.fault('POST /cart/items', { kind: 'fail', status: 400, message: 'unavailable' });
    await mountCart();
    await pressByLabel('Add kulcha to cart');

    const result = await confirmCartForCheckout(cartApi.flushCart, { ...(cartApi.cart ?? ({} as any)), items: [], itemCount: 0, totalPayable: 0 });
    await settle();

    expect(result).toMatchObject({ ok: false });
  });

  it('reports an unreachable server instead of proceeding', async () => {
    await mountCart();
    const result = await confirmCartForCheckout(async () => {
      throw new MockApiError('Network error', 0);
    }, { ...(({ items: [], itemCount: 0, totalPayable: 0 }) as any) });

    expect(result).toMatchObject({ ok: false, title: 'Could not confirm your cart' });
  });
});

describe('guest cart sync on login (real provider, banner and storage)', () => {
  const guestKey = 'fleet24_guest_cart';
  const saveGuest = (items: Array<[string, number]>, outletId = 'outlet-1') =>
    mockStore.set(
      guestKey,
      JSON.stringify({
        cartId: 'guest',
        outletId,
        restaurantName: 'Kulcha Hub',
        outletName: 'Alpha',
        isOutletOperational: true,
        deliveryFeePending: true,
        items: items.map(([menuItemId, quantity]) => ({
          id: `g-${menuItemId}`, menuItemId, name: menuItemId, quantity, unitPrice: 100, totalPrice: 100 * quantity, isAvailable: true, imageUrl: null,
        })),
        itemCount: 0, itemTotal: 0, deliveryFee: 0, taxAmount: 0, discountAmount: 0, totalPayable: 0,
      }),
    );
  const transfer = 'fleet24_guest_transfer_acct-a';
  const hasSavedGuest = () => mockStore.has(guestKey) || mockStore.has(transfer);
  const savedGuestNames = () => (mockStore.has(transfer) ? JSON.parse(mockStore.get(transfer)!).items.map((i: any) => i.menuItemId) : null);

  it('moves every saved item into the account cart, once, and clears the saved copy', async () => {
    saveGuest([['kulcha', 2], ['naan', 1]]);

    await mountCart();

    expect(mockServer.items.map((i) => [i.menuItemId, i.quantity])).toEqual([['kulcha', 2], ['naan', 1]]);
    expect(hasSavedGuest()).toBe(false);
    expect(texts()).toContain('3 ITEMS');
    expect(texts()).not.toContain('still to add');
  });

  it('keeps an item that could not be added, shows it with Retry, and never re-adds what already landed', async () => {
    saveGuest([['kulcha', 2], ['naan', 1]]);
    mockServer.unavailable.add('naan');

    await mountCart();

    // Partial success: kulcha is in the account cart, naan is still saved and visible to the customer.
    expect(mockServer.items.map((i) => i.menuItemId)).toEqual(['kulcha']);
    expect(savedGuestNames()).toEqual(['naan']);
    expect(texts()).toContain('1 saved item still to add');
    expect(texts()).toContain('naan ×1');

    // The item becomes available; Retry sends only the leftover item.
    mockServer.unavailable.delete('naan');
    mockServer.calls = [];
    await pressText('Try again');
    await settle();

    expect(mockServer.items.map((i) => [i.menuItemId, i.quantity])).toEqual([['kulcha', 2], ['naan', 1]]);
    expect(mockServer.calls.filter((c) => c === 'POST /cart/items')).toHaveLength(1);
    expect(hasSavedGuest()).toBe(false);
    expect(texts()).not.toContain('still to add');
  });

  it('removes unsynced items only when the customer chooses to', async () => {
    saveGuest([['naan', 1]]);
    mockServer.unavailable.add('naan');
    await mountCart();
    expect(savedGuestNames()).toEqual(['naan']);

    await pressText('Remove items');
    const confirm = (alertMock.mock.calls.find((c) => c[0] === 'Remove these items?')![2] as Array<{ text: string; onPress?: () => void }>).find((b) => b.text === 'Remove')!;
    await act(async () => {
      confirm.onPress!();
      await flush();
    });
    await settle();

    expect(hasSavedGuest()).toBe(false);
    expect(texts()).not.toContain('still to add');
  });

  it('with the account cart on another restaurant, sends nothing and asks which cart to keep', async () => {
    mockServer.items.push({ id: 'line-0', menuItemId: 'old', quantity: 1 });
    mockServer.outletId = 'outlet-other';
    saveGuest([['kulcha', 2]]);

    await mountCart();

    expect(mockServer.calls.filter((c) => c === 'POST /cart/items')).toHaveLength(0);
    expect(savedGuestNames()).toEqual(['kulcha']);
    expect(texts()).toContain('Choose which cart to keep');

    await pressText('Use saved items');
    await settle();

    expect(mockServer.items.map((i) => [i.menuItemId, i.quantity])).toEqual([['kulcha', 2]]);
    expect(mockServer.outletId).toBe('outlet-1');
    expect(hasSavedGuest()).toBe(false);
  });

  it('when the connection drops mid-sync after the add landed, it is not added twice and nothing is lost', async () => {
    saveGuest([['kulcha', 2]]);
    mockServer.fault('POST /cart/items', { kind: 'drop-after-apply' });

    await mountCart();

    expect(mockServer.items.map((i) => [i.menuItemId, i.quantity])).toEqual([['kulcha', 2]]);
    expect(mockServer.calls.filter((c) => c === 'POST /cart/items')).toHaveLength(2); // same id re-sent
    expect(hasSavedGuest()).toBe(false);
  });

  it('when the connection keeps dropping, the item stays saved as uncertain with a retry', async () => {
    saveGuest([['kulcha', 2]]);
    mockServer.fault('POST /cart/items', { kind: 'drop-before-apply' });
    mockServer.fault('POST /cart/items', { kind: 'drop-before-apply' });

    await mountCart();

    expect(mockServer.items).toHaveLength(0);
    expect(savedGuestNames()).toEqual(['kulcha']);
    expect(texts()).toContain('still to add');
    expect(texts()).toContain('1 TO CONFIRM');
  });
});

describe('CartScreen checkout (real screen, mocked surroundings)', () => {
  const Screen: React.FC = () => {
    cartApi = useCart();
    return <CartScreen onBack={() => undefined} onViewOrders={() => undefined} onTrackOrder={() => undefined} />;
  };
  const mountScreen = async () => {
    await act(async () => {
      renderer = TestRenderer.create(
        <CartProvider>
          <Screen />
        </CartProvider>,
      );
      await flush();
    });
    await settle();
  };
  const checkoutButton = () =>
    renderer.root
      .findAllByType('TouchableOpacity' as any)
      .find((n) => n.findAllByType('Text' as any).some((x) => ['Proceed to Pay', 'Updating cart…'].includes([].concat(x.props.children).join(''))))!;
  const ordersPlaced = () => mockServer.calls.filter((c) => c === 'POST /orders').length;
  const seed = () => mockServer.items.push({ id: 'line-0', menuItemId: 'kulcha', quantity: 1 });
  const tapCheckout = async () => {
    await act(async () => {
      await checkoutButton().props.onPress();
      await flush();
    });
    await settle();
  };

  it('mentions an active order of either section, without blocking checkout', async () => {
    const order = { id: 'o1', orderNumber: 'F24-9', status: 'accepted', restaurantName: 'Kulcha Hub', outletName: 'Alpha', totalPayable: '100.00', itemCount: 1, createdAt: '2026-12-01T10:00:00Z' };
    seed();
    mockServer.activeOrder = { ...order, vertical: 'grocery' };
    await mountScreen();
    expect(texts()).toContain('F24-9');
    act(() => renderer.unmount());

    mockServer.activeOrder = order;
    await mountScreen();
    expect(texts()).toContain('F24-9');
    expect(checkoutButton().props.disabled).not.toBe(true);
  });

  it('is disabled and reads "Updating cart…" while a change is pending, then works once confirmed', async () => {
    seed();
    await mountScreen();
    const hold = deferred();
    mockServer.fault('POST /cart/items', { kind: 'delay', gate: hold.gate });

    await act(async () => {
      void cartApi.addItem('outlet-1', 'kulcha', 1);
      await flush();
    });

    expect(checkoutButton().props.disabled).toBe(true);
    expect(texts()).toContain('Updating cart…');
    expect(ordersPlaced()).toBe(0);

    await act(async () => {
      hold.release();
      await flush();
    });
    await settle();
    expect(checkoutButton().props.disabled).toBe(false);
  });

  it('stays disabled while re-sending, then refuses to pay until the unconfirmed add is retried with the same id', async () => {
    seed();
    await mountScreen();
    for (let i = 0; i < 3; i += 1) mockServer.fault('POST /cart/items', { kind: 'drop-before-apply' });
    let outcome = '';

    await act(async () => {
      void cartApi.addItem('outlet-1', 'naan', 1).catch((e: Error) => (outcome = e.message));
      await flush();
    });
    expect(checkoutButton().props.disabled).toBe(true);

    await waitForRetries();
    expect(outcome).toMatch(/could not confirm/);
    expect(checkoutButton().props.disabled).toBe(false);
    expect(ordersPlaced()).toBe(0);

    await tapCheckout();
    expect(ordersPlaced()).toBe(0);
    expect(texts()).toContain('Confirm your cart first');

    await pressText('Retry confirmation');
    await settle();
    expect(new Set(mockServer.sentIds).size).toBe(1); // every send carried the original id
    expect(mockServer.items.map((i) => [i.menuItemId, i.quantity])).toEqual([['kulcha', 1], ['naan', 1]]);
    expect(texts()).not.toContain('| Retry confirmation |'); // the banner button is gone
    expect(mockStore.has('fleet24_unconfirmed_adds_acct-a')).toBe(false);

    await tapCheckout(); // the screen already shows the confirmed cart
    expect(ordersPlaced()).toBe(1);
  }, 15000);

  it('does not place an order when the server cart differs from what is on screen', async () => {
    seed();
    await mountScreen();
    mockServer.items[0].quantity = 3; // changed on another device

    await tapCheckout();

    expect(ordersPlaced()).toBe(0);
    expect(texts()).toContain('Cart updated');
  });
});

describe('unconfirmed adds: retry with the same id, across restarts, per account', () => {
  const Screen: React.FC = () => (
    <>
      <Harness dishes={[dish('kulcha')]} />
      <UnconfirmedAddsBanner />
    </>
  );
  const mount = async () => {
    await act(async () => {
      renderer = TestRenderer.create(
        <CartProvider>
          <Screen />
        </CartProvider>,
      );
      await flush();
    });
    await settle();
  };
  const saved = (account = 'acct-a') => JSON.parse(mockStore.get(`fleet24_unconfirmed_adds_${account}`) ?? '[]');
  const makeUnconfirmed = async (kind: 'drop-before-apply' | 'drop-after-apply' = 'drop-before-apply') => {
    for (let i = 0; i < 3; i += 1) mockServer.fault('POST /cart/items', { kind });
    await pressByLabel('Add kulcha to cart');
    await waitForRetries();
  };
  const restart = async () => {
    await act(async () => renderer.unmount());
    await mount();
  };

  it('keeps the id on the device and "Retry confirmation" re-sends exactly that id', async () => {
    await mount();
    await makeUnconfirmed();
    const [record] = saved();
    expect(record.menuItemId).toBe('kulcha');
    expect(texts()).toContain('Retry confirmation');

    await pressText('Retry confirmation');
    await settle();

    expect(new Set(mockServer.sentIds)).toEqual(new Set([record.mutationId]));
    expect(mockServer.items.map((i) => i.quantity)).toEqual([1]);
    expect(saved()).toEqual([]);
    expect(texts()).not.toContain('Retry confirmation');
  }, 20000);

  it('tapping ADD again does not send a new add; an extra one must be chosen deliberately', async () => {
    await mount();
    await makeUnconfirmed();
    const sends = mockServer.sentIds.length;

    await pressByLabel('Add kulcha to cart');
    await settle();

    expect(mockServer.sentIds).toHaveLength(sends); // nothing was sent
    const prompt = alertMock.mock.calls.find((c) => c[0] === 'Not confirmed yet')!;
    const buttons = prompt[2] as Array<{ text: string; onPress?: () => void }>;
    expect(buttons.map((b) => b.text)).toEqual(['Cancel', 'Add 1 more (separate)', 'Retry confirmation']);

    await act(async () => {
      buttons[1].onPress!();
      await flush();
    });
    await settle();
    expect(mockServer.sentIds[mockServer.sentIds.length - 1]).not.toBe(saved()[0].mutationId);
    expect(saved()).toHaveLength(1); // the unknown one is still unknown
  }, 20000);

  it('survives an app restart, and retrying an add that had landed does not add it twice', async () => {
    await mount();
    // The server applied it, but every reply was lost.
    await makeUnconfirmed('drop-after-apply');
    const [record] = saved();

    await restart();
    expect(texts()).toContain('Retry confirmation');
    await pressText('Retry confirmation');
    await settle();

    expect(mockServer.sentIds[mockServer.sentIds.length - 1]).toBe(record.mutationId);
    expect(mockServer.items.map((i) => i.quantity)).toEqual([1]);
    expect(saved()).toEqual([]);
  }, 20000);

  it('saves the id before the request, so being killed mid-request still leaves it retryable', async () => {
    const hold = deferred();
    mockServer.fault('POST /cart/items', { kind: 'delay', gate: hold.gate });
    await mount();
    await pressByLabel('Add kulcha to cart');
    await settle();

    expect(saved()).toHaveLength(1);
    expect(saved()[0].mutationId).toBe(mockServer.sentIds[0]);
    await act(async () => {
      hold.release();
      await flush();
    });
    await settle();
    expect(saved()).toEqual([]);
  });

  it('"Cancel this add" settles it on the server, so a late copy cannot apply and checkout unblocks', async () => {
    await mount();
    await makeUnconfirmed();
    const [record] = saved();
    expect(await cartApi.hasUnresolvedAdds()).toBe(true);

    await pressText('Cancel this add');
    await settle();

    expect(mockServer.voided.has(record.mutationId)).toBe(true);
    expect(saved()).toEqual([]);
    expect(await cartApi.hasUnresolvedAdds()).toBe(false);
    // The original request arrives after all: the server ignores it.
    mockServer.apply('POST', '/cart/items', { outletId: 'outlet-1', menuItemId: 'kulcha', quantity: 1, mutationId: record.mutationId });
    expect(mockServer.items).toEqual([]);
  }, 20000);

  it('keeps the add unresolved, and checkout blocked, when it cannot be settled', async () => {
    await mount();
    await makeUnconfirmed();
    mockServer.fault('POST /cart/mutations/' + saved()[0].mutationId + '/resolve', { kind: 'drop-before-apply' });

    await pressText('Cancel this add');
    await settle();

    expect(saved()).toHaveLength(1);
    expect(await cartApi.hasUnresolvedAdds()).toBe(true);
    expect(texts()).toContain('Retry confirmation');
  }, 20000);

  it('is shown only to the account that made it', async () => {
    await mount();
    await makeUnconfirmed();

    mockAuth.user = { id: 'acct-b' };
    await restart();
    expect(texts()).not.toContain('Retry confirmation');

    mockAuth.user = { id: 'acct-a' };
    await restart();
    expect(texts()).toContain('Retry confirmation');
  }, 20000);

  it('a claimed guest cart is never transferred into a different account', async () => {
    mockStore.set(
      'fleet24_guest_cart',
      JSON.stringify({ cartId: 'g', outletId: 'outlet-1', restaurantName: 'K', outletName: 'A', isOutletOperational: true, deliveryFeePending: true,
        items: [{ id: 'g1', menuItemId: 'kulcha', name: 'kulcha', quantity: 1, unitPrice: 100, totalPrice: 100, isAvailable: true, imageUrl: null }],
        itemCount: 1, itemTotal: 100, deliveryFee: 0, taxAmount: 0, discountAmount: 0, totalPayable: 100 }),
    );
    mockServer.unavailable.add('kulcha');
    await mount();
    expect(mockStore.has('fleet24_guest_transfer_acct-a')).toBe(true);

    mockServer.unavailable.clear();
    mockServer.calls = [];
    mockAuth.user = { id: 'acct-b' };
    await restart();

    expect(mockServer.calls).not.toContain('POST /cart/items');
    expect(mockStore.has('fleet24_guest_transfer_acct-a')).toBe(true);
  });
});

describe('signed-out cart', () => {
  const guestKey = 'fleet24_guest_cart';
  const line = (menuItemId: string, quantity = 1) => ({ id: `g-${menuItemId}`, menuItemId, name: menuItemId, quantity, unitPrice: 100, totalPrice: 100 * quantity, isAvailable: true, imageUrl: null });
  const saveGuest = (outletId: string, ...items: ReturnType<typeof line>[]) =>
    mockStore.set(guestKey, JSON.stringify({ cartId: 'g', outletId, restaurantName: 'K', outletName: 'A', isOutletOperational: true, deliveryFeePending: true, items, itemCount: items.length, itemTotal: 0, deliveryFee: 0, taxAmount: 0, discountAmount: 0, totalPayable: 0 }));
  const lines = (cart: any) => cart?.items.map((i: any) => [i.menuItemId, i.quantity]) ?? null;
  const saved = () => (mockStore.has(guestKey) ? JSON.parse(mockStore.get(guestKey)!) : null);
  beforeEach(() => { mockAuth.isAuthenticated = false; });

  it('"Clear & Add" replaces the old cart with the new item, on screen and on the device', async () => {
    saveGuest('outlet-other', line('old'));
    await mountCart();
    await pressByLabel('Add kulcha to cart');
    await settle();
    const buttons = alertMock.mock.calls.find((c) => c[0] === 'Replace Cart?')![2] as Array<{ text: string; onPress?: () => Promise<void> }>;

    await act(async () => { await buttons.find((b) => b.text === 'Clear & Add')!.onPress!(); await flush(); });
    await settle();

    expect(lines(cartApi.cart)).toEqual([['kulcha', 1]]);
    expect(saved()).toMatchObject({ outletId: 'outlet-1', items: [{ menuItemId: 'kulcha', quantity: 1 }] });
    expect(alertMock).toHaveBeenCalledTimes(1); // only the question, no failure after it
    expect(mockServer.calls.filter((c) => !c.startsWith('GET'))).toEqual([]);
  });

  it('changes made before the screen has redrawn all count', async () => {
    await mountCart();
    const { addItem } = cartApi;
    await act(async () => { await Promise.all([addItem('outlet-1', 'kulcha'), addItem('outlet-1', 'kulcha'), addItem('outlet-1', 'naan')]); });
    expect(lines(cartApi.cart)).toEqual([['kulcha', 2], ['naan', 1]]);
    expect(lines(saved())).toEqual([['kulcha', 2], ['naan', 1]]);
  });

  it('a cart already moved into an account does not come back after signing out', async () => {
    saveGuest('outlet-1', line('kulcha', 2));
    await mountCart();
    const rerender = async () => {
      await act(async () => { renderer.update(<CartProvider><Harness dishes={[dish('kulcha')]} /></CartProvider>); await flush(); });
      await settle();
    };
    mockAuth.isAuthenticated = true;
    await rerender();
    expect(mockServer.items.map((i) => [i.menuItemId, i.quantity])).toEqual([['kulcha', 2]]);

    mockAuth.isAuthenticated = false;
    await rerender();
    expect(cartApi.cart).toBeNull();
    await pressByLabel('Add kulcha to cart');
    await settle();
    expect(lines(cartApi.cart)).toEqual([['kulcha', 1]]);
  });
});

describe('Grocery section: the same cart code, kept apart from food', () => {
  const rice: MenuItemData = { ...dish('rice'), packSize: '5 kg' };
  const shop = { id: 'shop-1', outletName: 'Alpha', restaurantName: 'Sharma Store', isAcceptingOrders: true };
  const ShopPage: React.FC<{ at?: typeof shop; item?: MenuItemData }> = ({ at = shop, item = rice }) => {
    const actions = useMenuCartActions(at, useCart());
    return (
      <ItemGridCard
        width={160}
        item={item}
        isOutletOpen={at.isAcceptingOrders}
        quantityInCart={actions.getQuantityForMenu(item.id)}
        onAdd={() => actions.handleAddItem(item)}
        onIncrement={() => actions.handleIncrement(item.id)}
        onDecrement={() => actions.handleDecrement(item.id)}
      />
    );
  };
  const mount = async (grocery: React.ReactNode, food: React.ReactNode = null) => {
    await act(async () => {
      renderer = TestRenderer.create(
        <CartProvider>
          <CartProvider section="grocery">
            {food}
            <SectionProvider section="grocery">{grocery}</SectionProvider>
          </CartProvider>
        </CartProvider>,
      );
      await flush();
    });
    await settle();
  };
  const cartScreen = <CartScreen onBack={() => undefined} onViewOrders={() => undefined} onTrackOrder={() => undefined} />;

  it('adds to the grocery cart and leaves the food cart alone', async () => {
    mockServer.items = [{ id: 'f1', menuItemId: 'kulcha', quantity: 2 }];
    await mount(<ShopPage />);
    expect(texts()).toContain('5 kg');
    await pressByLabel('Add rice to cart');
    await settle();

    expect(mockServer.calls).toContain('POST /cart/items?vertical=grocery');
    expect(mockServer.grocery).toMatchObject({ outletId: 'shop-1', items: [{ menuItemId: 'rice', quantity: 1 }] });
    expect(mockServer.items).toEqual([{ id: 'f1', menuItemId: 'kulcha', quantity: 2 }]);
  });

  it('asks before replacing the cart when the customer moves to another shop, as food does', async () => {
    mockServer.grocery = { outletId: 'shop-2', items: [{ id: 'g1', menuItemId: 'dal', quantity: 1 }] };
    await mount(<ShopPage />);
    await pressByLabel('Add rice to cart');
    await settle();
    const [title, , buttons] = alertMock.mock.calls[alertMock.mock.calls.length - 1];
    expect(title).toBe('Replace Cart?');
    await act(async () => { await buttons[1].onPress(); await flush(); });
    await settle();
    expect(mockServer.grocery).toMatchObject({ outletId: 'shop-1', items: [{ menuItemId: 'rice' }] });
  });

  it('checkout says coming soon and never creates an order', async () => {
    mockServer.grocery = { outletId: 'shop-1', items: [{ id: 'g1', menuItemId: 'rice', quantity: 1 }] };
    await mount(cartScreen);
    const button = renderer.root.findAllByType('TouchableOpacity' as any).find((node) => node.props.onPress && node.findAll((n) => n.children?.[0] === 'Checkout').length > 0)!;
    await act(async () => { button.props.onPress(); await flush(); });
    expect(renderer.root.findAllByType('ScreenEmptyState' as any).map((n) => n.props.title)).toEqual(['Grocery checkout coming soon']);
    expect(mockServer.calls).not.toContain('POST /orders');
  });

  it('shows an empty grocery cart, not the food cart, on a server that does not know sections', async () => {
    mockServer.knowsSections = false;
    mockServer.items = [{ id: 'f1', menuItemId: 'kulcha', quantity: 2 }];
    await mount(cartScreen);
    expect(renderer.root.findAllByType('ScreenEmptyState' as any).map((n) => n.props.title)).toEqual(['Your grocery cart is empty']);
  });

  it('keeps the two signed-out carts apart on the device', async () => {
    mockAuth.isAuthenticated = false;
    try {
      await mount(<ShopPage />);
      await pressByLabel('Add rice to cart');
      await settle();
      expect(JSON.parse(mockStore.get('fleet24_guest_cart_grocery')!).items).toMatchObject([{ menuItemId: 'rice', packSize: '5 kg' }]);
      expect(mockStore.has('fleet24_guest_cart')).toBe(false);
    } finally {
      mockAuth.isAuthenticated = true;
    }
  });
});
