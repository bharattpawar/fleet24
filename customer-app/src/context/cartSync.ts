import { estimateTaxes } from '../utils/taxes';
import type { CartData, CartItem } from './CartContext';

/**
 * Server-backed cart: instant UI + strictly ordered writes.
 *
 *  - The confirmed cart is whatever the server last returned.
 *  - What the customer sees is that cart with every not-yet-confirmed change applied on top.
 *  - Changes are sent ONE AT A TIME in the order they were made, so a slow earlier response can
 *    never land after (and overwrite) a later one.
 *  - A failed change is removed on its own; the changes queued after it stay.
 *  - If an ADD's outcome is unknown (timeout, dropped connection) the same request is re-sent with
 *    the same mutation id; the server records applied ids, so it is never added twice. It is only
 *    reported as added when the server says so, never inferred from quantities (another device may
 *    have changed them). If it still cannot be confirmed, the customer is told it is unknown.
 *  - "Set quantity" and "remove" are idempotent by nature, so for those the real cart is read and
 *    checked for the requested state.
 */

const MAX_QUANTITY_PER_ITEM = 50;

/** Waits before re-sending an add whose outcome is unknown. */
export const ADD_RETRY_DELAYS_MS: readonly number[] = [500, 2000];

/** Random UUID v4. Only needs to be unique per customer; it is not a secret. */
export function newMutationId(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
    const random = Math.floor(Math.random() * 16);
    return (char === 'x' ? random : (random % 4) + 8).toString(16);
  });
}

export interface AddItemDetails {
  name?: string;
  unitPrice?: number;
  imageUrl?: string | null;
  outletName?: string;
  restaurantName?: string;
  /** Grocery items only, e.g. "500 g". */
  packSize?: string | null;
}

export type CartMutation =
  | { kind: 'add'; outletId: string; menuItemId: string; quantity: number; details?: AddItemDetails; mutationId?: string }
  | { kind: 'set'; menuItemId: string; quantity: number }
  | { kind: 'remove'; menuItemId: string };

// ---------------------------------------------------------------------------------------------
// Totals
// ---------------------------------------------------------------------------------------------

/** Recomputes item totals and an estimate of taxes/total for a set of lines. */
export const recalculateCart = (currentCart: CartData, items: CartItem[]): CartData => {
  const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);
  const itemTotal = items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
  const deliveryFeePending = currentCart.deliveryFeePending === true;
  const deliveryFee = items.length > 0 && !deliveryFeePending ? currentCart.deliveryFee : 0;
  const taxes = estimateTaxes(itemTotal, deliveryFee, currentCart.taxes);
  const taxAmount = taxes.taxAmount;
  const discountAmount = 0.0;
  const totalPayable = Number((itemTotal + deliveryFee + taxAmount - discountAmount).toFixed(2));

  return {
    ...currentCart,
    items,
    itemCount,
    itemTotal,
    deliveryFee,
    deliveryFeePending,
    taxAmount,
    taxes,
    discountAmount,
    totalPayable,
  };
};

// ---------------------------------------------------------------------------------------------
// Projection: confirmed server cart + pending changes = what the customer sees
// ---------------------------------------------------------------------------------------------

const withLineTotal = (item: CartItem, quantity: number): CartItem => ({
  ...item,
  quantity,
  totalPrice: Number((item.unitPrice * quantity).toFixed(2)),
});

