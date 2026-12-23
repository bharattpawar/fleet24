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
  formTitle: 'Register your restaurant',
  documentsNotice: 'Keep your FSSAI licence, PAN and bank details ready. Fleet24 checks them before your restaurant opens.',
  detailsTitle: 'About your restaurant',
  name: 'Restaurant name',
  locationTitle: 'Where is your restaurant?',
  suspendedTitle: 'Your restaurant is stopped',
  suspended: 'Customers cannot order from you now. Please contact Fleet24 to start again.',
  opens: 'Your restaurant opens',
  opensHint: 'Add your menu here and start taking orders.',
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

  formTitle: 'Register your grocery shop',
  documentsNotice: 'Keep your FSSAI licence, PAN and bank details ready. Fleet24 checks them before your shop opens.',
  detailsTitle: 'About your shop',
  name: 'Shop name',
  locationTitle: 'Where is your shop?',
  suspendedTitle: 'Your shop is stopped',
  suspended: 'Customers cannot order from you now. Please contact Fleet24 to start again.',
  opens: 'Your shop opens',
  opensHint: 'Add your items here and start taking orders.',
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
