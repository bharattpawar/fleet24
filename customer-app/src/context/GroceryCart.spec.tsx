import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { ApiError } from '../api/client';
import { groceryApi, type GroceryCart } from '../api/grocery';
import { SAMPLE_PRODUCTS } from '../api/grocerySampleData';
import { GroceryAddControl } from '../components/grocery/GroceryAddControl';
import { GroceryCartScreen } from '../screens/grocery/GroceryCartScreen';
import { CartProvider, useCart } from './CartContext';
import { GroceryCartProvider, useGroceryCart } from './GroceryCartContext';

/** Both real cart providers, side by side as in App.tsx, for a guest with the sample adapter. */
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
jest.mock('react-native', () => ({
  View: 'View', Text: 'Text', TouchableOpacity: 'TouchableOpacity', ScrollView: 'ScrollView', ActivityIndicator: 'ActivityIndicator', Image: 'Image',
  AppState: { addEventListener: () => ({ remove: () => undefined }) },
  Alert: { alert: jest.fn() }, Platform: { OS: 'ios', select: (o: any) => o.ios ?? o.default },
  StyleSheet: { create: (styles: any) => styles },
}));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('../theme/homeArt', () => ({ HOME_ART: {} }));
let mockAuth: any = { isAuthenticated: false, user: null };
jest.mock('./AuthContext', () => ({ useAuth: () => mockAuth }));
const mockStore = new Map<string, string>();
let mockAddress: any = null;
jest.mock('./DeliveryLocationContext', () => ({
  useDeliveryLocation: () => ({ addresses: [], selectedAddress: mockAddress, selectAddress: jest.fn(), addAddress: jest.fn(), updateAddress: jest.fn() }),
}));
jest.mock('../components/AddressSelectionModal', () => ({ AddressSelectionModal: 'AddressSelectionModal' }));
jest.mock('expo-secure-store', () => ({
  getItemAsync: async (key: string) => mockStore.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => void mockStore.set(key, value),
  deleteItemAsync: async (key: string) => void mockStore.delete(key),
}));

const milk = SAMPLE_PRODUCTS.find(item => item.id === 'milk')!;
function Probe() {
  return React.createElement('Carts', { food: useCart(), grocery: useGroceryCart() });
}
let renderer: TestRenderer.ReactTestRenderer;
const carts = () => renderer.root.findByType('Carts' as any).props as { food: ReturnType<typeof useCart>; grocery: ReturnType<typeof useGroceryCart> };
const app = () => (
      <CartProvider><GroceryCartProvider>
        <Probe />
        <GroceryAddControl product={milk} onRequireAuth={jest.fn()} />
        <GroceryCartScreen onBack={jest.fn()} onBrowse={jest.fn()} onRequireAuth={jest.fn()} />
      </GroceryCartProvider></CartProvider>
);
const open = () => act(async () => { renderer = TestRenderer.create(app()); });
const rerender = () => act(async () => { renderer.update(app()); });
const button = (label: string) => renderer.root.findAllByProps({ accessibilityLabel: label }).find(node => (node.type as unknown) === 'TouchableOpacity')!;
const press = (label: string) => act(async () => button(label).props.onPress());
const text = () => renderer.root.findAllByType('Text' as any).map(node => [].concat(node.props.children).join('')).join(' ');
const addFood = () => act(async () => {
  await carts().food.addItem('outlet-1', 'dish-1', 2, { name: 'Dal', unitPrice: 100, restaurantName: 'Kitchen', outletName: 'Main' } as any);
});

beforeEach(() => { mockStore.clear(); mockAddress = null; mockAuth = { isAuthenticated: false, user: null }; });
afterEach(() => { act(() => renderer.unmount()); jest.restoreAllMocks(); });

