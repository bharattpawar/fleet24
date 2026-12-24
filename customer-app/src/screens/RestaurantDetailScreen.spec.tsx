import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const mockList = { scrollToIndex: jest.fn(), scrollToOffset: jest.fn() };
jest.mock('react-native', () => {
  const shared = jest.requireActual('../../test/animated-mock.js');
  const { createElement, useImperativeHandle } = jest.requireActual('react');
  function List({ ref, data, renderItem, keyExtractor, ListHeaderComponent, ListEmptyComponent, ...rest }: any) {
    useImperativeHandle(ref, () => mockList);
    return createElement('List', { data, ...rest }, ListHeaderComponent,
      data.length
        ? data.map((item: any, index: number) => createElement('Row', { key: keyExtractor(item) }, renderItem({ item, index })))
        : ListEmptyComponent);
  }
  return {
    ...jest.requireActual('../../test/react-native-mock.js'),
    Animated: { ...shared.Animated, FlatList: List },
    FlatList: List,
    Image: 'Image', TextInput: 'TextInput', ScrollView: 'ScrollView',
    useWindowDimensions: () => ({ width: 360, height: 800 }),
  };
});
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('../theme/homeArt', () => ({ HOME_ART: new Proxy({}, { get: () => 7 }) }));
jest.mock('../api/mockData', () => ({ USE_MOCK_DATA: false, MOCK_MENUS: {}, DEFAULT_MOCK_MENU: [] }));
jest.mock('../api/client', () => ({ apiRequest: jest.fn() }));
jest.mock('../components/CartSummaryBar', () => ({ CartSummaryBar: () => null }));
jest.mock('../components/eat-list/SaveDishButton', () => ({ SaveDishButton: () => null }));
jest.mock('../components/ExplorePhoto', () => ({ ExplorePhoto: () => null }));
const mockDrawn: string[] = [];
jest.mock('../components/VegBadge', () => ({ VegBadge: () => { mockDrawn.push('row'); return null; } }));
const mockCart: any = {
  cart: null, guestSync: { unresolved: [] }, unconfirmedAdds: [],
  addItem: jest.fn(async () => {}), updateQuantity: jest.fn(async () => {}), removeItem: jest.fn(async () => {}), clearCart: jest.fn(), retryConfirmation: jest.fn(),
};
jest.mock('../context/CartContext', () => ({ useCart: () => ({ ...mockCart }) }));

import { apiRequest } from '../api/client';
import { PinnedTabs } from '../components/ui/PinnedTabs';
import { SectionProvider } from '../context/SectionContext';
import { RestaurantDetailScreen } from './RestaurantDetailScreen';

const request = apiRequest as jest.Mock;
const outlet = { id: 'o1', restaurantName: 'Kulcha Hub', outletName: 'Alpha', slug: 'k', logoUrl: null, address: 'Sector 1', deliveryRadiusKm: '5', isAcceptingOrders: true };
const dish = (id: string, categoryName?: string, isVeg = true) => ({ id, name: id, description: null, basePrice: '100', effectivePrice: '100', isVeg, imageUrl: null, effectiveIsAvailable: true, categoryName });
const MENU = [dish('Naan', 'Breads'), dish('Chicken Tikka', 'Starters', false), dish('Paneer Tikka', 'Starters'), dish('Lassi', 'Drinks')];

let renderer: TestRenderer.ReactTestRenderer;
const element = (props = {}) => <RestaurantDetailScreen outlet={outlet} onBack={jest.fn()} onViewCart={jest.fn()} onRequireAuth={jest.fn()} onToggleVegOnly={jest.fn()} {...props} />;
const settle = () => act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); });
const open = async (props = {}) => {
  act(() => { renderer = TestRenderer.create(element(props)); });
  await settle();
};
const flat = (children: unknown): string => [children].flat(9).map((child: any) => (child?.props ? flat(child.props.children) : child ?? '')).join('');
const texts = () => renderer.root.findAllByType('Text' as any).map(text => flat(text.props.children));
const list = () => renderer.root.findAllByType('List' as any)[0];
const tabs = () => renderer.root.findAllByType(PinnedTabs)[0]?.findAllByProps({ accessibilityRole: 'tab' }).filter(node => typeof node.type === 'string');
const activeTab = () => tabs().findIndex(tab => tab.props.accessibilityState.selected);
const search = (text: string) => act(() => renderer.root.findByType('TextInput' as any).props.onChangeText(text));
const view = (...keys: string[]) => act(() => list().props.onViewableItemsChanged({ viewableItems: list().props.data.filter((entry: any) => keys.includes(entry.key)).map((item: any) => ({ item })) }));

