/**
 * SAMPLE DATA for the grocery screens, used only while `GROCERY_USE_SAMPLE_DATA` (grocery.ts) is
 * true. These are not real products or prices, and nothing here reaches the backend.
 */
import { preferenceStorage } from './storage';
import type { GroceryApi, GroceryCart, GroceryCategory, GroceryProduct } from './groceryTypes';

const CART_KEY = 'fleet24_grocery_sample_cart';

const category = (id: string, name: string, imageUrl: string | null = null): GroceryCategory => ({ id, name, imageUrl });

export const SAMPLE_CATEGORIES: GroceryCategory[] = [
  category('fruit-veg', 'Fruits & Vegetables'),
  category('dairy', 'Dairy & Eggs'),
  category('staples', 'Atta, Rice & Dal'),
  category('oil-masala', 'Oil & Masala'),
  category('snacks', 'Snacks & Biscuits', 'asset:cookie'),
  category('drinks', 'Cold Drinks & Juices', 'asset:beverages'),
  category('personal', 'Personal Care'),
  category('household', 'Household'),
];

const product = (id: string, categoryId: string, name: string, unitLabel: string, price: number, isAvailable = true): GroceryProduct => ({
  id, categoryId, name: `Sample ${name}`, unitLabel, price, imageUrl: null, isAvailable,
  description: 'Sample product for preview only. Real product details will appear here.',
});

export const SAMPLE_PRODUCTS: GroceryProduct[] = [
  product('potato', 'fruit-veg', 'Potatoes', '1 kg', 30),
  product('onion', 'fruit-veg', 'Onions', '1 kg', 40),
  product('tomato', 'fruit-veg', 'Tomatoes', '500 g', 25),
  product('banana', 'fruit-veg', 'Bananas', '6 pcs', 45),
  product('milk', 'dairy', 'Milk', '500 ml', 30),
  product('curd', 'dairy', 'Curd', '400 g', 35),
  product('eggs', 'dairy', 'Eggs', '6 pcs', 50),
  product('butter', 'dairy', 'Butter', '100 g', 60, false),
  product('atta', 'staples', 'Wheat Atta', '5 kg', 240),
  product('rice', 'staples', 'Rice', '1 kg', 80),
  product('toor-dal', 'staples', 'Toor Dal', '500 g', 85),
  product('oil', 'oil-masala', 'Mustard Oil', '1 L', 170),
  product('salt', 'oil-masala', 'Salt', '1 kg', 28),
  product('haldi', 'oil-masala', 'Turmeric Powder', '100 g', 32),
  product('biscuits', 'snacks', 'Biscuits', '200 g', 35),
  product('namkeen', 'snacks', 'Namkeen', '200 g', 55),
  product('noodles', 'snacks', 'Instant Noodles', '4 pack', 58),
  product('cola', 'drinks', 'Cola', '750 ml', 45),
  product('juice', 'drinks', 'Mixed Fruit Juice', '1 L', 110),
  product('soap', 'personal', 'Bath Soap', '4 x 100 g', 140),
  product('toothpaste', 'personal', 'Toothpaste', '150 g', 95),
  product('detergent', 'household', 'Detergent Powder', '1 kg', 120),
  product('dishwash', 'household', 'Dishwash Bar', '300 g', 30),
];

const byId = (id: string) => SAMPLE_PRODUCTS.find(item => item.id === id);
const pick = (...ids: string[]) => ids.map(id => byId(id)!);

async function readQuantities(): Promise<Record<string, number>> {
  try {
    return JSON.parse((await preferenceStorage.get(CART_KEY)) ?? '{}') ?? {};
  } catch {
    return {};
  }
}

function toCart(quantities: Record<string, number>): GroceryCart {
  const items = Object.entries(quantities).flatMap(([productId, quantity]) => {
    const found = byId(productId);
    if (!found || !(quantity > 0)) return [];
    return [{
      productId,
      name: found.name,
      unitLabel: found.unitLabel,
      imageUrl: found.imageUrl,
      quantity,
      unitPrice: found.price,
      totalPrice: found.price * quantity,
      isAvailable: found.isAvailable,
    }];
  });
  const itemTotal = items.reduce((sum, item) => sum + item.totalPrice, 0);
  // No delivery fee or ETA: only the backend can work those out.
  return { items, itemCount: items.reduce((sum, item) => sum + item.quantity, 0), itemTotal, deliveryFee: null, totalPayable: itemTotal };
}

export const grocerySampleAdapter: GroceryApi = {
  cartRequiresSignIn: false,
  getHome: async () => ({
    categories: SAMPLE_CATEGORIES,
    sections: [
      { id: 'daily', title: 'Daily essentials', products: pick('milk', 'eggs', 'potato', 'onion', 'curd') },
      { id: 'kitchen', title: 'Stock up your kitchen', products: pick('atta', 'rice', 'toor-dal', 'oil', 'salt') },
      { id: 'snacks', title: 'Snacks and drinks', products: pick('biscuits', 'namkeen', 'noodles', 'cola', 'juice') },
    ],
  }),
  getCategories: async () => SAMPLE_CATEGORIES,
  getProducts: async ({ category: categoryId, q }) => {
    const text = q?.trim().toLowerCase();
    return SAMPLE_PRODUCTS.filter(item =>
      (!categoryId || item.categoryId === categoryId) && (!text || item.name.toLowerCase().includes(text)));
  },
  getProduct: async id => {
    const found = byId(id);
    if (!found) throw new Error('Product not found');
    return found;
  },
  getCart: async () => toCart(await readQuantities()),
  setCartItem: async (productId, quantity) => {
    const quantities = await readQuantities();
    if (quantity > 0) quantities[productId] = quantity;
    else delete quantities[productId];
    await preferenceStorage.set(CART_KEY, JSON.stringify(quantities));
    return toCart(quantities);
  },
  clearCart: async () => {
    await preferenceStorage.set(CART_KEY, null);
    return toCart({});
  },
};