function applyMutation(cart: CartData | null, mutation: CartMutation): CartData | null {
  switch (mutation.kind) {
    case 'add': {
      if (cart && cart.items.length > 0 && cart.outletId !== mutation.outletId) {
        // The server refuses a second outlet; do not show it (the failure then rolls this back).
        return cart;
      }
      const base: CartData = cart ?? {
        cartId: 'pending',
        outletId: mutation.outletId,
        restaurantName: mutation.details?.restaurantName ?? '',
        outletName: mutation.details?.outletName ?? '',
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
      const existing = base.items.find((item) => item.menuItemId === mutation.menuItemId);
      const items = existing
        ? base.items.map((item) =>
            item.menuItemId === mutation.menuItemId
              ? withLineTotal(item, Math.min(MAX_QUANTITY_PER_ITEM, item.quantity + mutation.quantity))
              : item,
          )
        : [
            ...base.items,
            withLineTotal(
              {
                id: `pending:${mutation.menuItemId}`,
                menuItemId: mutation.menuItemId,
                name: mutation.details?.name ?? 'Item',
                quantity: 0,
                unitPrice: mutation.details?.unitPrice ?? 0,
                totalPrice: 0,
                isAvailable: true,
                imageUrl: mutation.details?.imageUrl ?? null,
                packSize: mutation.details?.packSize,
              },
              Math.min(MAX_QUANTITY_PER_ITEM, mutation.quantity),
            ),
          ];
      return recalculateCart(base, items);
    }
    case 'set': {
      if (!cart || !cart.items.some((item) => item.menuItemId === mutation.menuItemId)) return cart;
      const items = cart.items.map((item) =>
        item.menuItemId === mutation.menuItemId
          ? withLineTotal(item, Math.min(MAX_QUANTITY_PER_ITEM, Math.max(1, mutation.quantity)))
          : item,
      );
      return recalculateCart(cart, items);
    }
    case 'remove': {
      if (!cart) return cart;
      const items = cart.items.filter((item) => item.menuItemId !== mutation.menuItemId);
      return items.length === 0 ? null : recalculateCart(cart, items);
    }
  }
}

export function projectCart(server: CartData | null, pending: CartMutation[]): CartData | null {
  return pending.reduce<CartData | null>((cart, mutation) => applyMutation(cart, mutation), server);
}

/** Quantity of one dish in a cart (0 when absent). */
export function quantityOf(cart: CartData | null, menuItemId: string): number {
  return cart?.items.find((item) => item.menuItemId === menuItemId)?.quantity ?? 0;
}

/**
 * After an unknown outcome of an idempotent change: does the real cart show the requested state?
 * Not used for adds: a quantity alone cannot show which request (or device) produced it.
 */
export function mutationAppearsApplied(
  mutation: Exclude<CartMutation, { kind: 'add' }>,
  after: CartData | null,
): boolean {
  if (mutation.kind === 'set') {
    return quantityOf(after, mutation.menuItemId) === Math.min(MAX_QUANTITY_PER_ITEM, mutation.quantity);
  }
  return quantityOf(after, mutation.menuItemId) === 0;
}

/** A server snapshot is applied only if it is not older than one already applied. */
export function shouldApplyServerCart(lastAppliedSeq: number, seq: number): boolean {
  return seq >= lastAppliedSeq;
}

// ---------------------------------------------------------------------------------------------
// Ordered queue
// ---------------------------------------------------------------------------------------------

export class CartMutationFailed extends Error {
  constructor(
    message: string,
    /** True when the request's outcome was unknown and the real cart was checked afterwards. */
    public readonly outcomeWasUnknown: boolean,
    public readonly cause?: unknown,
  ) {
    super(message);
    this.name = 'CartMutationFailed';
  }
}

export interface CartMutationQueueDeps {
  /** Performs the request and returns the server's cart after it (null when it became empty). */
  send(mutation: CartMutation, confirmedCart: CartData | null): Promise<CartData | null>;
  /** Authoritative GET of the cart. */
  fetchCart(): Promise<CartData | null>;
  /** True when a failed request may still have been processed (timeout, lost connection, 502/504). */
  isAmbiguousFailure(error: unknown, mutation?: CartMutation): boolean;
  /** Called whenever the visible cart or the pending state changed. */
  onChange(): void;
  /** Delay between re-sends of an unconfirmed add (injectable for tests). */
  wait?(ms: number): Promise<void>;
}

interface QueueEntry {
  seq: number;
  kind: 'mutation' | 'refresh' | 'task';
  mutation?: CartMutation;
  /** For 'task': an in-order request that is not a cart-line change (clear cart, coupon). */
  task?: () => Promise<CartData | null>;
  state: 'queued' | 'sending';
  resolve: (cart: CartData | null) => void;
  reject: (error: unknown) => void;
}

export class CartMutationQueue {
  private confirmed: CartData | null;
  private entries: QueueEntry[] = [];
  private running = false;
  private nextSeq = 1;
  private lastAppliedSeq = 0;
  private idleWaiters: Array<() => void> = [];

  constructor(
    private readonly deps: CartMutationQueueDeps,
    initial: CartData | null = null,
  ) {
    this.confirmed = initial;
  }

  /** What the customer should see right now. */
  getVisibleCart(): CartData | null {
    return projectCart(
      this.confirmed,
      this.entries.flatMap((entry) => (entry.mutation ? [entry.mutation] : [])),
    );
  }

  getConfirmedCart(): CartData | null {
    return this.confirmed;
  }

  /** Number of changes not yet confirmed by the server. */
  getPendingCount(): number {
    return this.entries.filter((entry) => entry.kind === 'mutation').length;
  }

  isBusy(): boolean {
    return this.entries.length > 0;
  }

  /** Replaces the confirmed cart without a request (e.g. logout, or a result from outside the queue). */
  reset(cart: CartData | null): void {
    this.confirmed = cart;
    this.deps.onChange();
  }

  /** Queues a change. Resolves with the confirmed cart, rejects (and rolls back only this change) on failure. */
  enqueue(mutation: CartMutation): Promise<CartData | null> {
    // The id is fixed here so every re-send of this change carries the same one.
    const identified = mutation.kind === 'add' && !mutation.mutationId ? { ...mutation, mutationId: newMutationId() } : mutation;
    return this.push('mutation', identified);
  }

  /** Queues an authoritative fetch behind every change already queued, so it cannot overtake them. */
  refresh(): Promise<CartData | null> {
    return this.push('refresh');
  }

  /**
   * Runs another cart request (clear cart, coupon) in order with the changes around it and adopts
   * the cart it returns. Errors reject only this task.
   */
  runInOrder(task: () => Promise<CartData | null>): Promise<CartData | null> {
    return this.push('task', undefined, task);
  }

  /** Resolves once nothing is queued or in flight. */
  whenIdle(): Promise<void> {
    if (!this.isBusy()) return Promise.resolve();
    return new Promise((resolve) => this.idleWaiters.push(resolve));
  }

  private push(
    kind: QueueEntry['kind'],
    mutation?: CartMutation,
    task?: () => Promise<CartData | null>,
  ): Promise<CartData | null> {
    const promise = new Promise<CartData | null>((resolve, reject) => {
      this.entries.push({ seq: this.nextSeq++, kind, mutation, task, state: 'queued', resolve, reject });
    });
    this.deps.onChange();
    void this.drain();
    return promise;
  }

  private applyServerCart(seq: number, cart: CartData | null): void {
    if (!shouldApplyServerCart(this.lastAppliedSeq, seq)) return;
    this.lastAppliedSeq = seq;
    this.confirmed = cart;
  }

  private async drain(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      while (this.entries.length > 0) {
        const entry = this.entries[0];
        entry.state = 'sending';
        this.deps.onChange();
        const settle = await this.process(entry);
        // The entry leaves the queue only now, so the visible cart never flickers between
        // "pending change removed" and "confirmed cart updated". Callers are told the outcome
        // after that, so whatever they read next already reflects it.
        this.entries.shift();
        this.deps.onChange();
        settle();
      }
    } finally {
      this.running = false;
      const waiters = this.idleWaiters;
      this.idleWaiters = [];
      waiters.forEach((resolve) => resolve());
    }
  }

  /** Performs the entry's request and returns a function that reports its outcome to the caller. */
  private async process(entry: QueueEntry): Promise<() => void> {
    if (entry.kind === 'refresh' || entry.kind === 'task') {
      try {
        const cart = entry.kind === 'task' ? await (entry.task as () => Promise<CartData | null>)() : await this.deps.fetchCart();
        this.applyServerCart(entry.seq, cart);
        return () => entry.resolve(cart);
      } catch (error) {
        return () => entry.reject(error);
      }
    }

    const mutation = entry.mutation as CartMutation;
    const before = this.confirmed;
    try {
      const cart = await this.deps.send(mutation, before);
      this.applyServerCart(entry.seq, cart);
      return () => entry.resolve(cart);
    } catch (error) {
      if (!this.deps.isAmbiguousFailure(error, mutation)) {
        // The server answered with an error: nothing changed, drop only this change.
        return () => entry.reject(error);
      }
      return mutation.kind === 'add'
        ? this.resendUnconfirmedAdd(entry, mutation, before, error)
        : this.reconcileAmbiguousFailure(entry, mutation, error);
    }
  }

  /**
   * The add may or may not have been processed. Re-send it with the SAME mutation id: the server
   * applies it only if it has not already, and answers with the cart either way.
   */
  private async resendUnconfirmedAdd(
    entry: QueueEntry,
    mutation: CartMutation,
    before: CartData | null,
    original: unknown,
  ): Promise<() => void> {
    const wait = this.deps.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
    for (const delay of ADD_RETRY_DELAYS_MS) {
      await wait(delay);
      try {
        const cart = await this.deps.send(mutation, before);
        this.applyServerCart(entry.seq, cart);
        return () => entry.resolve(cart);
      } catch (error) {
        if (!this.deps.isAmbiguousFailure(error, mutation)) return () => entry.reject(error);
      }
    }
    // Still unknown. Say so, and refresh behind everything queued.
    void this.refresh().catch(() => undefined);
    const failure = new CartMutationFailed(
      'We could not confirm that this item was added. Check your cart before adding it again.',
      true,
      original,
    );
    return () => entry.reject(failure);
  }

  /** For set/remove: look at the real cart for the requested state instead of guessing. */
  private async reconcileAmbiguousFailure(
    entry: QueueEntry,
    mutation: Exclude<CartMutation, { kind: 'add' }>,
    original: unknown,
  ): Promise<() => void> {
    let after: CartData | null;
    try {
      after = await this.deps.fetchCart();
    } catch {
      // Still unknown. The confirmed cart may be stale, so refresh it behind everything queued.
      void this.refresh().catch(() => undefined);
      const failure = new CartMutationFailed(
        'Could not reach the server to confirm your cart change. Check your connection; your cart will refresh.',
        true,
        original,
      );
      return () => entry.reject(failure);
    }

    this.applyServerCart(entry.seq, after);
    if (mutationAppearsApplied(mutation, after)) {
      return () => entry.resolve(after);
    }
    const failure = new CartMutationFailed(
      'That change did not go through. Your cart has been refreshed; please try again.',
      true,
      original,
    );
    return () => entry.reject(failure);
  }
}

