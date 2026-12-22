/** Words that differ between a restaurant order and a grocery order, which the shop packs before a rider is sent. */
export type OrderVertical = 'restaurant' | 'grocery';

const restaurant = {
  icon: 'restaurant-outline',
  accepted: 'Accepted by Restaurant',
  preparing: 'Food Being Prepared',
  preparingBadge: 'Preparing food',
  finished: 'Enjoy your meal',
  onTheWay: 'Your food is on its way',
  atPickup: 'Your rider is at the kitchen',
  call: 'Call restaurant',
  pickupSteps: [
    { label: 'Heading to Kitchen', desc: 'Your partner accepted the pickup' },
    { label: 'At Restaurant', desc: 'Partner arrived at food counter' },
    { label: 'Order Picked Up', desc: 'Food is out for doorstep delivery' },
  ],
  rated: 'Food',
  ratingQuestion: 'How was the food?',
  ratingLabel: 'Food rating',
  ratingHint: 'Tap a star to rate the food.',
  quality: 'Food quality',
} as const;

const grocery = {
  icon: 'basket-outline',
  accepted: 'Accepted by Shop',
  preparing: 'Order Being Packed',
  preparingBadge: 'Packing your order',
  finished: 'Your groceries are here',
  onTheWay: 'Your groceries are on their way',
  atPickup: 'Your rider is at the shop',
  call: 'Call shop',
  pickupSteps: [
    { label: 'Heading to Shop', desc: 'Your partner accepted the pickup' },
    { label: 'At the Shop', desc: 'Partner is collecting your packed order' },
    { label: 'Order Picked Up', desc: 'Groceries are out for doorstep delivery' },
  ],
  rated: 'Groceries',
  ratingQuestion: 'How were the groceries?',
  ratingLabel: 'Grocery rating',
  ratingHint: 'Tap a star to rate the groceries.',
  quality: 'Item quality',
} as const;

/** Older servers send no vertical: those orders are restaurant orders. */
export const orderWording = (vertical?: OrderVertical) => (vertical === 'grocery' ? grocery : restaurant);

/**
 * What the customer reads while no rider is assigned. Grocery riders are only looked for once the
 * order is packed, so until then the customer is told about the shop instead.
 */
export function waitingForRider(vertical: OrderVertical | undefined, orderStatus: string): { headline: string; note: string } {
  if (vertical === 'grocery' && ['placed', 'confirmed', 'preparing'].includes(orderStatus)) {
    return {
      headline: orderStatus === 'placed' ? 'Waiting for the shop to accept' : 'The shop is packing your order',
      note: 'We will find a delivery partner as soon as your order is packed.',
    };
  }
  return { headline: 'Finding your delivery partner', note: 'Assigning nearby delivery partner...' };
}