beforeEach(() => { jest.useFakeTimers(); globalThis.requestAnimationFrame = callback => setTimeout(callback, 16) as unknown as number; mockCart.cart = null; request.mockResolvedValue(MENU); });
afterEach(() => {
  act(() => renderer.unmount());
  jest.useRealTimers();
  jest.clearAllMocks();
});

describe('Restaurant menu', () => {
  it('shows the restaurant at once, then every category in one list', async () => {
    let answer!: (menu: unknown) => void;
    request.mockReturnValueOnce(new Promise(resolve => { answer = resolve; }));
    await open();
    expect(texts()).toContain('Kulcha Hub');
    expect(renderer.root.findAllByProps({ accessibilityLabel: 'Loading' }).length).toBeGreaterThan(0);
    answer(MENU);
    await settle();
    expect(texts()).toEqual(expect.arrayContaining(['Breads (1)', 'Starters (2)', 'Drinks (1)', 'Naan', 'Lassi']));
    expect(list().props.stickyHeaderIndices).toEqual([1]);
    // Android crashes if this changes while the tabs come and go.
    expect(list().props.removeClippedSubviews).toBe(false);
  });

  it('a tab jumps to its category and stays chosen while the list moves', async () => {
    await open();
    act(() => tabs()[2].props.onPress());
    const target = mockList.scrollToIndex.mock.calls[0][0];
    expect(list().props.data[target.index]).toMatchObject({ kind: 'section', title: 'Drinks' });
    view('Naan', 'section:Starters');
    expect(activeTab()).toBe(2);
    act(() => { jest.advanceTimersByTime(3000); });
    view('Chicken Tikka', 'Paneer Tikka');
    expect(activeTab()).toBe(1);
    view('Paneer Tikka', 'Lassi');
    expect(activeTab()).toBe(2);
  });

  it('goes near a row that is not drawn yet, and lands on it once it is', async () => {
    await open();
    let drawn = false;
    mockList.scrollToIndex.mockImplementation(({ index }) => { if (!drawn) list().props.onScrollToIndexFailed({ index, averageItemLength: 100 }); });
    act(() => tabs()[2].props.onPress());
    expect(mockList.scrollToOffset).toHaveBeenCalledWith(expect.objectContaining({ offset: 600 }));
    drawn = true;
    act(() => { jest.advanceTimersByTime(1000); });
    expect(mockList.scrollToIndex).toHaveBeenLastCalledWith(expect.objectContaining({ index: 6, animated: false, viewOffset: 48 }));
    const landed = mockList.scrollToIndex.mock.calls.length;
    act(() => { jest.advanceTimersByTime(3000); });
    expect(mockList.scrollToIndex).toHaveBeenCalledTimes(landed);
    mockList.scrollToIndex.mockReset();
  });

  it('leaves the list alone once the customer scrolls', async () => {
    await open();
    act(() => tabs()[2].props.onPress());
    act(() => list().props.onScrollBeginDrag());
    act(() => { jest.advanceTimersByTime(3000); });
    expect(mockList.scrollToIndex).toHaveBeenCalledTimes(1);
  });

  it('search looks through every category and puts the tabs away', async () => {
    await open({ vegOnly: true });
    search('tikka');
    expect(texts()).toEqual(expect.arrayContaining(['Starters (1)', 'Paneer Tikka']));
    expect(texts()).not.toContain('Chicken Tikka');
    expect(tabs()).toBeUndefined();
    search('chicken');
    expect(texts()).toEqual(expect.arrayContaining(['No veg dishes match', 'Show all']));
    search('pizza');
    expect(texts()).toContain('No matching dishes');
  });

  it('scrolls to the dish the customer came for, where it stands in the menu', async () => {
    await open({ featuredDishId: 'Paneer Tikka' });
    act(() => { jest.advanceTimersByTime(100); });
    const { index } = mockList.scrollToIndex.mock.calls[0][0];
    expect(list().props.data[index].key).toBe('Paneer Tikka');
    expect(activeTab()).toBe(1);
  });

  it('a closed restaurant can be read but not ordered from', async () => {
    await open({ outlet: { ...outlet, isAcceptingOrders: false } });
    expect(texts()).toContain('Closed right now. You can still browse.');
    expect(texts()).not.toContain('ADD');
    expect(texts()).toContain('Naan');
  });

  it('keeps the restaurant on screen when the menu fails, and tries again', async () => {
    request.mockRejectedValueOnce(new Error('offline'));
    await open();
    expect(texts()).toEqual(expect.arrayContaining(['Kulcha Hub', 'Couldn’t load the menu']));
    const retry = renderer.root.findAll(node => typeof node.type === 'string' && typeof node.props.onPress === 'function' && node.findAllByType('Text' as any).some(text => text.props.children === 'Try again'))[0];
    act(() => retry.props.onPress());
    await settle();
    expect(texts()).toContain('Naan');
  });

  it('draws one row again when one quantity changes', async () => {
    await open();
    const cartWith = (quantity: number) => ({ outletId: 'o1', itemCount: quantity, items: [{ id: 'c1', menuItemId: 'Naan', quantity }] });
    mockCart.cart = cartWith(1);
    act(() => renderer.update(element()));
    mockDrawn.length = 0;
    mockCart.cart = cartWith(2);
    act(() => renderer.update(element()));
    expect(mockDrawn).toHaveLength(1);
    const add = renderer.root.findAll(node => typeof node.type === 'string' && node.props.accessibilityLabel === 'Add one more Naan')[0];
    act(() => add.props.onPress({}));
    expect(mockCart.updateQuantity).toHaveBeenCalledWith('c1', 3);
  });
});

