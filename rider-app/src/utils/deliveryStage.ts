export type OrderVertical = 'restaurant' | 'grocery';

const RESTAURANT_PICKUP = {
  place: 'Restaurant',
  icon: 'restaurant',
  arrived: 'At Restaurant',
  eyebrow: 'PICK UP FROM KITCHEN',
  section: 'RESTAURANT PICKUP',
  call: 'Call restaurant',
  noMap: 'This restaurant has no map location. Call the restaurant for directions.',
  newOrder: 'Head to the restaurant for pickup.',
  confirmArrival: 'CONFIRM ARRIVAL AT RESTAURANT',
  confirmPickup: 'CONFIRM FOOD PICKED UP',
};

const SHOP_PICKUP: typeof RESTAURANT_PICKUP = {
  place: 'Shop',
  icon: 'basket',
  arrived: 'At Shop',
  eyebrow: 'PICK UP FROM SHOP',
  section: 'SHOP PICKUP',
  call: 'Call shop',
  noMap: 'This shop has no map location. Call the shop for directions.',
  newOrder: 'Head to the shop for pickup.',
  confirmArrival: 'CONFIRM ARRIVAL AT SHOP',
  confirmPickup: 'CONFIRM ORDER PICKED UP',
};

/** Grocery orders run through the same steps as food; only the pickup words change. */
export const pickupWording = (vertical?: OrderVertical) => (vertical === 'grocery' ? SHOP_PICKUP : RESTAURANT_PICKUP);

/** The rider's next step for an active delivery, and the button text for it. */
export type DeliveryStageAction = 'arrive_restaurant' | 'pickup' | 'arrive_customer' | 'mark_delivered';

export interface DeliveryStageStep {
  action: DeliveryStageAction;
  label: string;
}

/**
 * No OTP: at the customer's door the rider marks the order delivered, or the customer taps
 * "I got my order" in their app. Either one completes it.
 */
export function nextDeliveryStep(status: string | undefined | null, vertical?: OrderVertical): DeliveryStageStep | null {
  const words = pickupWording(vertical);
  switch ((status || 'accepted').toLowerCase()) {
    case 'assigned':
    case 'accepted':
      return { action: 'arrive_restaurant', label: words.confirmArrival };
    case 'at_restaurant':
      return { action: 'pickup', label: words.confirmPickup };
    case 'picked_up':
      return { action: 'arrive_customer', label: 'CONFIRM ARRIVAL AT CUSTOMER' };
    case 'arrived_customer':
      return { action: 'mark_delivered', label: 'MARK DELIVERED' };
    default:
      return null;
  }
}