// ---------------------------------------------------------------------------------------------
// Guest cart -> account cart on sign-in
// ---------------------------------------------------------------------------------------------

/**
 * A guest cart is moved into the account cart item by item. Nothing is ever dropped silently: an
 * item leaves the saved guest cart only when the server confirms its add. Each item gets a mutation
 * id that is saved BEFORE it is sent and reused on every later attempt, so retrying after a lost
 * reply, a crash or a restart cannot add it twice. Success is never inferred from quantities.
 */
export type GuestSyncStatus = 'done' | 'partial' | 'conflict' | 'unreachable';

export interface GuestSyncResult {
  status: GuestSyncStatus;
  /** Items confirmed added to the account cart in this run. */
  synced: number;
  /** What is still saved locally and not confirmed in the account cart (null when nothing is left). */
  remaining: CartData | null;
  /** Account cart seen at the start (set for 'conflict' so the UI can show what it holds). */
  serverCart?: CartData | null;
  message?: string;
}

export interface GuestSyncDeps {
  fetchServerCart(): Promise<CartData | null>;
  addItem(outletId: string, menuItemId: string, quantity: number, mutationId: string): Promise<unknown>;
  /** Persists the guest cart that is still unresolved (null clears it). */
  saveRemaining(cart: CartData | null): Promise<void>;
  isAmbiguousFailure(error: unknown): boolean;
  /** The server refused because the account cart belongs to another outlet. */
  isOutletConflict(error: unknown): boolean;
}

