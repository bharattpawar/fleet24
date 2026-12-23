/** Restaurants and grocery shops use the same screens. Only the words here, and pack size, differ. */
export type PartnerVertical = 'restaurant' | 'grocery';

const restaurant = {
  // Navigation
  ordersTab: 'Kitchen',
  ordersIcon: 'restaurant-outline',
  ordersIconActive: 'restaurant',
  itemsTab: 'Menu and stock',
  itemsTabShort: 'Menu',
  itemsIcon: 'fast-food-outline',
  itemsIconActive: 'fast-food',
  operations: 'Restaurant partner',

  // Orders
  preparing: 'Preparing',
  ready: 'Ready',
  readyColumn: 'Ready for pickup',
  startPreparing: 'Start preparing',
  markReady: 'Mark ready',
  acceptedHint: 'Accepted and ready for the kitchen',
  startHint: 'Start preparing when the kitchen begins.',
  readyHint: 'Mark ready once everything is packed.',
  preparingEmpty: 'Accepted orders and orders being prepared will appear here.',
  historyEmpty: 'Orders that have left the kitchen will appear here.',
  connection: 'Kitchen connection',
  chooseOutlet: 'Choose a kitchen',
  rejectionReasons: ['Kitchen overload', 'Item out of stock', 'Kitchen closing soon', 'Power / equipment issue'],
  rejectionHint: 'Select a kitchen reason. Fleet24 will automatically initiate a refund.',

  // Items
  itemsTitle: 'Menu',
  item: 'dish',
  items: 'dishes',
  addItem: 'Add dish',
  searchItems: 'Search dishes',
  itemsFailed: 'Could not load the menu',
  noItems: 'No dishes here yet',
  noItemsHint: 'Add a dish, or choose another category.',
  noPhoto: 'No dish photo',
  editItem: 'Edit dish',
  newItem: 'New dish',
  itemName: 'Dish name',
  itemNameExample: 'e.g. Paneer Butter Masala',
  discountTitle: 'Discount on this dish',
  discountHint: 'Customers see the old price struck out. Your restaurant gives this discount.',
  foodType: 'Veg or non-veg',
  descriptionExample: 'Portion size, spice level, or key ingredients',
  createItem: 'Add dish',
  addCategory: 'New category',
  categoryExample: 'e.g. Starters, Tandoor, Rice Bowls, Beverages',

  // Outlets and profile
  crew: 'Kitchen staff',
  partner: 'Restaurant partner',
  canPrepare: 'Start preparing orders and mark them ready',
  canStock: 'Mark dishes available or sold out',
  canEditItems: 'Add dishes and change prices',
  version: 'Fleet24 Kitchen, version 1.0.0',

  // Registration and application status
  heroTitle: 'Your kitchen.\nA new beginning.',
  heroText: 'Bring your food to more people. Tell us about your restaurant and we’ll help you get ready for your first order.',
  formEyebrow: 'LET’S BUILD YOUR RESTAURANT PROFILE',
  formTitle: 'Register your restaurant',
  formHint: 'A few details now. Great food on the way.',
  documentsNotice: 'Keep your FSSAI licence, PAN and bank details handy. Our team reviews your application before your kitchen goes live.',
  detailsTitle: 'Meet your restaurant',
  detailsHint: 'The name and flavours your customers will discover.',
  name: 'Restaurant name',
  locationTitle: 'Put your kitchen on the map',
  ownerTitle: 'The person behind the food',
  notApproved: 'Our team could not approve your restaurant. Fix the details and submit again.',
  suspendedTitle: 'Restaurant suspended',
  suspended: 'Your restaurant is paused on Fleet24. Please contact the Fleet24 team to resolve it.',
  underReview: 'Thanks for registering. Our team is verifying your FSSAI, PAN and bank details and may call you. Once approved, this screen opens your kitchen and you can add your menu.',
  suspendedHero: 'Let’s get your\nkitchen back.',
  reviewHero: 'Good things\nare cooking.',
  reviewText: 'Your restaurant journey, one step at a time. Find your latest application update here.',
  applicationHint: 'Restaurant partner onboarding',
  submitted: 'Your restaurant details have been submitted.',
  opens: 'Your kitchen opens',
  opensHint: 'Once approved, you can add your menu and get ready for orders.',
};

export type PartnerWording = typeof restaurant;

