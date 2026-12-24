import { notificationTarget } from './notificationLink';

describe('notificationTarget', () => {
  it('opens the page an admin chose', () => {
    expect(notificationTarget({ type: 'announcement', link: 'grocery' })).toEqual({ page: 'grocery' });
    expect(notificationTarget({ type: 'announcement', link: 'outlet', outletId: 'o1' })).toEqual({ page: 'outlet', outletId: 'o1' });
  });

  it('opens Orders for an order update', () => {
    expect(notificationTarget({ type: 'order_accepted', orderId: 'x' })).toEqual({ page: 'orders' });
  });

  it('ignores data it does not know', () => {
    expect(notificationTarget(undefined)).toBeNull();
    expect(notificationTarget({ type: 'announcement', link: 'https://example.com' })).toBeNull();
    expect(notificationTarget({ type: 'announcement', link: 'outlet' })).toBeNull();
  });
});
