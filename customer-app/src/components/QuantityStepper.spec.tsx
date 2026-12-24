import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { QuantityStepper } from './QuantityStepper';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let renderer: TestRenderer.ReactTestRenderer;
const buttons = () => renderer.root.findAllByType('TouchableOpacity' as any);
const labels = () => buttons().map((button) => button.props.accessibilityLabel);
const texts = () => renderer.root.findAllByType('Text' as any).map((text) => [].concat(text.props.children).join(''));
const press = (label: string) => act(() => { buttons().find((button) => button.props.accessibilityLabel === label)!.props.onPress(); });

/** Behaves like the optimistic cart: a tap changes the quantity at once. */
function Dish({ start = 0, ...rest }: { start?: number; unavailableLabel?: string; disabled?: boolean }) {
  const [quantity, setQuantity] = React.useState(start);
  return (
    <QuantityStepper
      itemName="Kulcha"
      quantity={quantity}
      onAdd={() => setQuantity(1)}
      onIncrement={() => setQuantity((value) => value + 1)}
      onDecrement={() => setQuantity((value) => value - 1)}
      {...rest}
    />
  );
}
const mount = (element: React.ReactElement) => act(() => { renderer = TestRenderer.create(element); });
afterEach(() => act(() => renderer.unmount()));

it('ADD becomes a stepper in the same box, and goes back to ADD at zero', () => {
  mount(<Dish />);
  const box = () => (renderer.toJSON() as TestRenderer.ReactTestRendererJSON).props.style;
  const before = JSON.stringify(box());
  expect(labels()).toEqual(['Add Kulcha to cart']);

  press('Add Kulcha to cart');
  expect(labels()).toEqual(['Remove one Kulcha', 'Add one more Kulcha']);
  expect(texts()).toEqual(['−', '1', '+']);
  expect(JSON.stringify(box())).toBe(before);

  press('Remove one Kulcha');
  expect(texts()).toEqual(['ADD']);
});

it('counts every one of ten fast taps', () => {
  mount(<Dish start={1} />);
  for (let tap = 0; tap < 10; tap += 1) press('Add one more Kulcha');
  expect(texts()).toEqual(['−', '11', '+']);
});

it('says why an item cannot be added, with nothing to tap', () => {
  mount(<Dish unavailableLabel="Out of stock" />);
  expect(texts()).toEqual(['Out of stock']);
  expect(buttons()).toHaveLength(0);
});

it('passes on the disabled state', () => {
  mount(<Dish start={2} disabled />);
  expect(buttons().map((button) => button.props.disabled)).toEqual([true, true]);
});
