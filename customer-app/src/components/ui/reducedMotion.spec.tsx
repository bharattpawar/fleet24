import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { Animated } from 'react-native';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('../../theme/motion', () => ({ ...jest.requireActual('../../theme/motion'), useReducedMotion: () => true }));

import { QuantityStepper } from '../QuantityStepper';

it('with reduced motion the stepper changes at once and nothing is animated', () => {
  const timing = jest.spyOn(Animated, 'timing');
  const render = (quantity: number) => <QuantityStepper itemName="Kulcha" quantity={quantity} onAdd={jest.fn()} onIncrement={jest.fn()} onDecrement={jest.fn()} />;
  let renderer!: TestRenderer.ReactTestRenderer;
  const texts = () => renderer.root.findAllByType('Text' as any).map((text) => [].concat(text.props.children).join(''));
  act(() => { renderer = TestRenderer.create(render(0)); });
  act(() => renderer.update(render(1)));
  act(() => renderer.update(render(2)));
  expect(texts()).toEqual(['−', '2', '+']);
  act(() => { renderer.root.findAllByType('TouchableOpacity' as any)[1].props.onPressIn(); });
  act(() => renderer.update(render(0)));
  expect(texts()).toEqual(['ADD']);
  expect(timing).not.toHaveBeenCalled();
  act(() => renderer.unmount());
});