describe('grocery cart', () => {
  it('stays separate from the food cart when adding and clearing', async () => {
    await open();
    await addFood();
    await press('Add Sample Milk to cart');
    expect(carts().food.cart?.items.map(item => [item.menuItemId, item.quantity])).toEqual([['dish-1', 2]]);
    expect(carts().grocery.cart.items.map(item => [item.productId, item.quantity])).toEqual([['milk', 1]]);

    await press('Clear grocery cart');
    expect(carts().grocery.cart.itemCount).toBe(0);
    expect(carts().food.cart?.itemCount).toBe(2);

    await press('Add Sample Milk to cart');
    await act(async () => { await carts().food.clearCart(); });
    expect(carts().food.cart?.itemCount ?? 0).toBe(0);
    expect(carts().grocery.cart.itemCount).toBe(1);
  });

  it('counts quick taps, removes at zero and survives a restart', async () => {
    await open();
    await act(async () => {
      const add = button('Add Sample Milk to cart').props.onPress;
      add(); add(); add();
    });
    expect(carts().grocery.cart).toMatchObject({ itemCount: 3, itemTotal: 90 });
    act(() => renderer.unmount());

    await open();
    expect(carts().grocery.quantityOf('milk')).toBe(3);
    for (let i = 0; i < 3; i++) await press('Remove one Sample Milk');
    expect(carts().grocery.cart.items).toEqual([]);
  });

  it('goes back to the saved cart when a change fails', async () => {
    await open();
    await press('Add Sample Milk to cart');
    jest.spyOn(groceryApi, 'setCartItem').mockRejectedValueOnce(new Error('offline'));
    await press('Add one more Sample Milk');
    expect(carts().grocery.quantityOf('milk')).toBe(1);
  });

  it('shows the delivery fee, total and ETA only as the backend returns them', async () => {
    await open();
    await press('Add Sample Milk to cart');
    expect(text()).toContain('at checkout');
    expect(text()).not.toMatch(/\bmin\b/);
    const saved = await groceryApi.getCart();
    jest.spyOn(groceryApi, 'setCartItem').mockResolvedValueOnce({ ...saved, deliveryFee: 37, totalPayable: 97, eta: { minMinutes: 40, maxMinutes: 55 } });
    await press('Add one more Sample Milk');
    expect(text()).toContain('₹37');
    expect(text()).toContain('TOTAL PAYABLE ₹97');
    expect(text()).toContain('40–55 min');
  });

  it('shows fixed prices and places no order at checkout', async () => {
    const network = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no network expected'));
    await open();
    await press('Add Sample Milk to cart');
    expect(text()).toContain('₹30');
    expect(text()).not.toMatch(/approx|estimate|shop bill/i);
    expect(text()).toContain('delivery may be later');
    network.mockClear();
    await press('Checkout');
    expect(text()).toContain('Grocery checkout coming soon');
    expect(network).not.toHaveBeenCalled();
    expect(carts().grocery.cart.itemCount).toBe(1);
  });
});

