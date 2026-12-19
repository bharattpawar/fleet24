/** Response shapes of the planned `/grocery/*` endpoints (the `data` part of the API envelope). */

export interface GroceryCategory {
  id: string;
  name: string;
  /** `media:<id>`, `asset:<key>` or an https URL, like Home images. null shows a placeholder. */
  imageUrl: string | null;
}

export interface GroceryProduct {
  id: string;
  categoryId: string;
  name: string;
  /** Pack size as shown to the customer, e.g. "1 kg", "500 ml", "6 pcs". */
  unitLabel: string;
  /** Estimated price in rupees, as a JSON number. The final amount follows the shop bill. */
  estimatedPrice: number;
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
  estimatedUnitPrice: number;
  estimatedLineTotal: number;
  isAvailable: boolean;
}

export interface GroceryCart {
  items: GroceryCartItem[];
  /** Sum of quantities. */
  itemCount: number;
  estimatedItemTotal: number;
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
  getCart(): Promise<GroceryCart>;
  /** Sets the exact quantity of one product (0 removes it) and returns the whole cart. */
  setCartItem(productId: string, quantity: number): Promise<GroceryCart>;
  clearCart(): Promise<GroceryCart>;
}
