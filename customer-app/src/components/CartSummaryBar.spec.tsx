import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
let mockCart: any;
jest.mock('../context/CartContext', () => ({ useCart: () => mockCart }));

import { CartSummaryBar, TwoCartsContext } from './CartSummaryBar';

const cartOf = (itemCount: number, totalPayable: number, outletId = 'o1') => ({ outletId, restaurantName: 'Kulcha Hub', items: Array(itemCount).fill({}), itemCount, totalPayable });
const state = (cart: any, extra = {}) => ({ cart, isSyncing: false, guestSync: { unresolved: [] }, unconfirmedAdds: [], ...extra });
let renderer: TestRenderer.ReactTestRenderer;
const show = (next: any, twoCarts = false) => {
  mockCart = next;
  const element = <TwoCartsContext.Provider value={twoCarts}><CartSummaryBar onPress={() => undefined} /></TwoCartsContext.Provider>;
  act(() => { if (renderer) renderer.update(element); else renderer = TestRenderer.create(element); });
  return renderer.root.findAllByType('Text' as any).map((text) => [].concat(text.props.children).join(''));
};
afterEach(() => { act(() => renderer.unmount()); renderer = undefined as any; });

it('never shows an estimate: the last confirmed total stays until the server answers', () => {
  expect(show(state(null))).toEqual([]);
  expect(show(state(cartOf(1, 100), { isSyncing: true }))).toContain('Updating…'); // nothing confirmed yet
  expect(show(state(cartOf(1, 130)))).toContain('₹130');
  const syncing = show(state(cartOf(2, 230), { isSyncing: true }));
  expect(syncing).toContain('2 ITEMS');
  expect(syncing).toContain('₹130');
  expect(syncing).not.toContain('₹230');
  expect(show(state(cartOf(2, 245)))).toContain('₹245');
});

it('does not carry a total over to another cart', () => {
  show(state(cartOf(1, 130)));
  expect(show(state(cartOf(1, 90, 'o2'), { isSyncing: true }))).toContain('Updating…');
  show(state(null));
  expect(show(state(cartOf(1, 130), { isSyncing: true }))).toContain('Updating…');
});

it('names the cart only when there are two, and asks for attention while an add is unknown', () => {
  expect(show(state(cartOf(1, 130))).join()).not.toContain('Kulcha Hub');
  expect(show(state(cartOf(1, 130)), true)).toContain('Food · Kulcha Hub');
  expect(show(state(cartOf(1, 130), { unconfirmedAdds: [{}] }))).toContain('Needs attention');
  expect(show(state(null, { unconfirmedAdds: [{}] }))).toContain('1 TO CONFIRM');
});
