import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('react-native', () => {
  const shared = jest.requireActual('../../test/animated-mock.js');
  const { createElement } = jest.requireActual('react');
  const List = ({ data, renderItem, keyExtractor }: any) => createElement('List', null,
    data.map((item: any, index: number) => createElement('Row', { key: keyExtractor(item) }, renderItem({ item, index }))));
  return {
    ...jest.requireActual('../../test/react-native-mock.js'),
    Animated: { ...shared.Animated, FlatList: List },
    FlatList: List,
    Image: 'Image', TextInput: 'TextInput', Keyboard: { dismiss: jest.fn() },
    useWindowDimensions: () => ({ width: 360, height: 800 }),
  };
});
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('../theme/homeArt', () => ({ HOME_ART: new Proxy({}, { get: () => 7 }) }));
jest.mock('../api/client', () => ({
  API_BASE_URL: 'https://api.test/api/v1',
  apiRequest: jest.fn(),
  ApiError: class ApiError extends Error {
    statusCode: number;
    constructor(message: string, code: number) { super(message); this.statusCode = code; }
  },
}));
const mockSaved: Record<string, string | null> = {};
jest.mock('../api/storage', () => ({ preferenceStorage: { get: async (key: string) => mockSaved[key] ?? null, set: async (key: string, value: string | null) => { mockSaved[key] = value; } } }));
jest.mock('../components/CartSummaryBar', () => ({ CartSummaryBar: () => null }));
jest.mock('../components/eat-list/SaveDishButton', () => ({ SaveDishButton: () => null }));
jest.mock('../components/ExplorePhoto', () => ({ ExplorePhoto: () => null }));
jest.mock('../context/AuthContext', () => ({ useAuth: () => ({ isAuthenticated: false }) }));
jest.mock('../hooks/useFavorites', () => ({ useFavorites: () => ({ favoriteIds: new Set(), toggleFavorite: jest.fn(), favoritesError: '' }) }));
const mockCart: any = { cart: null, addItem: jest.fn(async () => {}), clearCart: jest.fn(async () => {}), updateQuantity: jest.fn(async () => {}), removeItem: jest.fn(async () => {}), retryConfirmation: jest.fn() };
jest.mock('../context/CartContext', () => ({ useCart: () => mockCart }));
jest.mock('../components/ui/ConfirmSheet', () => ({ confirm: jest.fn() }));

import { ApiError, apiRequest } from '../api/client';
import { confirm } from '../components/ui/ConfirmSheet';
import { SectionProvider } from '../context/SectionContext';
import { SearchScreen } from './SearchScreen';

const request = apiRequest as jest.Mock;
const outlet = (id: string, extra = {}) => ({ id, restaurantName: `Kitchen ${id}`, outletName: id, slug: id, logoUrl: null, address: '', deliveryRadiusKm: '5', isAcceptingOrders: true, ...extra });
const dish = (id: string, extra = {}) => ({ id, name: id, imageUrl: null, isVeg: true, effectivePrice: '200', ...extra });
const reply = (query: string, dishes: unknown[], outlets: unknown[] = []) => ({ query, dishes, outlets, vegByOutlet: { b: { hasVeg: false } }, cuisinesByOutlet: {}, categoriesByOutlet: {} });

let renderer: TestRenderer.ReactTestRenderer;
const props = { coordinates: '?latitude=1&longitude=2', hints: ['Pizza'], categories: ['Breads'], vegMode: false, onToggleVeg: jest.fn(), onBack: jest.fn(), onSelectOutlet: jest.fn(), onViewCart: jest.fn(), onRequireAuth: jest.fn() };
const element = (extra = {}, section: 'food' | 'grocery' = 'food') => <SectionProvider section={section}><SearchScreen {...props} {...extra} /></SectionProvider>;
const settle = () => act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); });
const open = async (extra = {}, section?: 'food' | 'grocery') => {
  act(() => { renderer = TestRenderer.create(element(extra, section)); });
  await settle();
};
const texts = () => renderer.root.findAllByType('Text' as any).map(text => [text.props.children].flat(9).join(''));
const input = () => renderer.root.findByType('TextInput' as any);
const type = async (text: string) => {
  act(() => input().props.onChangeText(text));
  await settle();
  act(() => { jest.advanceTimersByTime(400); });
  await settle();
};
const byLabel = (label: string) => renderer.root.findAll(node => typeof node.type === 'string' && node.props.accessibilityLabel === label)[0];
const press = async (label: string) => { act(() => byLabel(label).props.onPress({})); await settle(); };

beforeEach(() => { jest.useFakeTimers(); Object.keys(mockSaved).forEach(key => delete mockSaved[key]); });
afterEach(() => {
  act(() => renderer.unmount());
  jest.useRealTimers();
  jest.clearAllMocks();
  request.mockReset();
});

