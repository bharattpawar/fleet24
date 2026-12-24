import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('react-native', () => {
  const shared = jest.requireActual('../../test/animated-mock.js');
  const { createElement, forwardRef } = jest.requireActual('react');
  class Value extends shared.Animated.Value {
    addListener() { return '1'; }
    removeListener() {}
  }
  const List = forwardRef(function List({ data, renderItem, keyExtractor, ListHeaderComponent, ListEmptyComponent, refreshControl }: any, _ref: unknown) {
    return createElement('List', null, refreshControl, ListHeaderComponent,
      data.length
        ? data.map((item: any, index: number) => createElement('Row', { key: keyExtractor?.(item) ?? index }, renderItem({ item, index })))
        : ListEmptyComponent);
  });
  return {
    ...jest.requireActual('../../test/react-native-mock.js'),
    Animated: { ...shared.Animated, Value, FlatList: List },
    FlatList: List,
    Image: 'Image', TextInput: 'TextInput', RefreshControl: 'RefreshControl',
    useWindowDimensions: () => ({ width: 360, height: 800 }),
  };
});
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('../theme/homeArt', () => ({ HOME_ART: new Proxy({}, { get: () => 7 }) }));
jest.mock('../api/mockData', () => ({ USE_MOCK_DATA: false, MOCK_OUTLETS: [], MOCK_MENUS: {}, DEFAULT_MOCK_MENU: [] }));
jest.mock('../api/client', () => ({
  API_BASE_URL: 'https://api.test/api/v1',
  apiRequest: jest.fn(),
  ApiError: class ApiError extends Error {
    statusCode: number;
    constructor(message: string, code: number) { super(message); this.statusCode = code; }
  },
}));
jest.mock('../api/storage', () => ({ preferenceStorage: { get: async () => null, set: async () => {} } }));
jest.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: null, isAuthenticated: false }) }));
jest.mock('../context/DeliveryLocationContext', () => ({
  useDeliveryLocation: () => ({ addresses: [], location: mockLocation, selectedAddress: null, isLoading: false }),
  useServiceAreas: () => 'Greater Noida',
}));
jest.mock('../hooks/useFavorites', () => ({ useFavorites: () => ({ favoriteIds: mockFavourites, loadedIds: mockFavourites, toggleFavorite: jest.fn(), favoritesError: null }) }));
jest.mock('../components/CartSummaryBar', () => ({ CartSummaryBar: () => null }));
jest.mock('../components/AddressSelectionModal', () => ({ AddressSelectionModal: () => null }));

const mockLocation = { kind: 'zone', latitude: '28.4', longitude: '77.5', title: 'Greater Noida', subtitle: 'Delivery service area' };
const mockFavourites = new Set<string>();

import { ApiError, apiRequest } from '../api/client';
import { SectionProvider } from '../context/SectionContext';
import { HomeScreen } from './HomeScreen';

const request = apiRequest as jest.Mock;
const outlet = (id: string, extra = {}) => ({ id, restaurantName: `Kitchen ${id}`, outletName: `Area ${id}`, slug: id, logoUrl: null, address: '', deliveryRadiusKm: '5', isAcceptingOrders: true, ...extra });
const section = (kind: string, title: string, extra = {}) => ({ kind, title, targets: [], cards: [], ...extra });

let renderer: TestRenderer.ReactTestRenderer;
const texts = () => renderer.root.findAllByType('Text' as any).map(text => [].concat(text.props.children).join(''));
const loadingShown = () => renderer.root.findAllByProps({ accessibilityLabel: 'Loading' }).length > 0;
const settle = () => act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); });
const open = async () => {
  act(() => { renderer = TestRenderer.create(<HomeScreen onSelectOutlet={jest.fn()} onOpenSearch={jest.fn()} />); });
  await settle();
};
const press = async (label: string) => {
  const button = renderer.root.findAll(node => typeof node.props.onPress === 'function' && typeof node.type === 'string'
    && node.findAllByType('Text' as any).some(text => text.props.children === label))[0];
  act(() => button.props.onPress());
  await settle();
};

afterEach(() => {
  act(() => renderer.unmount());
  request.mockReset();
});

