import { apiRequest } from './client';
import { grocerySampleAdapter } from './grocerySampleData';
import type { GroceryApi, GroceryCart, GroceryCategory, GroceryHome, GroceryProduct, GroceryProductQuery } from './groceryTypes';

export * from './groceryTypes';

/**
 * The one switch between local sample data and the real backend.
 * The `/grocery/*` endpoints do not exist yet; set this to `false` when they do.
 */
export const GROCERY_USE_SAMPLE_DATA = true;

function queryString(query: GroceryProductQuery | { addressId?: string }): string {
  const parts = Object.entries(query)
    .filter(([, value]) => value?.trim())
    .map(([key, value]) => `${key}=${encodeURIComponent(value!.trim())}`);
  return parts.length ? `?${parts.join('&')}` : '';
}

export const groceryHttpApi: GroceryApi = {
  cartRequiresSignIn: true,
  getHome: () => apiRequest<GroceryHome>('/grocery/home'),
  getCategories: () => apiRequest<GroceryCategory[]>('/grocery/categories'),
  getProducts: query => apiRequest<GroceryProduct[]>('/grocery/products' + queryString(query)),
  getProduct: id => apiRequest<GroceryProduct>(`/grocery/products/${encodeURIComponent(id)}`),
  getCart: addressId => apiRequest<GroceryCart>('/grocery/cart' + queryString({ addressId })),
  setCartItem: (productId, quantity, addressId) =>
    apiRequest<GroceryCart>(`/grocery/cart/items/${encodeURIComponent(productId)}${queryString({ addressId })}`, {
      method: 'PUT',
      body: JSON.stringify({ quantity }),
    }),
  clearCart: () => apiRequest<GroceryCart>('/grocery/cart', { method: 'DELETE' }),
};

export const groceryApi: GroceryApi = GROCERY_USE_SAMPLE_DATA ? grocerySampleAdapter : groceryHttpApi;
