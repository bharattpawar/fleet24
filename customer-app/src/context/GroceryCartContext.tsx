import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { groceryApi, type GroceryCart, type GroceryCartItem } from '../api/grocery';
import { useAuth } from './AuthContext';

/** The grocery cart. It shares nothing with CartContext, so neither cart can change the other. */
interface GroceryCartContextValue {
  cart: GroceryCart;
  quantityOf: (productId: string) => number;
  /** Adds `delta` (may be negative) to a product. Rejects when the change was not saved. */
  changeQuantity: (product: GroceryCartProduct, delta: number) => Promise<void>;
  clearCart: () => Promise<void>;
}

export type GroceryCartProduct = Pick<GroceryCartItem, 'productId' | 'name' | 'unitLabel' | 'imageUrl' | 'unitPrice' | 'isAvailable'>;

export class GrocerySignInRequiredError extends Error {}

export const EMPTY_GROCERY_CART: GroceryCart = { items: [], itemCount: 0, itemTotal: 0, deliveryFee: null, totalPayable: 0 };

/** The cart to show until the server answers; its delivery fee and total then replace these. */
export function withQuantity(cart: GroceryCart, product: GroceryCartProduct, quantity: number): GroceryCart {
  const line: GroceryCartItem = { ...product, quantity, totalPrice: product.unitPrice * quantity };
  const exists = cart.items.some(item => item.productId === product.productId);
  const items = (exists ? cart.items.map(item => (item.productId === product.productId ? line : item)) : [...cart.items, line])
    .filter(item => item.quantity > 0);
  if (!items.length) return EMPTY_GROCERY_CART;
  const itemTotal = items.reduce((sum, item) => sum + item.totalPrice, 0);
  return {
    ...cart,
    items,
    itemCount: items.reduce((sum, item) => sum + item.quantity, 0),
    itemTotal,
    totalPayable: cart.totalPayable + itemTotal - cart.itemTotal,
  };
}

const GroceryCartContext = createContext<GroceryCartContextValue | null>(null);

export function GroceryCartProvider({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, user } = useAuth();
  const accountId = isAuthenticated ? user?.id ?? null : null;
  const canUseCart = !groceryApi.cartRequiresSignIn || accountId !== null;
  const [cart, setCart] = useState<GroceryCart>(EMPTY_GROCERY_CART);
  // Quick taps must build on the latest cart, not on the one from the last render.
  const latest = useRef(cart);
  const version = useRef(0);
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const show = useCallback((next: GroceryCart) => {
    latest.current = next;
    setCart(next);
  }, []);

  useEffect(() => {
    const mine = ++version.current;
    void (canUseCart ? groceryApi.getCart() : Promise.resolve(EMPTY_GROCERY_CART))
      .catch(() => EMPTY_GROCERY_CART)
      .then(next => { if (version.current === mine) show(next); });
  }, [accountId, canUseCart, show]);

  /** Shows the change at once and saves in order; only the newest answer replaces the cart. */
  const save = useCallback(async (optimistic: GroceryCart, request: () => Promise<GroceryCart>) => {
    if (!canUseCart) throw new GrocerySignInRequiredError('Sign in to add groceries');
    const mine = ++version.current;
    show(optimistic);
    const sent = queue.current.then(request);
    queue.current = sent.catch(() => undefined);
    try {
      const saved = await sent;
      if (version.current === mine) show(saved);
    } catch (error) {
      if (version.current === mine) {
        const actual = await groceryApi.getCart().catch(() => null);
        if (actual && version.current === mine) show(actual);
      }
      throw error;
    }
  }, [canUseCart, show]);

  const changeQuantity = useCallback((product: GroceryCartProduct, delta: number) => {
    const current = latest.current.items.find(item => item.productId === product.productId)?.quantity ?? 0;
    const quantity = Math.max(0, current + delta);
    return save(withQuantity(latest.current, product, quantity), () => groceryApi.setCartItem(product.productId, quantity));
  }, [save]);

  const clearCart = useCallback(() => save(EMPTY_GROCERY_CART, () => groceryApi.clearCart()), [save]);

  const value = useMemo<GroceryCartContextValue>(() => ({
    cart,
    quantityOf: productId => cart.items.find(item => item.productId === productId)?.quantity ?? 0,
    changeQuantity,
    clearCart,
  }), [cart, changeQuantity, clearCart]);

  return <GroceryCartContext.Provider value={value}>{children}</GroceryCartContext.Provider>;
}

export function useGroceryCart(): GroceryCartContextValue {
  const value = useContext(GroceryCartContext);
  if (!value) throw new Error('useGroceryCart must be used within a GroceryCartProvider');
  return value;
}