describe('Home', () => {
  it('shows a skeleton, then the restaurants', async () => {
    let answer!: (feed: unknown) => void;
    request.mockReturnValueOnce(new Promise(resolve => { answer = resolve; }));
    await open();
    expect(loadingShown()).toBe(true);
    expect(texts()).not.toContain('No restaurants at this address');

    answer({ outlets: [outlet('a'), outlet('b', { isAcceptingOrders: false })], sections: [] });
    await settle();
    expect(loadingShown()).toBe(false);
    expect(texts()).toEqual(expect.arrayContaining(['2 restaurants near you', 'Kitchen a', 'Kitchen b', 'Closed']));
  });

  it('keeps the sections in the admin order and hides services that have not started', async () => {
    const a = outlet('a');
    request.mockResolvedValueOnce({
      outlets: [a],
      sections: [
        section('row', 'Loved nearby', { cards: [{ outlet: a }] }),
        section('shortcuts', '', { shortcuts: [{ title: 'FOOD', image: '', action: 'food' }, { title: 'SCENES', image: '', action: 'scenes' }] }),
        section('rail', 'Great offers'),
        section('row', 'Late night', { cards: [{ outlet: a }] }),
      ],
    });
    await open();
    const shown = texts();
    const places = ['Loved nearby', 'Great offers', 'Late night', '1 restaurant near you'].map(title => shown.indexOf(title));
    expect(places).not.toContain(-1);
    expect(places).toEqual([...places].sort((x, y) => x - y));
    expect(shown).not.toContain('SCENES');
  });

  it.each([
    ['offline', 0, 'No internet connection'],
    ['a server fault', 500, 'Something went wrong'],
  ])('shows one error for %s, not an empty list', async (_name, status, title) => {
    request.mockRejectedValue(new ApiError('failed', status));
    await open();
    expect(texts().filter(text => text === title)).toHaveLength(1);
    expect(texts().join(' ')).not.toMatch(/No restaurants|No kitchens|near you/);

    request.mockReset();
    request.mockResolvedValue({ outlets: [outlet('a')], sections: [] });
    await press('Try again');
    expect(texts()).toContain('Kitchen a');
    expect(texts()).not.toContain(title);
  });

  it('keeps the last list and says so when a refresh fails offline', async () => {
    request.mockResolvedValueOnce({ outlets: [outlet('a')], sections: [] });
    await open();
    request.mockRejectedValue(new ApiError('failed', 0));
    act(() => renderer.root.findByType('RefreshControl' as any).props.onRefresh());
    await settle();
    expect(texts()).toContain('Kitchen a');
    expect(texts()).toContain('You’re offline. Showing what we last loaded.');
    expect(texts()).not.toContain('No internet connection');
  });

  it('says so when the address has no restaurants', async () => {
    request.mockResolvedValue({ outlets: [], sections: [] });
    await open();
    expect(texts()).toContain('No restaurants at this address');
    expect(texts()).not.toContain('Something went wrong');
  });

  it('grocery shows what the shops sell, filters by it, and says that checkout is not open yet', async () => {
    request.mockResolvedValue({ outlets: [outlet('a', { vertical: 'grocery' }), outlet('b', { vertical: 'grocery' })], sections: [], categoriesByOutlet: { a: ['Dairy', 'Staples'], b: ['Staples'] } });
    act(() => { renderer = TestRenderer.create(<SectionProvider section="grocery"><HomeScreen onSelectOutlet={jest.fn()} onOpenSearch={jest.fn()} /></SectionProvider>); });
    await settle();
    expect(texts()).toEqual(expect.arrayContaining(['Shop by category', 'Browse and build your cart. Grocery checkout is coming soon.', '2 grocery shops near you']));
    expect(texts().indexOf('Staples')).toBeLessThan(texts().indexOf('Dairy'));
    await press('Dairy');
    expect(texts()).toContain('Kitchen a');
    expect(texts()).not.toContain('Kitchen b');
    await press('Dairy');
    expect(texts()).toContain('Kitchen b');
  });

  it('filters to open restaurants with the chip', async () => {
    request.mockResolvedValue({ outlets: [outlet('a'), outlet('b', { isAcceptingOrders: false })], sections: [] });
    await open();
    await press('Open now');
    expect(texts()).toContain('Kitchen a');
    expect(texts()).not.toContain('Kitchen b');
  });
});
