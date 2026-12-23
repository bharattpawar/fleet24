import React, { createContext, useContext, useState, useEffect, useRef, useMemo } from 'react';
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { apiRequest, ApiError } from '../api/client';
import { cartForSection, withSection, type Section, type ServerVertical } from '../api/section';
import { useAuth } from './AuthContext';
import { useSection } from './SectionContext';
import { USE_MOCK_DATA, MOCK_CART, MOCK_MENUS, DEFAULT_MOCK_MENU } from '../api/mockData';
import { type CartTaxes } from '../utils/taxes';
import {
  recalculateCart,
  CartMutationQueue,
  CartMutationFailed,
  syncGuestCart,
  newMutationId,
  type AddItemDetails,
  type CartMutation,
  type GuestSyncResult,
} from './cartSync';
import { UnconfirmedAddStore, UnconfirmedAddError, isDefiniteAddRefusal, type UnconfirmedAdd } from './unconfirmedAdds';

export { recalculateCart };

export interface CartItem {
  id: string; // cart item id
  menuItemId: string;
  name: string;
  quantity: number;
  /** Price per unit after the restaurant's dish discount. */
  unitPrice: number;
  /** Price before the dish discount (server carts only). */
  originalUnitPrice?: number;
  /** e.g. "20% OFF" when the restaurant discounts this dish. */
  discountLabel?: string | null;
  totalPrice: number;
  isAvailable: boolean;
  imageUrl: string | null;
  /** Grocery items only, e.g. "500 g". */
  packSize?: string | null;
  /** Guest-cart sync bookkeeping (see cartSync.ts); never sent to the server. */
  syncMutationId?: string;
  syncError?: string;
  syncUncertain?: boolean;
}

/** Coupon applied to the cart; `applied: false` with a message when it does not apply now. */
export interface CartPromo {
  promotionId: string;
  code: string;
  description: string | null;
  applied: boolean;
  discountAmount: number;
  message: string | null;
}

export interface CartData {
  cartId: string;
  /** Missing on older servers, which only have the food cart. */
  vertical?: ServerVertical;
  outletId: string;
  restaurantName: string;
  outletName: string;
  isOutletOperational: boolean;
  items: CartItem[];
  itemCount: number;
  itemTotal: number;
  deliveryFee: number;
  deliveryFeePending?: boolean;
  taxAmount: number;
  /** GST rates and split, set by the admin (missing on older servers). */
  taxes?: CartTaxes;
  /** Coupon discount. */
  discountAmount: number;
  promo?: CartPromo | null;
  /** What the customer saves on restaurant dish discounts. */
  dishSavings?: number;
  totalPayable: number;
}

/** Where the move of a guest cart into the account cart stands. Unresolved items are never dropped. */
export interface GuestSyncState {
  status: 'idle' | 'syncing' | 'partial' | 'conflict' | 'unreachable';
  unresolved: Array<{ menuItemId: string; name: string; quantity: number; error?: string; uncertain?: boolean }>;
  message?: string;
  /** For 'conflict': the restaurant the account cart currently holds. */
  accountRestaurant?: string;
}

const GUEST_SYNC_IDLE: GuestSyncState = { status: 'idle', unresolved: [] };

function toGuestSyncState(result: GuestSyncResult): GuestSyncState {
  if (result.status === 'done' || !result.remaining) return GUEST_SYNC_IDLE;
  return {
    status: result.status,
    message: result.message,
    accountRestaurant: result.serverCart?.restaurantName,
    unresolved: result.remaining.items.map((item) => ({
      menuItemId: item.menuItemId,
      name: item.name,
      quantity: item.quantity,
      error: item.syncError,
      uncertain: item.syncUncertain,
    })),
  };
}

