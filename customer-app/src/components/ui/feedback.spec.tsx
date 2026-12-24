import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { Alert } from 'react-native';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('react-native', () => ({
  ...jest.requireActual('../../../test/react-native-mock.js'),
  Alert: { alert: jest.fn() },
  useWindowDimensions: () => ({ width: 360, height: 800 }),
}));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

import { confirm, ConfirmSheetHost } from './ConfirmSheet';
import { showToast, ToastHost } from './Toast';

let renderer: TestRenderer.ReactTestRenderer | null = null;
const mount = (element: React.ReactElement) => act(() => { renderer = TestRenderer.create(element); });
const texts = () => renderer!.root.findAllByType('Text' as any).map((text) => [].concat(text.props.children).join(''));
const press = (label: string) => act(() => {
  renderer!.root.findAllByType('TouchableOpacity' as any)
    .find((button) => button.findAllByType('Text' as any).some((text) => text.props.children === label))!.props.onPress();
});

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  act(() => renderer?.unmount());
  renderer = null;
  jest.useRealTimers();
  (Alert.alert as jest.Mock).mockClear();
});

describe('ConfirmSheet', () => {
  const ask = () => {
    const onConfirm = jest.fn();
    mount(<ConfirmSheetHost />);
    act(() => confirm({ title: 'Replace Cart?', message: 'Clear it?', confirmLabel: 'Clear & Add', destructive: true, onConfirm }));
    return onConfirm;
  };

  it('shows the question with the safe choice last, and confirms once', () => {
    const onConfirm = ask();
    expect(texts()).toEqual(['Replace Cart?', 'Clear it?', 'Clear & Add', 'Cancel']);
    press('Clear & Add');
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(renderer!.root.findAllByType('Modal' as any)).toHaveLength(0);
    expect(Alert.alert).not.toHaveBeenCalled();
  });

  it('Cancel, the backdrop and Android back all close it without confirming', () => {
    const closers = [
      () => press('Cancel'),
      () => act(() => { renderer!.root.findAllByProps({ accessibilityLabel: 'Close' })[0].props.onPress(); }),
      () => act(() => { renderer!.root.findByType('Modal' as any).props.onRequestClose(); }),
    ];
    for (const close of closers) {
      const onConfirm = ask();
      close();
      expect(renderer!.root.findAllByType('Modal' as any)).toHaveLength(0);
      expect(onConfirm).not.toHaveBeenCalled();
      act(() => renderer!.unmount());
    }
  });

  it('claims a touch on its top at once, and closes when dragged far enough', () => {
    const onConfirm = ask();
    const top = renderer!.root.findAll((node) => (node.type as any) === 'View' && node.props.onPanResponderRelease)[0].props;
    expect(top.onStartShouldSetPanResponder()).toBe(true); // Android sends no moves otherwise
    act(() => top.onPanResponderRelease({}, { dy: 40, vy: 0.1 }));
    expect(renderer!.root.findAllByType('Modal' as any)).toHaveLength(1);
    act(() => top.onPanResponderRelease({}, { dy: 120, vy: 0.1 }));
    expect(renderer!.root.findAllByType('Modal' as any)).toHaveLength(0);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('asks through the system dialog when no host is mounted', () => {
    confirm({ title: 'Replace Cart?', message: 'Clear it?', confirmLabel: 'Clear & Add', destructive: true, onConfirm: jest.fn() });
    const [title, message, choices] = (Alert.alert as jest.Mock).mock.calls[0];
    expect([title, message, choices.map((choice: any) => choice.text)]).toEqual(['Replace Cart?', 'Clear it?', ['Cancel', 'Clear & Add']]);
  });
});

describe('Toast', () => {
  const wait = (ms: number) => act(() => { jest.advanceTimersByTime(ms); });

  it('a new toast replaces the old one and gets its full time', () => {
    mount(<ToastHost bottom={0} />);
    act(() => showToast({ message: 'First' }));
    wait(2000);
    act(() => showToast({ title: 'Second', message: 'Why' }));
    expect(texts()).toEqual(['Second', 'Why']);
    wait(2000);
    expect(texts()).toEqual(['Second', 'Why']);
    wait(1000);
    expect(texts()).toEqual([]);
  });

  it('stays longer with an action, and closes when that is used', () => {
    const onPress = jest.fn();
    mount(<ToastHost bottom={0} />);
    act(() => showToast({ message: 'Saved', action: { label: 'View', onPress } }));
    wait(4000);
    press('View');
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(texts()).toEqual([]);
  });

  it('closes on a tap', () => {
    mount(<ToastHost bottom={0} />);
    act(() => showToast({ message: 'Saved' }));
    press('Saved');
    expect(texts()).toEqual([]);
  });

  it('is never lost: with no host it is a system dialog', () => {
    showToast({ title: 'Unable to add item', message: 'Sold out' });
    expect(Alert.alert).toHaveBeenCalledWith('Unable to add item', 'Sold out');
  });
});
