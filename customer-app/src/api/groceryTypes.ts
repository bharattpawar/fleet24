import type { DeliveryEta } from '../utils/deliveryEta';

/** Response shapes of the planned `/grocery/*` endpoints (the `data` part of the API envelope). */

export interface GroceryCategory {
  id: string;
  name: string;
  /** `media:<id>`, `asset:<key>` or an https URL, like Home images. null shows a placeholder. */
  imageUrl: string | null;
}

export interface GroceryProduct {
  id: string;
  /** May be a subcategory that `getCategories` does not list; do not look it up there. */
  categoryId: string;
  name: string;
  /** Pack size as shown to the customer, e.g. "1 kg", "500 ml", "6 pcs". */
  unitLabel: string;
  /** Fixed selling price in rupees, as a JSON number. The customer pays exactly this. */
  price: number;
  imageUrl: string | null;
  description: string | null;
  isAvailable: boolean;
}

export interface GroceryHomeSection {
  id: string;
  title: string;
  products: GroceryProduct[];
}

export interface GroceryHome {
  categories: GroceryCategory[];
  sections: GroceryHomeSection[];
}

export interface GroceryCartItem {
  productId: string;
  name: string;
  unitLabel: string;
  imageUrl: string | null;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  isAvailable: boolean;
}

export interface GroceryCart {
  items: GroceryCartItem[];
  /** Sum of quantities. */
  itemCount: number;
  itemTotal: number;
  /** Distance-based fee worked out by the backend; null until it can be (shown as "at checkout"). */
  deliveryFee: number | null;
  /** What the customer pays. Can include tax on the delivery fee, which is not listed separately. */
  totalPayable: number;
  /** Live ETA. Left out or null when the backend has none; the app then shows no time. */
  eta?: DeliveryEta | null;
}

export interface GroceryProductQuery {
  category?: string;
  q?: string;
}

export interface GroceryApi {
  /** True when the cart lives on the account, so guests must sign in before adding. */
  cartRequiresSignIn: boolean;
  getHome(): Promise<GroceryHome>;
  getCategories(): Promise<GroceryCategory[]>;
  getProducts(query: GroceryProductQuery): Promise<GroceryProduct[]>;
  getProduct(id: string): Promise<GroceryProduct>;
  /** The delivery fee and ETA are for `addressId`; without one both are null. */
  getCart(addressId?: string): Promise<GroceryCart>;
  /** Sets the exact quantity of one product (0 removes it) and returns the whole cart. */
  setCartItem(productId: string, quantity: number, addressId?: string): Promise<GroceryCart>;
  clearCart(): Promise<GroceryCart>;
}