describe('Search', () => {
  it('waits for two letters, then shows dishes and restaurants under counted tabs', async () => {
    await open();
    await type('p');
    expect(request).not.toHaveBeenCalled();
    request.mockResolvedValue(reply('paneer', [{ outlet: outlet('a'), dish: dish('Paneer Roll') }], [outlet('a'), outlet('c')]));
    await type('paneer');
    expect(request.mock.calls[0][0]).toBe('/public/search?q=paneer&latitude=1&longitude=2');
    expect(texts()).toEqual(expect.arrayContaining(['Dishes (1)', 'Restaurants (2)', 'Paneer Roll', 'Kitchen a']));
    act(() => renderer.root.findAllByProps({ accessibilityRole: 'tab' }).filter(node => typeof node.type === 'string')[1].props.onPress());
    expect(texts()).toContain('Kitchen c');
    expect(texts()).not.toContain('Paneer Roll');
  });

  it('keeps the old results until the new ones arrive, and drops a late reply', async () => {
    const answers: Record<string, (value: unknown) => void> = {};
    request.mockImplementation((path: string) => new Promise(resolve => { answers[path.split('q=')[1].split('&')[0]] = resolve; }));
    await open();
    await type('chai');
    answers.chai(reply('chai', [{ outlet: outlet('a'), dish: dish('Masala Chai') }]));
    await settle();
    await type('chaat');
    expect(texts()).toContain('Masala Chai');
    await type('chicken');
    answers.chicken(reply('chicken', [{ outlet: outlet('a'), dish: dish('Chicken Roll') }]));
    await settle();
    answers.chaat(reply('chaat', [{ outlet: outlet('a'), dish: dish('Papdi Chaat') }]));
    await settle();
    expect(texts()).toContain('Chicken Roll');
    expect(texts()).not.toContain('Papdi Chaat');
  });

  it('adds from the results, and asks before replacing another restaurant’s cart', async () => {
    request.mockResolvedValue(reply('roll', [{ outlet: outlet('a'), dish: dish('Roll') }, { outlet: outlet('z', { isAcceptingOrders: false }), dish: dish('Late Roll') }]));
    await open();
    await type('roll');
    expect(texts()).toContain('Closed');
    expect(byLabel('Add Late Roll to cart')).toBeUndefined();
    await press('Add Roll to cart');
    expect(mockCart.addItem).toHaveBeenCalledWith('a', 'Roll', 1, expect.objectContaining({ restaurantName: 'Kitchen a', unitPrice: 200 }));
    expect(confirm).not.toHaveBeenCalled();
    mockCart.addItem.mockRejectedValueOnce(Object.assign(new Error('conflict'), { code: 'CART_OUTLET_CONFLICT' }));
    await press('Add Roll to cart');
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Replace Cart?' }));
    expect(mockCart.clearCart).not.toHaveBeenCalled();
  });

  it('remembers a search that led somewhere, offers it again and can forget it', async () => {
    request.mockResolvedValue(reply('roll', [{ outlet: outlet('a'), dish: dish('Roll') }]));
    await open();
    await type('roll');
    expect(mockSaved).toEqual({});
    await press('Roll, veg, ₹200, Kitchen a');
    expect(props.onSelectOutlet).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }), 'Roll');
    expect(mockSaved.fleet24_recent_searches_food).toBe('["roll"]');
    await type('');
    await press('Search for roll');
    expect(input().props.value).toBe('roll');
    await type('');
    await press('Clear recent searches');
    expect(texts()).not.toContain('Recent searches');
    expect(mockSaved.fleet24_recent_searches_food).toBeNull();
  });

  it('veg only hides the rest and says so', async () => {
    request.mockResolvedValue(reply('chicken', [{ outlet: outlet('b'), dish: dish('Chicken Roll', { isVeg: false }) }], [outlet('b')]));
    await open({ vegMode: true });
    await type('chicken');
    expect(texts()).toEqual(expect.arrayContaining(['No veg results for “chicken”', 'Show all']));
  });

  it('says when nothing was found, and tells no internet from a fault', async () => {
    request.mockResolvedValueOnce(reply('zz', []));
    await open();
    await type('zz');
    expect(texts()).toContain('No results for “zz”');
    request.mockRejectedValueOnce(new ApiError('', 0));
    await type('zzz');
    expect(texts()).toContain('No internet connection');
    request.mockRejectedValueOnce(new ApiError('', 500));
    await type('zzzz');
    expect(texts()).toContain('Search isn’t working right now');
  });

  it('grocery asks for grocery only, shows the pack size and no veg mark', async () => {
    request.mockResolvedValue(reply('atta', [{ outlet: outlet('g', { vertical: 'grocery' }), dish: dish('Atta', { packSize: '5 kg' }) }, { outlet: outlet('a'), dish: dish('Atta Halwa') }]));
    await open({}, 'grocery');
    await type('atta');
    expect(request.mock.calls[0][0]).toContain('vertical=grocery');
    expect(texts()).toEqual(expect.arrayContaining(['Items (1)', 'Shops (0)', '5 kg']));
    expect(texts()).not.toContain('Atta Halwa');
    expect(byLabel('Veg')).toBeUndefined();
  });
});
