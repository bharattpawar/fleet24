import type { Section } from '../api/section';

/** Words that differ between browsing restaurants and browsing grocery shops. */
interface Wording {
  search: { label: string; noun: string };
  searchItems: string;
  searchShops: string;
  listTitle: (count: number, near: boolean) => string;
  shop: string;
  shops: string;
  favouritesHint: string;
  photo: string;
  back: string;
  menuSearch: string;
  menuTitle: string;
  menuLoading: string;
  menuFailed: string;
  noItems: string;
  noItemsHint: string;
  icon: 'restaurant' | 'basket';
  emptyIcon: 'fast-food-outline' | 'basket-outline';
  cartTitle: string;
  cartEmptyHeader: string;
  cartEmpty: string;
  cartEmptyHint: (areas: string) => string;
  cartEmptyAction: string;
  cartHeader: string;
  cartEyebrow: string;
  notes: string;
  notesHint: string;
}

/** "3 restaurants near you"; without a location nothing is known to be near. */
const countedTitle = (noun: string) => (count: number, near: boolean) => {
  const plural = count === 1 ? noun : `${noun}s`;
  const text = count ? `${count} ${plural}` : plural[0].toUpperCase() + plural.slice(1);
  return near ? `${text} near you` : text;
};

const food: Wording = {
  search: { label: 'Search restaurants, dishes and cuisines', noun: 'a restaurant, dish or cuisine name.' },
  searchItems: 'Dishes',
  searchShops: 'Restaurants',
  listTitle: countedTitle('restaurant'),
  shop: 'kitchen',
  shops: 'restaurants',
  favouritesHint: 'Tap the heart on a restaurant to save it.',
  photo: 'food',
  back: 'Back to restaurants',
  menuSearch: 'Search items in this menu...',
  menuTitle: 'Explore the menu',
  menuLoading: 'Loading delicious menu...',
  menuFailed: 'Couldn’t load the menu',
  noItems: 'No matching dishes',
  noItemsHint: 'Try another dish name or category.',
  icon: 'restaurant',
  emptyIcon: 'fast-food-outline',
  cartTitle: 'Your cart',
  cartEmptyHeader: 'A good meal starts here',
  cartEmpty: 'Your cart is empty',
  cartEmptyHint: (areas: string) => `Find your next favourite meal from neighbourhood kitchens in ${areas}.`,
  cartEmptyAction: 'Browse Restaurants',
  cartHeader: 'Your favourites, ready for checkout',
  cartEyebrow: 'YOUR NEXT MEAL',
  notes: 'COOKING / DELIVERY NOTES',
  notesHint: 'e.g. Call upon arrival, leave at hostel reception, less spicy',
};

const grocery: Wording = {
  search: { label: 'Search grocery shops and items', noun: 'an item or shop name.' },
  searchItems: 'Items',
  searchShops: 'Grocery shops',
  listTitle: countedTitle('grocery shop'),
  shop: 'shop',
  shops: 'shops',
  favouritesHint: 'Tap the heart on a shop to save it.',
  photo: 'shop',
  back: 'Back to grocery shops',
  menuSearch: 'Search items in this shop...',
  menuTitle: 'All items',
  menuLoading: 'Loading items...',
  menuFailed: 'Couldn’t load the items',
  noItems: 'No matching items',
  noItemsHint: 'Try another item name or category.',
  icon: 'basket',
  emptyIcon: 'basket-outline',
  cartTitle: 'Grocery cart',
  cartEmptyHeader: 'Kept separate from your food cart',
  cartEmpty: 'Your grocery cart is empty',
  cartEmptyHint: areas => `Add items from a grocery shop in ${areas}. Your food cart is kept separately.`,
  cartEmptyAction: 'Browse grocery shops',
  cartHeader: 'Kept separate from your food cart',
  cartEyebrow: 'YOUR GROCERIES',
  notes: 'DELIVERY NOTES',
  notesHint: 'e.g. Call upon arrival, leave at hostel reception',
};

export const sectionWording = (section: Section): Wording => (section === 'grocery' ? grocery : food);