interface CartContextType {
  cart: CartData | null;
  /** Items saved while signed out that are not yet in the account cart (retry / remove / resolve). */
  guestSync: GuestSyncState;
  retryGuestSync: () => Promise<void>;
  /** Removes the saved items that could not be added. Only ever called by the customer's own choice. */
  discardUnsyncedGuestItems: () => Promise<void>;
  /** The account cart holds another restaurant: keep it (drop saved items) or replace it with the saved items. */
  resolveGuestConflict: (choice: 'keep_account_cart' | 'use_saved_items') => Promise<void>;
  isLoading: boolean;
  error: string | null;
  fetchCart: () => Promise<void>;
  addItem: (
    outletId: string,
    menuItemId: string,
    quantity?: number,
    itemDetails?: AddItemDetails,
    options?: { separate?: boolean },
  ) => Promise<void>;
  updateQuantity: (cartItemId: string, quantity: number) => Promise<void>;
  /** Adds whose outcome is unknown (kept across restarts, per account). */
  unconfirmedAdds: UnconfirmedAdd[];
  /** Re-sends an unconfirmed add with its ORIGINAL mutation id, so it cannot be added twice. */
  retryConfirmation: (mutationId: string) => Promise<void>;
  /**
   * Settles an unconfirmed add on the server: 'applied' means it is in the cart; 'cancelled' means
   * it is not and can never be added by that request. Nothing is forgotten if the server cannot be
   * reached, so checkout stays blocked.
   */
  cancelUnconfirmedAdd: (mutationId: string) => Promise<'applied' | 'cancelled'>;
  /** True while any add (including a guest item transfer) has an unknown outcome. */
  hasUnresolvedAdds: () => Promise<boolean>;
  removeItem: (cartItemId: string) => Promise<void>;
  clearCart: () => Promise<void>;
  /** True while cart changes are still being confirmed by the server. */
  isSyncing: boolean;
  /**
   * Waits for every pending change, then returns the server's own cart. Use before checkout so
   * the order is built from confirmed contents and server pricing, never from a provisional view.
   */
  flushCart: () => Promise<CartData | null>;
  /** Applies a coupon code; throws with the reason when it cannot be used. */
  applyPromo: (code: string) => Promise<void>;
  removePromo: () => Promise<void>;
}

/** One cart per section, both live at the same time. */
const CartContexts: Record<Section, React.Context<CartContextType | undefined>> = {
  food: createContext<CartContextType | undefined>(undefined),
  grocery: createContext<CartContextType | undefined>(undefined),
};

const storageSuffix = (section: Section) => (section === 'grocery' ? '_grocery' : '');
const guestCartKey = (section: Section) => `fleet24_guest_cart${storageSuffix(section)}`;

// Helper to safely persist guest cart
const saveGuestCartToStorage = async (section: Section, guestCart: CartData | null): Promise<void> => {
  try {
    if (guestCart) {
      const serialized = JSON.stringify(guestCart);
      if (Platform.OS === 'web') {
        localStorage.setItem(guestCartKey(section), serialized);
      } else {
        await SecureStore.setItemAsync(guestCartKey(section), serialized);
      }
    } else {
      if (Platform.OS === 'web') {
        localStorage.removeItem(guestCartKey(section));
      } else {
        await SecureStore.deleteItemAsync(guestCartKey(section));
      }
    }
  } catch {
    // Non-fatal fallback
  }
};

// Helper to safely load guest cart
const restoreGuestCart = (data: string): CartData => {
  const stored: CartData = JSON.parse(data);
  // Legacy guest carts persisted a locally invented fee.
  return stored.deliveryFeePending === undefined
    ? recalculateCart({ ...stored, deliveryFeePending: true }, stored.items)
    : stored;
};

const getGuestCartFromStorage = async (section: Section): Promise<CartData | null> => {
  try {
    if (Platform.OS === 'web') {
      const data = localStorage.getItem(guestCartKey(section));
      return data ? restoreGuestCart(data) : null;
    }
    const data = await SecureStore.getItemAsync(guestCartKey(section));
    return data ? restoreGuestCart(data) : null;
  } catch {
    return null;
  }
};

const CART_REQUEST_TIMEOUT_MS = 15000;

