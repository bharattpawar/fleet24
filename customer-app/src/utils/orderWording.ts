/** Words that differ between a restaurant order and a grocery order, where a rider shops for the items. */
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
  accepted: 'Order Accepted',
  preparing: 'Items Being Collected',
  preparingBadge: 'Collecting your items',
  finished: 'Your groceries are here',
  onTheWay: 'Your groceries are on their way',
  atPickup: 'Your rider is at the shop',
  call: 'Call Fleet24',
  pickupSteps: [
    { label: 'Heading to Shop', desc: 'Your partner accepted the order' },
    { label: 'At the Shop', desc: 'Partner is buying your items' },
    { label: 'Items Collected', desc: 'Groceries are out for doorstep delivery' },
  ],
  rated: 'Groceries',
  ratingQuestion: 'How were the groceries?',
  ratingLabel: 'Grocery rating',
  ratingHint: 'Tap a star to rate the groceries.',
  quality: 'Item quality',
} as const;

/** Older servers send no vertical: those orders are restaurant orders. */
export const orderWording = (vertical?: OrderVertical) => (vertical === 'grocery' ? grocery : restaurant);