const withItems = (cart: CartData, items: CartItem[]): CartData | null =>
  items.length === 0 ? null : recalculateCart({ ...cart, items }, items);

export async function syncGuestCart(guest: CartData, deps: GuestSyncDeps): Promise<GuestSyncResult> {
  let serverCart: CartData | null;
  try {
    serverCart = await deps.fetchServerCart();
  } catch {
    return {
      status: 'unreachable',
      synced: 0,
      remaining: guest,
      message: 'Could not reach the server. Your saved items are kept; try again when you are online.',
    };
  }

  // The account cart is single-outlet. Do not send anything that is certain to be refused.
  if (serverCart && serverCart.items.length > 0 && serverCart.outletId !== guest.outletId) {
    return {
      status: 'conflict',
      synced: 0,
      remaining: guest,
      serverCart,
      message: `Your account cart already has items from ${serverCart.restaurantName || 'another restaurant'}.`,
    };
  }

  const remaining: CartItem[] = [];
  let synced = 0;
  let stopped: GuestSyncStatus | null = null;
  const pending = [...guest.items];

  for (let index = 0; index < pending.length; index += 1) {
    const item = pending[index];
    if (stopped) {
      remaining.push(item);
      continue;
    }

    const mutationId = item.syncMutationId ?? newMutationId();
    // Uncertain until the server answers, so an app killed mid-request still blocks checkout.
    const identified: CartItem = { ...item, syncMutationId: mutationId, syncUncertain: true };
    // Saved BEFORE sending, so a crash mid-request re-sends the same id.
    await deps.saveRemaining(withItems(guest, [...remaining, identified, ...pending.slice(index + 1)]));

    const send = () => deps.addItem(guest.outletId, item.menuItemId, item.quantity, mutationId);
    let failure: unknown = null;
    try {
      await send();
    } catch (error) {
      failure = error;
      if (deps.isAmbiguousFailure(error)) {
        try {
          await send(); // same id: safe
          failure = null;
        } catch (again) {
          failure = again;
        }
      }
    }

    if (failure === null) {
      synced += 1;
      continue;
    }
    if (deps.isOutletConflict(failure)) {
      remaining.push({ ...identified, syncError: 'Your account cart has items from another restaurant.', syncUncertain: false });
      stopped = 'conflict';
    } else if (deps.isAmbiguousFailure(failure)) {
      remaining.push({ ...identified, syncError: 'Could not confirm whether this item was added.', syncUncertain: true });
      stopped = 'unreachable';
    } else {
      remaining.push({
        ...identified,
        syncError: failure instanceof Error && failure.message ? failure.message : 'This item could not be added.',
        syncUncertain: false,
      });
    }
  }

  const leftover = withItems(guest, remaining);
  await deps.saveRemaining(leftover);

  if (!leftover) return { status: 'done', synced, remaining: null };
  return {
    status: stopped ?? 'partial',
    synced,
    remaining: leftover,
    serverCart,
    message:
      stopped === 'conflict'
        ? 'Your account cart already has items from another restaurant.'
        : stopped === 'unreachable'
          ? 'The connection dropped. Your remaining items are kept; trying again is safe.'
          : `${leftover.items.length} item${leftover.items.length === 1 ? '' : 's'} could not be added.`,
  };
}