describe('grocery cart delivery address', () => {
  const home = { id: 'home', label: 'Home', addressLine1: '1 Test Road', latitude: '28.1', longitude: '77.1' };
  const work = { ...home, id: 'work', label: 'Work' };
  const withMilk = (quantity: number, more: Partial<GroceryCart> = {}): GroceryCart => ({
    items: [{ productId: 'milk', name: 'Sample Milk', unitLabel: '500 ml', imageUrl: null, quantity, unitPrice: 30, totalPrice: 30 * quantity, isAvailable: true }],
    itemCount: quantity, itemTotal: 30 * quantity, deliveryFee: null, totalPayable: 30 * quantity, ...more,
  });
  const eta = { minMinutes: 40, maxMinutes: 55 };

  it('sends the selected address when reading and changing the cart', async () => {
    mockAddress = home;
    const get = jest.spyOn(groceryApi, 'getCart').mockResolvedValue(withMilk(1));
    const set = jest.spyOn(groceryApi, 'setCartItem').mockResolvedValue(withMilk(2));
    await open();
    await press('Add one more Sample Milk');
    expect(get.mock.calls.every(([address]) => address === 'home')).toBe(true);
    expect(set).toHaveBeenCalledWith('milk', 2, 'home');
  });

  it('drops the old fee and ETA at once and reads the cart for the new address', async () => {
    mockAddress = home;
    const get = jest.spyOn(groceryApi, 'getCart').mockResolvedValue(withMilk(1, { deliveryFee: 37, totalPayable: 67, eta }));
    await open();
    expect(text()).toContain('₹37');

    let answer: (cart: GroceryCart) => void = () => undefined;
    get.mockReturnValue(new Promise(resolve => { answer = resolve; }));
    mockAddress = work;
    await rerender();
    expect(get).toHaveBeenLastCalledWith('work');
    expect(text()).not.toContain('₹37');
    expect(text()).not.toContain('40–55 min');
    expect(carts().grocery.cart).toMatchObject({ itemCount: 1, totalPayable: 30 });

    await act(async () => answer(withMilk(1, { deliveryFee: 52, totalPayable: 82 })));
    expect(text()).toContain('₹52');
  });

  it('reads the cart again when the pin of the same address moves', async () => {
    mockAddress = home;
    const get = jest.spyOn(groceryApi, 'getCart').mockResolvedValue(withMilk(1));
    await open();
    get.mockClear();
    mockAddress = { ...home };
    await rerender();
    expect(get).not.toHaveBeenCalled();
    mockAddress = { ...home, latitude: '28.2' };
    await rerender();
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('ignores a late answer for the previous address', async () => {
    mockAddress = home;
    const get = jest.spyOn(groceryApi, 'getCart').mockResolvedValue(withMilk(1));
    await open();
    let late: (cart: GroceryCart) => void = () => undefined;
    const set = jest.spyOn(groceryApi, 'setCartItem').mockReturnValue(new Promise(resolve => { late = resolve; }));
    await act(async () => { button('Add one more Sample Milk').props.onPress(); });
    expect(set).toHaveBeenCalledWith('milk', 2, 'home');
    get.mockResolvedValue(withMilk(2, { deliveryFee: 52, totalPayable: 112 }));
    mockAddress = work;
    await rerender();
    await act(async () => late(withMilk(2, { deliveryFee: 37, totalPayable: 97 })));
    expect(get).toHaveBeenLastCalledWith('work');
    expect(carts().grocery.cart).toMatchObject({ itemCount: 2, deliveryFee: 52 });
  });

  it('keeps the items when reading for the new address fails', async () => {
    mockAddress = home;
    const get = jest.spyOn(groceryApi, 'getCart').mockResolvedValue(withMilk(1, { deliveryFee: 37, totalPayable: 67 }));
    await open();
    get.mockRejectedValue(new Error('offline'));
    mockAddress = work;
    await rerender();
    expect(carts().grocery).toMatchObject({ status: 'failed', cart: { itemCount: 1, deliveryFee: null, totalPayable: 30 } });
    expect(text()).toContain('Couldn’t update the bill');
  });

  it('reads the cart without an address the server no longer has', async () => {
    mockAddress = home;
    jest.spyOn(groceryApi, 'getCart').mockImplementation(async address => {
      if (address) throw new ApiError('Delivery address not found.', 404);
      return withMilk(1);
    });
    await open();
    expect(carts().grocery).toMatchObject({ status: 'ready', cart: { itemCount: 1, deliveryFee: null } });
  });

  it('does not show one account’s cart to another', async () => {
    mockAuth = { isAuthenticated: true, user: { id: 'a' } };
    const get = jest.spyOn(groceryApi, 'getCart').mockResolvedValue(withMilk(1));
    await open();
    get.mockReturnValue(new Promise(() => undefined));
    mockAuth = { isAuthenticated: true, user: { id: 'b' } };
    await rerender();
    expect(carts().grocery.cart.items).toEqual([]);
  });

  it('shows taxes only when the bill leaves an exact remainder', async () => {
    mockAddress = home;
    const get = jest.spyOn(groceryApi, 'getCart').mockResolvedValue(withMilk(1, { deliveryFee: 37, totalPayable: 73.66 }));
    await open();
    expect(text()).toContain('Taxes ₹6.66');
    get.mockResolvedValue(withMilk(1, { deliveryFee: 37, totalPayable: 67 }));
    await act(async () => carts().grocery.refresh());
    expect(text()).not.toContain('Taxes');
    get.mockResolvedValue(withMilk(1, { totalPayable: 35 }));
    await act(async () => carts().grocery.refresh());
    expect(text()).not.toContain('Taxes');
  });
});
