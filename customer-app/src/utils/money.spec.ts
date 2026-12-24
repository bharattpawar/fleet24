import { billPrice, cardPrice } from './money';

it('never rounds paise away on a card', () => {
  expect(cardPrice(249)).toBe('₹249');
  expect(cardPrice(52.5)).toBe('₹52.50');
  expect(cardPrice(130.00000001)).toBe('₹130');
  expect(billPrice(249)).toBe('₹249.00');
});