const grocery: PartnerWording = {
  ordersTab: 'Orders',
  ordersIcon: 'basket-outline',
  ordersIconActive: 'basket',
  itemsTab: 'Items and stock',
  itemsTabShort: 'Items',
  itemsIcon: 'pricetags-outline',
  itemsIconActive: 'pricetags',
  operations: 'Grocery partner',

  preparing: 'Packing',
  ready: 'Packed',
  readyColumn: 'Packed, ready for pickup',
  startPreparing: 'Start packing',
  markReady: 'Mark packed',
  acceptedHint: 'Accepted and ready to pack',
  startHint: 'Start packing when you are ready.',
  readyHint: 'Mark packed once every item is in. A rider is called only after that.',
  preparingEmpty: 'Accepted orders and orders being packed will appear here.',
  historyEmpty: 'Orders that have left the shop will appear here.',
  connection: 'Shop connection',
  chooseOutlet: 'Choose a shop',
  rejectionReasons: ['Too many orders', 'Item out of stock', 'Shop closing soon', 'Power / equipment issue'],
  rejectionHint: 'Select a reason. Fleet24 will automatically initiate a refund.',

  itemsTitle: 'Items',
  item: 'item',
  items: 'items',
  addItem: 'Add item',
  searchItems: 'Search items',
  itemsFailed: 'Could not load your items',
  noItems: 'No items here yet',
  noItemsHint: 'Add an item, or choose another category.',
  noPhoto: 'No item photo',
  editItem: 'Edit item',
  newItem: 'New item',
  itemName: 'Item name',
  itemNameExample: 'e.g. Toned milk',
  discountTitle: 'Discount on this item',
  discountHint: 'Customers see the old price struck out. Your shop gives this discount.',
  foodType: 'Veg or non-veg (choose veg for things that are not food)',
  descriptionExample: 'Brand, variety or storage notes',
  createItem: 'Add item',
  addCategory: 'New category',
  categoryExample: 'e.g. Fruits & Vegetables, Dairy, Atta & Rice, Snacks',

  crew: 'Shop staff',
  partner: 'Grocery partner',
  canPrepare: 'Start packing orders and mark them packed',
  canStock: 'Mark items available or sold out',
  canEditItems: 'Add items and change prices',
  version: 'Fleet24 Grocery, version 1.0.0',

  heroTitle: 'Your shop.\nA new beginning.',
  heroText: 'Bring your shop to more people nearby. Tell us about it and we’ll help you get ready for your first order.',
  formEyebrow: 'LET’S BUILD YOUR SHOP PROFILE',
  formTitle: 'Register your grocery shop',
  formHint: 'A few details now. More orders on the way.',
  documentsNotice: 'Keep your FSSAI licence, PAN and bank details handy. Our team reviews your application before your shop goes live.',
  detailsTitle: 'Meet your shop',
  detailsHint: 'The name your customers will discover.',
  name: 'Shop name',
  locationTitle: 'Put your shop on the map',
  ownerTitle: 'The person behind the shop',
  notApproved: 'Our team could not approve your shop. Fix the details and submit again.',
  suspendedTitle: 'Shop suspended',
  suspended: 'Your shop is paused on Fleet24. Please contact the Fleet24 team to resolve it.',
  underReview: 'Thanks for registering. Our team is verifying your FSSAI, PAN and bank details and may call you. Once approved, this screen opens your shop and you can add your items.',
  suspendedHero: 'Let’s get your\nshop back.',
  reviewHero: 'Good things\nare on the way.',
  reviewText: 'Your shop’s journey, one step at a time. Find your latest application update here.',
  applicationHint: 'Grocery partner onboarding',
  submitted: 'Your shop details have been submitted.',
  opens: 'Your shop opens',
  opensHint: 'Once approved, you can add your items and get ready for orders.',
};

/** Older servers send no vertical: those partners are restaurants. */
export const partnerWording = (vertical?: PartnerVertical | null): PartnerWording => (vertical === 'grocery' ? grocery : restaurant);

/** Board column title: a grocery shop packs orders instead of preparing them. */
export function boardLabel(key: 'placed' | 'preparing' | 'ready_for_pickup', vertical?: PartnerVertical): string {
  const words = partnerWording(vertical);
  return key === 'placed' ? 'New' : key === 'preparing' ? words.preparing : words.readyColumn;
}

/** Longest pack size the server accepts, e.g. "500 g". */
export const MAX_PACK_SIZE = 30;
