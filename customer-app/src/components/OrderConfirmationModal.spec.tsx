(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

jest.mock('react-native', () => ({
  ...jest.requireActual('../../test/animated-mock.js'),
  View: 'View',
  Text: 'Text',
  ScrollView: 'ScrollView',
  StyleSheet: { create: (s: any) => s },
}));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('./Button', () => ({ Button: 'Button' }));
const mockSuccess = jest.fn();
jest.mock('../utils/haptics', () => ({ success: () => mockSuccess() }));

import { OrderConfirmationModal, type ConfirmedOrderDetails } from './OrderConfirmationModal';

const order = (paymentStatus: string, status: string): ConfirmedOrderDetails => ({
  id: 'o1', orderNumber: 'F24-1', status, paymentStatus, totalPayable: '52.50', itemTotal: '50.00', deliveryFee: '0.00', taxAmount: '2.50',
  restaurantName: 'Kulcha Hub', outletName: 'Alpha', deliveryAddress: { addressLine1: 'Flat 1' }, itemCount: 1, placedAt: '2026-12-01T10:00:00Z',
});
const show = (details: ConfirmedOrderDetails, onTrackOrder?: () => void) => {
  let r!: TestRenderer.ReactTestRenderer;
  act(() => { r = TestRenderer.create(<OrderConfirmationModal visible order={details} onTrackOrder={onTrackOrder} onViewOrders={jest.fn()} onClose={jest.fn()} />); });
  return {
    text: r.root.findAllByType('Text' as any).map((t) => [].concat(t.props.children).join('')).join(' | '),
    buttons: r.root.findAllByType('Button' as any).map((b) => b.props.title),
  };
};

beforeEach(() => mockSuccess.mockClear());

it('celebrates an order whose payment the server captured', () => {
  const { text, buttons } = show(order('captured', 'placed'), jest.fn());
  expect(text).toContain('Order placed');
  expect(text).toContain('Paid | ₹52.50');
  expect(buttons).toEqual(['Track order', 'Back to home']);
  expect(mockSuccess).toHaveBeenCalledTimes(1);
});

it.each([['pending', 'pending_payment'], ['authorized', 'placed'], ['captured', 'pending_payment']])('stays calm while the payment is %s and the order %s', (payment, status) => {
  const { text, buttons } = show(order(payment, status));
  expect(text).toContain('Payment being confirmed');
  expect(text).not.toMatch(/Order placed|Paid|testing mode/);
  expect(buttons).toEqual(['View orders', 'Back to home']);
  expect(mockSuccess).not.toHaveBeenCalled();
});