/** apiRequest with a hard timeout so one hung request can never block every later cart change. */
async function timedRequest<T>(endpoint: string, init: RequestInit = {}): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CART_REQUEST_TIMEOUT_MS);
  try {
    return await apiRequest<T>(endpoint, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * A failure whose outcome is unknown: no response at all (timeout, dropped connection) or a proxy
 * timeout. The server may have processed the request, so the real cart is checked before anything
 * is reported or retried. A normal HTTP error (400/404/409/500) means the change did not happen.
 */
function isAmbiguousFailure(error: unknown): boolean {
  return error instanceof ApiError && [0, 408, 502, 504].includes(error.statusCode);
}

type CartRequest = <T>(endpoint: string, init?: RequestInit) => Promise<T>;

/** Cart requests for one section, which only ever return that section's cart. */
function cartRequests(section: Section) {
  const send: CartRequest = <T,>(endpoint: string, init?: RequestInit) => timedRequest<T>(withSection(endpoint, section), init);
  return {
    send,
    cart: async (endpoint: string, init?: RequestInit) => cartForSection(await send<CartData | null>(endpoint, init), section),
  };
}
type CartRequests = ReturnType<typeof cartRequests>;

function sendCartMutation(requests: CartRequests, mutation: CartMutation, confirmed: CartData | null): Promise<CartData | null> {
  if (mutation.kind === 'add') {
    return requests.cart('/cart/items', {
      method: 'POST',
      body: JSON.stringify({
        outletId: mutation.outletId,
        menuItemId: mutation.menuItemId,
        quantity: mutation.quantity,
        mutationId: mutation.mutationId,
      }),
    });
  }
  // Lines are addressed by dish; the server line id is looked up in the confirmed cart at send time.
  const line = confirmed?.items.find((item) => item.menuItemId === mutation.menuItemId);
  if (!line) {
    return Promise.reject(new ApiError('This item is no longer in your cart.', 404));
  }
  if (mutation.kind === 'set') {
    return requests.cart(`/cart/items/${line.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ quantity: mutation.quantity }),
    });
  }
  return requests.cart(`/cart/items/${line.id}`, { method: 'DELETE' });
}

/** Plain string storage: SecureStore on native, localStorage on web. */
const deviceStorage = {
  get: async (key: string) => (Platform.OS === 'web' ? localStorage.getItem(key) : SecureStore.getItemAsync(key)),
  set: async (key: string, value: string) => {
    if (Platform.OS === 'web') localStorage.setItem(key, value);
    else await SecureStore.setItemAsync(key, value);
  },
  remove: async (key: string) => {
    if (Platform.OS === 'web') localStorage.removeItem(key);
    else await SecureStore.deleteItemAsync(key);
  },
};

const unconfirmedStores: Record<Section, UnconfirmedAddStore> = {
  food: new UnconfirmedAddStore(deviceStorage),
  grocery: new UnconfirmedAddStore(deviceStorage, storageSuffix('grocery')),
};

/** A guest cart being moved into one account. Once claimed it is never offered to another account. */
const transferKey = (section: Section, accountId: string) => `fleet24_guest_transfer_${accountId}${storageSuffix(section)}`;
const readTransfer = async (section: Section, accountId: string): Promise<CartData | null> => {
  const raw = await deviceStorage.get(transferKey(section, accountId));
  return raw ? (JSON.parse(raw) as CartData) : null;
};
const writeTransfer = (section: Section, accountId: string, cart: CartData | null) =>
  cart ? deviceStorage.set(transferKey(section, accountId), JSON.stringify(cart)) : deviceStorage.remove(transferKey(section, accountId));

/** Moves the signed-out cart under this account (ids first, so a crash cannot duplicate items). */
async function claimGuestCart(section: Section, accountId: string): Promise<CartData | null> {
  const mine = await readTransfer(section, accountId);
  if (mine) return mine;
  const guest = await getGuestCartFromStorage(section);
  if (!guest || guest.items.length === 0) return null;
  const identified = { ...guest, items: guest.items.map((item) => ({ ...item, syncMutationId: item.syncMutationId ?? newMutationId() })) };
  await saveGuestCartToStorage(section, identified);
  await writeTransfer(section, accountId, identified);
  await saveGuestCartToStorage(section, null);
  return identified;
}

/** Asks the server to settle an unknown add for good: applied, or never to be applied. */
const settleAdd = (requests: CartRequests, mutationId: string) =>
  requests.send<{ outcome: 'applied' | 'cancelled' }>(`/cart/mutations/${mutationId}/resolve`, { method: 'POST' });

/** Settles every add a saved guest cart may have sent, before the cart is thrown away or rebuilt. */
async function settleTransfer(section: Section, requests: CartRequests, accountId: string): Promise<void> {
  const saved = await readTransfer(section, accountId);
  for (const item of saved?.items ?? []) {
    if (!item.syncMutationId) continue;
    try {
      await settleAdd(requests, item.syncMutationId);
    } catch {
      throw new Error('We could not confirm an earlier item yet. Check your connection and try again.');
    }
  }
}

export const CartProvider: React.FC<{ children: React.ReactNode; section?: Section }> = ({ children, section = 'food' }) => {
  const requests = useMemo(() => cartRequests(section), [section]);
  const unconfirmedStore = unconfirmedStores[section];
  const { isAuthenticated, user } = useAuth();
  const accountId: string | null = isAuthenticated ? (user?.id ?? null) : null;
  const [cart, setCart] = useState<CartData | null>(USE_MOCK_DATA && section === 'food' ? MOCK_CART : null);
  // The signed-out cart as of now. `cart` is only as new as the last render, so a change made right
  // after another one (clear, then add) would otherwise still see the old cart.
  const guestCartRef = useRef<CartData | null>(null);
  const showGuestCart = (next: CartData | null) => {
    guestCartRef.current = next;
    setCart(next);
  };
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [guestSync, setGuestSync] = useState<GuestSyncState>(GUEST_SYNC_IDLE);

  const isAuthenticatedRef = useRef(isAuthenticated);
  isAuthenticatedRef.current = isAuthenticated;
  const accountRef = useRef(accountId);
  accountRef.current = accountId;

  const [unconfirmedAdds, setUnconfirmedAdds] = useState<UnconfirmedAdd[]>([]);
  const unconfirmedRef = useRef<UnconfirmedAdd[]>([]);
  const showUnconfirmed = (adds: UnconfirmedAdd[]) => {
    unconfirmedRef.current = adds;
    setUnconfirmedAdds(adds);
  };
  const reloadUnconfirmed = async (owner: string | null) => {
    const adds = owner ? await unconfirmedStore.list(owner) : [];
    if (accountRef.current === owner) showUnconfirmed(adds);
  };

  // One queue per account: nothing queued for one account is ever sent with another's session.
  const queueRef = useRef<CartMutationQueue | null>(null);
  const queue = useMemo(() => {
    const owner = accountId;
    const created: CartMutationQueue = new CartMutationQueue({
      send: async (mutation, confirmed) => {
        // Status 0 = "unknown", so a saved id is kept for when this account is back.
        if (accountRef.current !== owner) throw new ApiError('Signed out before this change was confirmed.', 0);
        if (mutation.kind !== 'add' || !owner || !mutation.mutationId) return sendCartMutation(requests, mutation, confirmed);
        // Seen before: an earlier copy of this request may still be on its way.
        const sentBefore = (await unconfirmedStore.list(owner)).some((a) => a.mutationId === mutation.mutationId);
        await unconfirmedStore.put(owner, {
          mutationId: mutation.mutationId,
          outletId: mutation.outletId,
          menuItemId: mutation.menuItemId,
          quantity: mutation.quantity,
          name: mutation.details?.name ?? 'this item',
          createdAt: Date.now(),
        });
        try {
          const cart = await sendCartMutation(requests, mutation, confirmed);
          await unconfirmedStore.remove(owner, mutation.mutationId);
          return cart;
        } catch (err) {
          if (err instanceof ApiError && isDefiniteAddRefusal(err.statusCode)) {
            // A refusal of this copy does not stop an earlier one, so void the id before forgetting it.
            const settled = !sentBefore || (await settleAdd(requests, mutation.mutationId).then(() => true, () => false));
            if (settled) await unconfirmedStore.remove(owner, mutation.mutationId);
          }
          throw err;
        }
      },
      fetchCart: () =>
        accountRef.current === owner
          ? requests.cart('/cart')
          : Promise.reject(new ApiError('Signed out.', 0)),
      isAmbiguousFailure: (error, mutation) =>
        mutation?.kind === 'add'
          ? !(error instanceof ApiError && isDefiniteAddRefusal(error.statusCode))
          : isAmbiguousFailure(error),
      onChange: () => {
        // Guest and mock carts are managed locally; a replaced account's queue is ignored.
        if (queueRef.current !== created || USE_MOCK_DATA || !isAuthenticatedRef.current) return;
        setCart(created.getVisibleCart());
        setIsSyncing(created.isBusy());
      },
    });
    queueRef.current = created;
    return created;
  }, [accountId, requests, unconfirmedStore]);

  const fetchCart = async () => {
    if (USE_MOCK_DATA) {
      if (!cart && section === 'food') setCart(MOCK_CART);
      return;
    }

    if (!isAuthenticated) {
      const stored = await getGuestCartFromStorage(section);
      showGuestCart(stored);
      return;
    }

    try {
      setIsLoading(true);
      setError(null);

      // In order with any pending cart changes: move a waiting guest cart into the account cart,
      // then read the real cart. Items that cannot be confirmed stay saved and are shown to the customer.
      await queue.runInOrder(async () => {
        const owner = accountRef.current;
        const storedGuestCart = owner ? await claimGuestCart(section, owner) : null;
        if (owner && storedGuestCart && storedGuestCart.items.length > 0) {
          setGuestSync((previous) => ({ ...previous, status: 'syncing' }));
          const result = await syncGuestCart(storedGuestCart, {
            fetchServerCart: () => requests.cart('/cart'),
            addItem: (outletId, menuItemId, quantity, mutationId) =>
              requests.send('/cart/items', { method: 'POST', body: JSON.stringify({ outletId, menuItemId, quantity, mutationId }) }),
            saveRemaining: (remaining) => writeTransfer(section, owner, remaining),
            isAmbiguousFailure: (error) => !(error instanceof ApiError && isDefiniteAddRefusal(error.statusCode)),
            isOutletConflict: (error) => error instanceof ApiError && error.statusCode === 409,
          });
          setGuestSync(toGuestSyncState(result));
        } else {
          setGuestSync(GUEST_SYNC_IDLE);
        }
        return requests.cart('/cart');
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to fetch cart';
      setError(msg);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    // A different account (or none) must never inherit the previous cart's confirmed state.
    queue.reset(null);
    guestCartRef.current = null;
    showUnconfirmed([]);
    setGuestSync(GUEST_SYNC_IDLE);
    void reloadUnconfirmed(accountId);
    void Promise.resolve().then(() => fetchCart());
  }, [isAuthenticated, accountId]);

  const addItem = async (
    outletId: string,
    menuItemId: string,
    quantity: number = 1,
    itemDetails?: AddItemDetails,
    options?: { separate?: boolean },
  ) => {
    if (USE_MOCK_DATA) {
      setCart((prev) => {
        const activeCart = prev || { ...MOCK_CART, outletId, items: [] };
        if (activeCart.outletId && activeCart.outletId !== outletId && activeCart.items.length > 0) {
          const err = new Error('Cart already contains items from another outlet');
          setError(err.message);
          throw err;
        }

        const allItems = Object.values(MOCK_MENUS).flat();
        const found = allItems.find((i) => i.id === menuItemId) || DEFAULT_MOCK_MENU[0];
        const unitPrice = parseFloat((found as { finalPrice?: string }).finalPrice ?? found.effectivePrice);

        const existingIndex = activeCart.items.findIndex((i) => i.menuItemId === menuItemId);
        let newItems: CartItem[];

        if (existingIndex >= 0) {
          newItems = activeCart.items.map((item, idx) =>
            idx === existingIndex
              ? {
                  ...item,
                  quantity: item.quantity + quantity,
                  totalPrice: (item.quantity + quantity) * item.unitPrice,
                }
              : item,
          );
        } else {
          newItems = [
            ...activeCart.items,
            {
              id: `mock-ci-${Date.now()}`,
              menuItemId,
              name: found.name,
              quantity,
              unitPrice,
              totalPrice: unitPrice * quantity,
              isAvailable: true,
              imageUrl: found.imageUrl,
            },
          ];
        }

        return recalculateCart(activeCart, newItems);
      });
      return;
    }

    if (!isAuthenticated) {
      // Guest Cart Mode: allows adding and adjusting food items before login
      const guestCart = guestCartRef.current;
      if (guestCart && guestCart.outletId && guestCart.outletId !== outletId && guestCart.items.length > 0) {
        const err = new Error('Cart already contains items from another outlet');
        setError(err.message);
        throw err;
      }

      const activeCart: CartData =
        guestCart && guestCart.outletId === outletId
          ? guestCart
          : {
              cartId: `guest-cart-${Date.now()}`,
              outletId,
              restaurantName: itemDetails?.restaurantName || 'Restaurant',
              outletName: itemDetails?.outletName || 'Outlet',
              isOutletOperational: true,
              items: [],
              itemCount: 0,
              itemTotal: 0,
              deliveryFee: 0,
              deliveryFeePending: true,
              taxAmount: 0,
              discountAmount: 0,
              totalPayable: 0,
            };

      const existingIndex = activeCart.items.findIndex((i) => i.menuItemId === menuItemId);
      const unitPrice = itemDetails?.unitPrice ?? 0;
      let newItems: CartItem[];

      if (existingIndex >= 0) {
        newItems = activeCart.items.map((item, idx) =>
          idx === existingIndex
            ? {
                ...item,
                quantity: item.quantity + quantity,
                totalPrice: (item.quantity + quantity) * item.unitPrice,
              }
            : item,
        );
      } else {
        newItems = [
          ...activeCart.items,
          {
            id: `guest-ci-${Date.now()}-${Math.random().toString(36).substring(5)}`,
            menuItemId,
            name: itemDetails?.name || 'Item',
            quantity,
            unitPrice,
            totalPrice: unitPrice * quantity,
            isAvailable: true,
            imageUrl: itemDetails?.imageUrl || null,
            ...(itemDetails?.packSize ? { packSize: itemDetails.packSize } : {}),
          },
        ];
      }

      const updated = recalculateCart(activeCart, newItems);
      showGuestCart(updated);
      await saveGuestCartToStorage(section, updated);
      return;
    }

    // Authenticated Mode: shown at once, confirmed by the server in order (see cartSync.ts)
    const unresolved = unconfirmedRef.current.find((add) => add.menuItemId === menuItemId);
    if (unresolved && !options?.separate) throw new UnconfirmedAddError(unresolved);
    try {
      setError(null);
      await queue.enqueue({ kind: 'add', outletId, menuItemId, quantity, details: itemDetails });
    } catch (err: unknown) {
      if (err instanceof CartMutationFailed) await reloadUnconfirmed(accountId);
      const msg = err instanceof Error ? err.message : 'Failed to add item';
      setError(msg);
      throw err;
    }
  };

  const updateQuantity = async (cartItemId: string, quantity: number) => {
    const localCart = USE_MOCK_DATA ? cart : guestCartRef.current;
    if ((USE_MOCK_DATA || !isAuthenticated) && localCart) {
      if (quantity <= 0) {
        return removeItem(cartItemId);
      }
      const newItems = localCart.items.map((i) =>
        i.id === cartItemId
          ? { ...i, quantity, totalPrice: quantity * i.unitPrice }
          : i,
      );
      const updated = recalculateCart(localCart, newItems);
      showGuestCart(updated);
      if (!isAuthenticated && !USE_MOCK_DATA) {
        await saveGuestCartToStorage(section, updated);
      }
      return;
    }

    const line = queue.getVisibleCart()?.items.find((item) => item.id === cartItemId);
    if (!line) return; // already gone
    if (quantity <= 0) {
      return removeItem(cartItemId);
    }
    const unresolved = unconfirmedRef.current.find((add) => add.menuItemId === line.menuItemId);
    if (unresolved && quantity > line.quantity) throw new UnconfirmedAddError(unresolved);
    try {
      setError(null);
      await queue.enqueue({ kind: 'set', menuItemId: line.menuItemId, quantity });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to update quantity';
      setError(msg);
      throw err;
    }
  };

  const removeItem = async (cartItemId: string) => {
    const localCart = USE_MOCK_DATA ? cart : guestCartRef.current;
    if ((USE_MOCK_DATA || !isAuthenticated) && localCart) {
      const newItems = localCart.items.filter((i) => i.id !== cartItemId);
      if (newItems.length === 0) {
        showGuestCart(null);
        if (!isAuthenticated && !USE_MOCK_DATA) {
          await saveGuestCartToStorage(section, null);
        }
      } else {
        const updated = recalculateCart(localCart, newItems);
        showGuestCart(updated);
        if (!isAuthenticated && !USE_MOCK_DATA) {
          await saveGuestCartToStorage(section, updated);
        }
      }
      return;
    }

    const line = queue.getVisibleCart()?.items.find((item) => item.id === cartItemId);
    if (!line) return; // already gone
    try {
      setError(null);
      await queue.enqueue({ kind: 'remove', menuItemId: line.menuItemId });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to remove item';
      setError(msg);
      throw err;
    }
  };

  const clearCart = async () => {
    if (USE_MOCK_DATA || !isAuthenticated) {
      showGuestCart(null);
      if (!isAuthenticated && !USE_MOCK_DATA) {
        await saveGuestCartToStorage(section, null);
      }
      return;
    }

    try {
      setIsLoading(true);
      setError(null);
      await queue.runInOrder(async () => {
        await requests.send('/cart', { method: 'DELETE' });
        return null;
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to clear cart';
      setError(msg);
    } finally {
      setIsLoading(false);
    }
  };

  const applyPromo = async (code: string) => {
    if (!isAuthenticated || USE_MOCK_DATA) {
      throw new Error('Log in to use a coupon.');
    }
    await queue.runInOrder(() =>
      requests.cart('/cart/promo', {
        method: 'POST',
        body: JSON.stringify({ code: code.trim() }),
      }),
    );
  };

  const removePromo = async () => {
    if (!isAuthenticated || USE_MOCK_DATA) return;
    await queue.runInOrder(() => requests.cart('/cart/promo', { method: 'DELETE' }));
  };

  const retryConfirmation = async (mutationId: string) => {
    const add = unconfirmedRef.current.find((a) => a.mutationId === mutationId);
    if (!add) return;
    try {
      await queue.enqueue({
        kind: 'add',
        outletId: add.outletId,
        menuItemId: add.menuItemId,
        quantity: add.quantity,
        mutationId: add.mutationId,
        details: { name: add.name },
      });
    } finally {
      await reloadUnconfirmed(accountId);
    }
  };

  const cancelUnconfirmedAdd = async (mutationId: string) => {
    const { outcome } = await settleAdd(requests, mutationId); // throws (and keeps the record) if unreachable
    if (accountId) await unconfirmedStore.remove(accountId, mutationId);
    await reloadUnconfirmed(accountId);
    await queue.refresh();
    return outcome;
  };

  const hasUnresolvedAdds = async () => {
    if (!accountId) return false;
    const adds = await unconfirmedStore.list(accountId);
    const transfer = await readTransfer(section, accountId);
    return adds.length > 0 || !!transfer?.items.some((item) => item.syncUncertain);
  };

  const retryGuestSync = async () => {
    await fetchCart();
  };

  const discardUnsyncedGuestItems = async () => {
    if (accountId) {
      await settleTransfer(section, requests, accountId);
      await writeTransfer(section, accountId, null);
    }
    setGuestSync(GUEST_SYNC_IDLE);
  };

  const resolveGuestConflict = async (choice: 'keep_account_cart' | 'use_saved_items') => {
    if (choice === 'keep_account_cart') {
      await discardUnsyncedGuestItems();
      return;
    }
    // Replace the account cart with the saved items: clear it (in order), then sync again. Every
    // earlier send is settled first; only then do the items get new ids for the cart being built.
    const saved = accountId ? await readTransfer(section, accountId) : null;
    if (accountId && saved) {
      await settleTransfer(section, requests, accountId);
      await writeTransfer(section, accountId, {
        ...saved,
        items: saved.items.map(({ syncUncertain: _uncertain, ...item }) => ({ ...item, syncMutationId: newMutationId() })),
      });
    }
    await queue.runInOrder(async () => {
      await requests.send('/cart', { method: 'DELETE' });
      return null;
    });
    await fetchCart();
  };

  const flushCart = async (): Promise<CartData | null> => {
    if (USE_MOCK_DATA || !isAuthenticated) return cart;
    await queue.whenIdle();
    const confirmed = await queue.refresh();
    await reloadUnconfirmed(accountId);
    return confirmed;
  };

  const CartContext = CartContexts[section];
  return (
    <CartContext.Provider
      value={{
        cart,
        unconfirmedAdds,
        retryConfirmation,
        cancelUnconfirmedAdd,
        hasUnresolvedAdds,
        guestSync,
        retryGuestSync,
        discardUnsyncedGuestItems,
        resolveGuestConflict,
        isLoading,
        error,
        fetchCart,
        addItem,
        updateQuantity,
        removeItem,
        clearCart,
        isSyncing,
        flushCart,
        applyPromo,
        removePromo,
      }}
    >
      {children}
    </CartContext.Provider>
  );
};

/** The cart of the section this screen belongs to, or of the section asked for. */
export const useCart = (section?: Section) => {
  const current = useSection();
  const context = useContext(CartContexts[section ?? current]);
  if (!context) {
    throw new Error('useCart must be used within a CartProvider');
  }
  return context;
};