describe('Grocery shop', () => {
  const pack = (id: string, categoryName: string, extra = {}) => ({ ...dish(id, categoryName), packSize: '1 kg', ...extra });
  const SHOP = [pack('Atta', 'Staples'), pack('Milk', 'Dairy'), pack('Rice', 'Staples', { effectiveIsAvailable: false }), pack('Curd', 'Dairy', { basePrice: '120' })];
  const openShop = async (props = {}) => {
    request.mockResolvedValue(SHOP);
    act(() => { renderer = TestRenderer.create(<SectionProvider section="grocery">{element(props)}</SectionProvider>); });
    await settle();
  };
  const names = () => list().props.data.map((item: any) => item.id);
  const byLabel = (label: string) => renderer.root.findAll(node => typeof node.type === 'string' && node.props.accessibilityLabel === label)[0];
  const press = (label: string) => act(() => byLabel(label).props.onPress({}));

  it('shows the rail and two columns, and the rail filters', async () => {
    await openShop();
    expect(list().props.numColumns).toBe(2);
    expect(names()).toEqual(['Atta', 'Milk', 'Rice', 'Curd']);
    press('Dairy');
    expect(names()).toEqual(['Milk', 'Curd']);
    expect(byLabel('Dairy').props.accessibilityState.selected).toBe(true);
    expect(mockList.scrollToOffset).toHaveBeenCalledWith({ offset: 0, animated: false });
    press('All');
    expect(names()).toHaveLength(4);
  });

  it('gives every row the height the list was told', async () => {
    await openShop();
    const { length, offset } = list().props.getItemLayout(null, 3);
    const heights = renderer.root.findAllByType('Row' as any).map(row => Object.assign({}, ...[row.findAllByType('View' as any)[0].props.style].flat()).height);
    expect(new Set(heights)).toEqual(new Set([length - 8]));
    expect(offset).toBe(8 + 3 * length);
  });

  it('search looks through the whole shop, and back returns to the category', async () => {
    await openShop();
    press('Dairy');
    press('Search items in this shop...');
    search('sta');
    expect(names()).toEqual(['Atta', 'Rice']);
    expect(byLabel('Dairy')).toBeUndefined();
    search('pizza');
    expect(texts()).toContain('No matching items');
    press('Close search');
    expect(names()).toEqual(['Milk', 'Curd']);
  });

  it('opens an item with its pack size and no veg mark, and adds it', async () => {
    await openShop({ featuredDishId: 'Curd' });
    expect(renderer.root.findAllByType('Modal' as any)[0].findAllByType('Text' as any).map(text => flat(text.props.children))).toEqual(expect.arrayContaining(['Curd', '1 kg', '₹120']));
    expect(texts()).not.toContain('Veg');
    press('Add Milk to cart');
    expect(mockCart.addItem).toHaveBeenCalledWith('o1', 'Milk', 1, expect.objectContaining({ packSize: '1 kg' }));
  });

  it('says what cannot be ordered', async () => {
    await openShop({ outlet: { ...outlet, isAcceptingOrders: false } });
    expect(texts()).toContain('Closed right now. You can still browse.');
    expect(texts()).not.toContain('ADD');
    act(() => renderer.unmount());
    await openShop();
    expect(texts()).toContain('Out of stock');
  });
});
