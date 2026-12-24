import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { RateOrderModal } from './RateOrderModal';
import { getOrderFeedback } from '../api/feedback';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
jest.mock('react-native', () => ({
  ...jest.requireActual('../../test/animated-mock.js'),
  View: 'View', Text: 'Text', TextInput: 'TextInput', TouchableOpacity: 'TouchableOpacity',
  Modal: 'Modal', ScrollView: 'ScrollView', ActivityIndicator: 'ActivityIndicator',
  Platform: { OS: 'ios' }, StyleSheet: { create: (value: any) => value },
  useWindowDimensions: () => ({ width: 360, height: 800 }),
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('../api/feedback', () => ({ FEEDBACK_ISSUES: [], getOrderFeedback: jest.fn(), submitOrderFeedback: jest.fn() }));

it('ignores an old order response after opening feedback for another order', async () => {
  let resolveFirst!: (value: any) => void;
  (getOrderFeedback as jest.Mock)
    .mockImplementationOnce(() => new Promise(resolve => { resolveFirst = resolve; }))
    .mockResolvedValueOnce({ foodRating: 5, deliveryRating: null, comment: 'Second order feedback' });
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => { renderer = TestRenderer.create(<RateOrderModal visible orderId="first" onClose={jest.fn()} />); });
  await act(async () => { renderer.update(<RateOrderModal visible orderId="second" onClose={jest.fn()} />); });
  await act(async () => { resolveFirst({ foodRating: 1, deliveryRating: null, comment: 'Old order feedback' }); });
  const text = renderer.root.findAllByType('Text' as any).map(node => [].concat(node.props.children).join(' ')).join(' ');
  expect(text).toContain('Second order feedback');
  expect(text).not.toContain('Old order feedback');
  act(() => renderer.unmount());
});
