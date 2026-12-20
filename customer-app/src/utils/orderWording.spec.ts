import { orderWording } from './orderWording';

describe('order wording', () => {
  it('never describes a grocery order as a restaurant order', () => {
    expect(JSON.stringify(orderWording('grocery'))).not.toMatch(/restaurant|kitchen|food|meal/i);
  });

  it('treats an order without a vertical as a restaurant order', () => {
    expect(orderWording(undefined)).toBe(orderWording('restaurant'));
    expect(orderWording().accepted).toBe('Accepted by Restaurant');
  });
});
