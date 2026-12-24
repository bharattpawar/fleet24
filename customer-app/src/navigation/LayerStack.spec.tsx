import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const mockBack: { press: (() => boolean) | null; exits: number } = { press: null, exits: 0 };
/** Animations wait here until the test finishes them. */
const mockRunning: { value: any; toValue: number; done?: (result: { finished: boolean }) => void }[] = [];
jest.mock('react-native', () => {
  const base = jest.requireActual('../../test/react-native-mock.js');
  return {
    ...base,
    Platform: { OS: 'android', select: (options: any) => options.android ?? options.default },
    BackHandler: {
      addEventListener: (_: string, handler: () => boolean) => {
        mockBack.press = handler;
        return { remove: () => { mockBack.press = null; } };
      },
    },
    Animated: {
      ...base.Animated,
      timing: (value: any, { toValue }: { toValue: number }) => {
        const animation: (typeof mockRunning)[number] = { value, toValue };
        return {
          start: (done: any) => { animation.done = done; mockRunning.push(animation); },
          stop: () => {
            const index = mockRunning.indexOf(animation);
            if (index < 0) return;
            mockRunning.splice(index, 1);
            animation.done?.({ finished: false });
          },
        };
      },
    },
  };
});

import { ActiveProvider, LayerStack, useIsActive, type Layer } from './LayerStack';
import { useAndroidBack } from '../hooks/useAndroidBack';

const finishAnimations = () => act(() => {
  for (const animation of mockRunning.splice(0)) {
    animation.value.setValue(animation.toValue);
    animation.done?.({ finished: true });
  }
});
const pressBack = () => act(() => { if (!mockBack.press?.()) mockBack.exits += 1; });

const mounts: Record<string, number> = {};
const handled: string[] = [];
let innerSteps: Record<string, number> = {};
function Screen({ name }: { name: string }) {
  const active = useIsActive();
  React.useEffect(() => {
    mounts[name] = (mounts[name] ?? 0) + 1;
    return () => { mounts[name] -= 1; };
  }, [name]);
  useAndroidBack(() => {
    if (!innerSteps[name]) return false;
    innerSteps[name] -= 1;
    handled.push(name);
    return true;
  });
  return React.createElement('Screen', { name, active });
}

let setOpen: (open: { outlet?: boolean; cart?: boolean; outletId?: string }) => void;
function App() {
  const [state, update] = React.useState({ outlet: false, cart: false, outletId: 'a' });
  React.useEffect(() => { setOpen = (next) => act(() => update((current) => ({ ...current, ...next }))); }, []);
  useAndroidBack(() => {
    if (state.cart) { handled.push('close cart'); update({ ...state, cart: false }); return true; }
    if (state.outlet) { handled.push('close outlet'); update({ ...state, outlet: false }); return true; }
    return false;
  }, { shell: true });
  const layers: Layer[] = [
    { id: 'outlet', open: state.outlet, from: 'right', render: () => <Screen key={state.outletId} name={`outlet-${state.outletId}`} /> },
    { id: 'cart', open: state.cart, from: 'bottom', render: () => <Screen name="cart" /> },
  ];
  return <LayerStack layers={layers}><Screen name="home" /></LayerStack>;
}

let renderer: TestRenderer.ReactTestRenderer;
const shown = () => Object.fromEntries(renderer.root.findAllByType('Screen' as any).map(({ props }) => [props.name, props.active]));

beforeEach(() => {
  Object.keys(mounts).forEach((name) => delete mounts[name]);
  handled.length = 0;
  mockRunning.length = 0;
  mockBack.exits = 0;
  innerSteps = {};
  act(() => { renderer = TestRenderer.create(<App />); });
});
afterEach(() => act(() => renderer.unmount()));

describe('LayerStack', () => {
  it('keeps the base mounted, and only the top layer is active', () => {
    expect(shown()).toEqual({ home: true });
    setOpen({ outlet: true });
    expect(shown()).toEqual({ home: false, 'outlet-a': true });
    setOpen({ cart: true });
    expect(shown()).toEqual({ home: false, 'outlet-a': false, cart: true });
    expect(mounts.home).toBe(1);
  });

  it('hides covered screens from touch and screen readers', () => {
    setOpen({ outlet: true, cart: true });
    const covered = renderer.root.findAll((node) => typeof node.type === 'string' && node.props.importantForAccessibility === 'no-hide-descendants');
    expect(covered).toHaveLength(2);
    covered.forEach(({ props }) => expect([props.pointerEvents, props.accessibilityElementsHidden, props['aria-hidden']]).toEqual(['none', true, true]));
  });

  it('keeps a closing layer until its exit ends, while the screen below is active again', () => {
    setOpen({ outlet: true });
    finishAnimations();
    setOpen({ outlet: false });
    expect(shown()).toEqual({ home: true, 'outlet-a': false });
    finishAnimations();
    expect(shown()).toEqual({ home: true });
    expect(mounts['outlet-a']).toBe(0);
  });

  it('survives fast opening and closing, and leaves nothing behind', () => {
    for (let i = 0; i < 10; i += 1) {
      setOpen({ outlet: true, outletId: String(i) });
      setOpen({ outlet: false });
    }
    setOpen({ outlet: true, outletId: 'last' });
    finishAnimations();
    expect(shown()).toEqual({ home: false, 'outlet-last': true });
    setOpen({ outlet: false });
    finishAnimations();
    expect(Object.entries(mounts).filter(([, count]) => count > 0)).toEqual([['home', 1]]);
  });
});

describe('Android back', () => {
  it('takes the inner step of the top layer first, then the layers from the top, then the app closes', () => {
    setOpen({ outlet: true, cart: true });
    finishAnimations();
    innerSteps = { home: 1, 'outlet-a': 1, cart: 1 };
    for (let i = 0; i < 6; i += 1) pressBack();
    expect(handled).toEqual(['cart', 'close cart', 'outlet-a', 'close outlet', 'home']);
    expect(mockBack.exits).toBe(1);
  });

  it('ignores a screen that is mounted but covered', () => {
    act(() => renderer.unmount());
    innerSteps = { hidden: 1 };
    act(() => { renderer = TestRenderer.create(<ActiveProvider active={false}><Screen name="hidden" /></ActiveProvider>); });
    expect(mockBack.press).toBeNull();
  });
});
