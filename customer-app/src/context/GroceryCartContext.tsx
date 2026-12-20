import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError } from '../api/client';
import { groceryApi, type GroceryCart, type GroceryCartItem } from '../api/grocery';
import { useAuth } from './AuthContext';
import { useDeliveryLocation } from './DeliveryLocationContext';

/** The grocery cart. It shares nothing with CartContext, so neither cart can change the other. */
interface GroceryCartContextValue {
  cart: GroceryCart;
  /** `loading` while the server is working out the cart; `failed` when it could not be read. */
  status: CartStatus;
  quantityOf: (productId: string) => number;
  /** Adds `delta` (may be negative) to a product. Rejects when the change was not saved. */
  changeQuantity: (product: GroceryCartProduct, delta: number) => Promise<void>;
  clearCart: () => Promise<void>;
  /** Reads the cart again, for current prices, delivery fee and ETA. */
  refresh: () => void;
}

type CartStatus = 'loading' | 'ready' | 'failed';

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

/** A fee and ETA belong to one address, so they are dropped as soon as another one is chosen. */
const withoutDelivery = (cart: GroceryCart): GroceryCart => ({ ...cart, deliveryFee: null, eta: null, totalPayable: cart.itemTotal });

/** An address deleted on another device must not hide the cart, so it is then read without one. */
async function readCart(addressId?: string): Promise<GroceryCart> {
  try {
    return await groceryApi.getCart(addressId);
  } catch (error) {
    if (addressId && error instanceof ApiError && error.statusCode === 404) return groceryApi.getCart();
    throw error;
  }
}

const GroceryCartContext = createContext<GroceryCartContextValue | null>(null);

export function GroceryCartProvider({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, user } = useAuth();
  const { selectedAddress } = useDeliveryLocation();
  const accountId = isAuthenticated ? user?.id ?? null : null;
  const addressId = selectedAddress?.id;
  // Moving the pin of the same address changes the distance too.
  const addressKey = selectedAddress ? [selectedAddress.id, selectedAddress.latitude, selectedAddress.longitude].join() : '';
  const canUseCart = !groceryApi.cartRequiresSignIn || accountId !== null;

  const [cart, setCart] = useState<GroceryCart>(EMPTY_GROCERY_CART);
  const [status, setStatus] = useState<CartStatus>('loading');
  // Quick taps must build on the latest cart, not on the one from the last render.
  const latest = useRef(cart);
  /** The last cart the server sent; null until it has been read for this account. */
  const confirmed = useRef<GroceryCart | null>(null);
  const session = useRef<{ accountId?: string | null; addressId?: string; addressKey?: string }>({});
  const version = useRef(0);
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const show = useCallback((next: GroceryCart, nextStatus: CartStatus) => {
    latest.current = next;
    setCart(next);
    setStatus(nextStatus);
  }, []);

  /** Sends one request at a time, for the address chosen by then, and never for another account. */
  const send = useCallback((request: (address?: string) => Promise<GroceryCart>) => {
    const account = session.current.accountId;
    const isSameAccount = () => session.current.accountId === account;
    const sent = queue.current.then(async () => {
      if (!isSameAccount()) throw new Error('The account changed');
      const saved = await request(session.current.addressId);
      if (isSameAccount()) confirmed.current = saved;
      return saved;
    });
    queue.current = sent.catch(() => undefined);
    return sent;
  }, []);

  /** Shows `base`, then the cart as the server has it. Only the newest request may change the screen. */
  const load = useCallback(async (base: GroceryCart) => {
    const mine = ++version.current;
    await Promise.resolve();
    if (version.current !== mine) return;
    show(base, 'loading');
    try {
      const saved = await send(readCart);
      if (version.current === mine) show(saved, 'ready');
    } catch {
      if (version.current === mine) setStatus('failed');
    }
  }, [send, show]);

  useEffect(() => {
    const accountChanged = session.current.accountId !== accountId;
    session.current = { accountId, addressId, addressKey };
    if (accountChanged) confirmed.current = null;
    if (!canUseCart) {
      version.current++;
      void Promise.resolve().then(() => show(EMPTY_GROCERY_CART, 'ready'));
      return;
    }
    void load(accountChanged ? EMPTY_GROCERY_CART : withoutDelivery(latest.current));
  }, [accountId, addressId, addressKey, canUseCart, load, show]);

  /** Shows the change at once, saves it, and goes back to the server's cart when that fails. */
  const save = useCallback(async (optimistic: GroceryCart, request: (address?: string) => Promise<GroceryCart>) => {
    const mine = ++version.current;
    show(optimistic, 'loading');
    try {
      const saved = await send(request);
      if (version.current === mine) show(saved, 'ready');
    } catch (error) {
      if (version.current === mine) await load(confirmed.current ?? EMPTY_GROCERY_CART);
      throw error;
    }
  }, [load, send, show]);

  const changeQuantity = useCallback(async (product: GroceryCartProduct, delta: number) => {
    if (!canUseCart) throw new GrocerySignInRequiredError('Sign in to add groceries');
    // Quantities are sent as exact numbers, so the saved one must be known first.
    if (!confirmed.current) {
      await queue.current;
      const saved = confirmed.current ?? await send(readCart);
      if (!latest.current.items.length) latest.current = saved;
    }
    const current = latest.current.items.find(item => item.productId === product.productId)?.quantity ?? 0;
    const quantity = Math.max(0, current + delta);
    await save(withQuantity(latest.current, product, quantity), address => groceryApi.setCartItem(product.productId, quantity, address));
  }, [canUseCart, save, send]);

  const clearCart = useCallback(() => save(EMPTY_GROCERY_CART, () => groceryApi.clearCart()), [save]);
  const refresh = useCallback(() => { if (canUseCart) void load(latest.current); }, [canUseCart, load]);

  const value = useMemo<GroceryCartContextValue>(() => ({
    cart,
    status,
    quantityOf: productId => cart.items.find(item => item.productId === productId)?.quantity ?? 0,
    changeQuantity,
    clearCart,
    refresh,
  }), [cart, status, changeQuantity, clearCart, refresh]);

  return <GroceryCartContext.Provider value={value}>{children}</GroceryCartContext.Provider>;
}

export function useGroceryCart(): GroceryCartContextValue {
  const value = useContext(GroceryCartContext);
  if (!value) throw new Error('useGroceryCart must be used within a GroceryCartProvider');
  return value;
}
