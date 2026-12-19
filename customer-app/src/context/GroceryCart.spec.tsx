import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { groceryApi } from '../api/grocery';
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
const mockAuth = { isAuthenticated: false, user: null };
jest.mock('./AuthContext', () => ({ useAuth: () => mockAuth }));
const mockStore = new Map<string, string>();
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
const open = async () => {
  await act(async () => {
    renderer = TestRenderer.create(
      <CartProvider><GroceryCartProvider>
        <Probe />
        <GroceryAddControl product={milk} onRequireAuth={jest.fn()} />
        <GroceryCartScreen onBack={jest.fn()} onBrowse={jest.fn()} onRequireAuth={jest.fn()} />
      </GroceryCartProvider></CartProvider>,
    );
  });
};
const button = (label: string) => renderer.root.findAllByProps({ accessibilityLabel: label }).find(node => (node.type as unknown) === 'TouchableOpacity')!;
const press = (label: string) => act(async () => button(label).props.onPress());
const text = () => renderer.root.findAllByType('Text' as any).map(node => [].concat(node.props.children).join('')).join(' ');
const addFood = () => act(async () => {
  await carts().food.addItem('outlet-1', 'dish-1', 2, { name: 'Dal', unitPrice: 100, restaurantName: 'Kitchen', outletName: 'Main' } as any);
});

beforeEach(() => mockStore.clear());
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
