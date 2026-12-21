import { orderWording, waitingForRider } from './orderWording';

describe('order wording', () => {
  it('never describes a grocery order as a restaurant order', () => {
    expect(JSON.stringify(orderWording('grocery'))).not.toMatch(/restaurant|kitchen|food|meal/i);
  });

  it('says the shop packs a grocery order, with no rider shopping for it', () => {
    expect(orderWording('grocery').preparing).toBe('Order Being Packed');
    expect(JSON.stringify(orderWording('grocery'))).not.toMatch(/buying|collecting your items|call fleet24/i);
  });

  it('does not promise a rider before a grocery order is packed', () => {
    expect(waitingForRider('grocery', 'placed').headline).toBe('Waiting for the shop to accept');
    expect(waitingForRider('grocery', 'preparing').headline).toBe('The shop is packing your order');
    expect(waitingForRider('grocery', 'ready_for_pickup')).toEqual(waitingForRider(undefined, 'ready_for_pickup'));
    expect(waitingForRider(undefined, 'preparing').headline).toBe('Finding your delivery partner');
  });

  it('treats an order without a vertical as a restaurant order', () => {
    expect(orderWording(undefined)).toBe(orderWording('restaurant'));
    expect(orderWording().accepted).toBe('Accepted by Restaurant');
  });
});
