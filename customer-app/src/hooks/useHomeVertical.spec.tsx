import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { VerticalSwitch } from '../components/home/VerticalSwitch';
import { useHomeVertical, VERTICAL_KEY } from './useHomeVertical';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
jest.mock('react-native', () => ({
  ...jest.requireActual('../../test/animated-mock.js'),
  View: 'View', Text: 'Text', TouchableOpacity: 'TouchableOpacity',
  Platform: { OS: 'ios' }, StyleSheet: { create: (styles: any) => styles },
}));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
const mockStore = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  getItemAsync: async (key: string) => mockStore.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => void mockStore.set(key, value),
  deleteItemAsync: async (key: string) => void mockStore.delete(key),
}));

function Home() {
  const { vertical, chooseVertical } = useHomeVertical();
  return <VerticalSwitch value={vertical} onChange={chooseVertical} />;
}
let renderer: TestRenderer.ReactTestRenderer;
const open = async () => { await act(async () => { renderer = TestRenderer.create(<Home />); }); };
const option = (label: string) => renderer.root.findByProps({ accessibilityLabel: `${label} section` });
const selected = (label: string) => option(label).props.accessibilityState.selected;

beforeEach(() => mockStore.clear());
afterEach(() => act(() => renderer.unmount()));

describe('Food | Grocery switch', () => {
  it('starts on Food when nothing was chosen before', async () => {
    await open();
    expect(selected('Food')).toBe(true);
    expect(selected('Grocery')).toBe(false);
  });

  it('remembers the choice the next time the app opens, in both directions', async () => {
    await open();
    await act(async () => option('Grocery').props.onPress());
    expect(mockStore.get(VERTICAL_KEY)).toBe('grocery');
    act(() => renderer.unmount());

    await open();
    expect(selected('Grocery')).toBe(true);
    await act(async () => option('Food').props.onPress());
    act(() => renderer.unmount());

    await open();
    expect(selected('Food')).toBe(true);
  });

  it('falls back to Food for an unknown saved value', async () => {
    mockStore.set(VERTICAL_KEY, 'pharmacy');
    await open();
    expect(selected('Food')).toBe(true);
  });
});
