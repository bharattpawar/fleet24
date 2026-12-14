import {
  CartMutationFailed,
  CartMutationQueue,
  syncGuestCart,
  type GuestSyncDeps,
  mutationAppearsApplied,
  projectCart,
  shouldApplyServerCart,
  type CartMutation,
  type CartMutationQueueDeps,
} from './cartSync';
import type { CartData, CartItem } from './CartContext';

const line = (menuItemId: string, quantity: number, unitPrice = 100): CartItem => ({
  id: `line-${menuItemId}`,
  menuItemId,
  name: menuItemId,
  quantity,
  unitPrice,
  totalPrice: unitPrice * quantity,
  isAvailable: true,
  imageUrl: null,
});

const cartOf = (items: CartItem[], outletId = 'outlet-1'): CartData => ({
  cartId: 'cart-1',
  outletId,
  restaurantName: 'Kulcha Hub',
  outletName: 'Alpha',
  isOutletOperational: true,
  items,
  itemCount: items.reduce((n, i) => n + i.quantity, 0),
  itemTotal: items.reduce((n, i) => n + i.unitPrice * i.quantity, 0),
  deliveryFee: 30,
  deliveryFeePending: false,
  taxAmount: 0,
  discountAmount: 0,
  totalPayable: 0,
});

const add = (menuItemId: string, quantity = 1, outletId = 'outlet-1'): CartMutation => ({
  kind: 'add',
  outletId,
  menuItemId,
  quantity,
  details: { name: menuItemId, unitPrice: 100 },
});

/** A promise the test resolves or rejects by hand, to control request timing. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const flush = async () => {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
};

const httpError = (statusCode: number, message = 'failed') => Object.assign(new Error(message), { statusCode });

function makeQueue(overrides: Partial<CartMutationQueueDeps> = {}, initial: CartData | null = cartOf([line('a', 1)])) {
  const deps: CartMutationQueueDeps = {
    send: jest.fn(),
    fetchCart: jest.fn(),
    isAmbiguousFailure: (error) => (error as { statusCode?: number })?.statusCode === 0,
    onChange: jest.fn(),
    wait: async () => undefined,
    ...overrides,
  };
  return { queue: new CartMutationQueue(deps, initial), deps };
}

describe('projectCart (what the customer sees)', () => {
  it('shows an add immediately, merging with an existing line and capping at 50', () => {
    const projected = projectCart(cartOf([line('a', 2)]), [add('a', 3)])!;
    expect(projected.items).toHaveLength(1);
    expect(projected.items[0].quantity).toBe(5);
    expect(projected.itemCount).toBe(5);
    expect(projectCart(cartOf([line('a', 49)]), [add('a', 5)])!.items[0].quantity).toBe(50);
  });

  it('shows a provisional line with the supplied details for a new dish', () => {
    const projected = projectCart(cartOf([line('a', 1)]), [add('b', 2)])!;
    const created = projected.items.find((item) => item.menuItemId === 'b')!;
    expect(created).toMatchObject({ name: 'b', quantity: 2, unitPrice: 100, totalPrice: 200 });
    expect(created.id).toBe('pending:b');
  });

  it('builds a cart from nothing, and returns to nothing when the last line is removed', () => {
    const fromEmpty = projectCart(null, [add('a', 1)])!;
    expect(fromEmpty.items).toHaveLength(1);
    expect(projectCart(fromEmpty, [{ kind: 'remove', menuItemId: 'a' }])).toBeNull();
  });

  it('applies set and remove by dish, ignores them for dishes that are not there', () => {
    const base = cartOf([line('a', 1), line('b', 1)]);
    expect(projectCart(base, [{ kind: 'set', menuItemId: 'a', quantity: 4 }])!.items[0].quantity).toBe(4);
    expect(projectCart(base, [{ kind: 'remove', menuItemId: 'b' }])!.items.map((i) => i.menuItemId)).toEqual(['a']);
    expect(projectCart(base, [{ kind: 'set', menuItemId: 'zzz', quantity: 4 }])).toEqual(base);
  });

  it('does not show an add for a second outlet (the server refuses it)', () => {
    const base = cartOf([line('a', 1)], 'outlet-1');
    expect(projectCart(base, [add('x', 1, 'outlet-2')])).toEqual(base);
  });

  it('applies several pending changes in order', () => {
    const projected = projectCart(cartOf([line('a', 1)]), [add('a', 1), { kind: 'set', menuItemId: 'a', quantity: 7 }, add('a', 1)])!;
    expect(projected.items[0].quantity).toBe(8);
  });
});

describe('ordering and responsiveness', () => {
  it('shows the change at once while the confirmed cart still has the old state', async () => {
    const request = deferred<CartData>();
    const { queue } = makeQueue({ send: jest.fn(() => request.promise) });

    const done = queue.enqueue(add('a', 2));

    expect(queue.getVisibleCart()!.items[0].quantity).toBe(3);
    expect(queue.getConfirmedCart()!.items[0].quantity).toBe(1);
    expect(queue.getPendingCount()).toBe(1);

    request.resolve(cartOf([line('a', 3)]));
    await done;
    expect(queue.getConfirmedCart()!.items[0].quantity).toBe(3);
    expect(queue.getPendingCount()).toBe(0);
  });

  it('sends one request at a time, in the order the changes were made, even if the first is slow', async () => {
    const first = deferred<CartData>();
    const second = deferred<CartData>();
    const third = deferred<CartData>();
    const send = jest.fn()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise)
      .mockReturnValueOnce(third.promise);
    const { queue } = makeQueue({ send });

    const p1 = queue.enqueue(add('a', 1));
    const p2 = queue.enqueue({ kind: 'set', menuItemId: 'a', quantity: 5 });
    const p3 = queue.enqueue({ kind: 'set', menuItemId: 'a', quantity: 6 });
    await flush();

    // Only the first request is out; the others wait their turn.
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toMatchObject({ kind: 'add' });

    first.resolve(cartOf([line('a', 2)]));
    await flush();
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1][0]).toMatchObject({ kind: 'set', quantity: 5 });

    second.resolve(cartOf([line('a', 5)]));
    await flush();
    third.resolve(cartOf([line('a', 6)]));
    await Promise.all([p1, p2, p3]);

    expect(queue.getConfirmedCart()!.items[0].quantity).toBe(6);
  });

  it('keeps showing the latest intended quantity while earlier requests are still being confirmed', async () => {
    const first = deferred<CartData>();
    const { queue } = makeQueue({ send: jest.fn(() => first.promise) });

    void queue.enqueue({ kind: 'set', menuItemId: 'a', quantity: 2 });
    void queue.enqueue({ kind: 'set', menuItemId: 'a', quantity: 3 });
    void queue.enqueue({ kind: 'set', menuItemId: 'a', quantity: 4 });

    expect(queue.getVisibleCart()!.items[0].quantity).toBe(4);
  });

  it('never lets an older server snapshot replace a newer one', () => {
    expect(shouldApplyServerCart(5, 3)).toBe(false);
    expect(shouldApplyServerCart(5, 5)).toBe(true);
    expect(shouldApplyServerCart(5, 6)).toBe(true);
  });

  it('puts an authoritative refresh behind every change already queued, so it cannot overtake them', async () => {
    const first = deferred<CartData>();
    const events: string[] = [];
    const { queue } = makeQueue({
      send: jest.fn(() => {
        events.push('send');
        return first.promise;
      }),
      fetchCart: jest.fn(async () => {
        events.push('fetch');
        return cartOf([line('a', 9)]);
      }),
    });

    void queue.enqueue(add('a', 1));
    const refreshed = queue.refresh();
    await flush();
    expect(events).toEqual(['send']);

    first.resolve(cartOf([line('a', 2)]));
    const result = await refreshed;
    expect(events).toEqual(['send', 'fetch']);
    expect(result!.items[0].quantity).toBe(9);
    expect(queue.getConfirmedCart()!.items[0].quantity).toBe(9);
  });

  it('whenIdle resolves only after every queued change has finished', async () => {
    const first = deferred<CartData>();
    const { queue } = makeQueue({ send: jest.fn(() => first.promise) });
    let idle = false;

    void queue.enqueue(add('a', 1));
    void queue.whenIdle().then(() => (idle = true));
    await flush();
    expect(idle).toBe(false);

    first.resolve(cartOf([line('a', 2)]));
    await flush();
    expect(idle).toBe(true);
  });

  it('runs non-line requests (clear cart, coupon) in order with the changes around them', async () => {
    const order: string[] = [];
    const first = deferred<CartData>();
    const { queue } = makeQueue({
      send: jest.fn((mutation: CartMutation) => {
        order.push(`send:${mutation.kind}`);
        return mutation.kind === 'add' && order.length === 1 ? first.promise : Promise.resolve(cartOf([line('b', 1)]));
      }),
    });

    void queue.enqueue(add('a', 1));
    const cleared = queue.runInOrder(async () => {
      order.push('clear');
      return null;
    });
    void queue.enqueue(add('b', 1));
    await flush();
    expect(order).toEqual(['send:add']);

    first.resolve(cartOf([line('a', 2)]));
    await cleared;
    await queue.whenIdle();

    expect(order).toEqual(['send:add', 'clear', 'send:add']);
    expect(queue.getConfirmedCart()!.items.map((i) => i.menuItemId)).toEqual(['b']);
  });
});

describe('rollback of only the failed change', () => {
  it('drops the failed add and keeps the changes queued after it', async () => {
    const fail = deferred<CartData>();
    const ok = deferred<CartData>();
    const send = jest.fn().mockReturnValueOnce(fail.promise).mockReturnValueOnce(ok.promise);
    const { queue } = makeQueue({ send });

    const failing = queue.enqueue(add('sold-out', 1));
    const surviving = queue.enqueue(add('b', 2));
    expect(queue.getVisibleCart()!.items.map((i) => i.menuItemId)).toEqual(['a', 'sold-out', 'b']);

    const outcome = failing.catch((error) => error);
    fail.reject(httpError(400, "'sold-out' is currently unavailable."));
    expect((await outcome).message).toMatch(/unavailable/);
    await flush();

    // 'sold-out' is gone from the view; 'b' is still shown as pending.
    expect(queue.getVisibleCart()!.items.map((i) => i.menuItemId)).toEqual(['a', 'b']);

    ok.resolve(cartOf([line('a', 1), line('b', 2)]));
    await expect(surviving).resolves.toBeTruthy();
    expect(queue.getConfirmedCart()!.items.map((i) => i.menuItemId)).toEqual(['a', 'b']);
  });

  it('does not treat a normal HTTP error as an unknown outcome (no extra fetch)', async () => {
    const { queue, deps } = makeQueue({ send: jest.fn().mockRejectedValue(httpError(409)) });

    await expect(queue.enqueue(add('x', 1))).rejects.toMatchObject({ statusCode: 409 });
    expect(deps.fetchCart).not.toHaveBeenCalled();
  });
});

describe('ambiguous outcomes (timeout / lost connection)', () => {
  const sentIds = (send: jest.Mock) => send.mock.calls.map((call) => call[0].mutationId);

  it('re-sends an unconfirmed add with the SAME mutation id and takes the server answer', async () => {
    const send = jest.fn().mockRejectedValueOnce(httpError(0)).mockResolvedValueOnce(cartOf([line('a', 3)]));
    const { queue, deps } = makeQueue({ send });

    const result = await queue.enqueue(add('a', 2));

    expect(send).toHaveBeenCalledTimes(2);
    expect(sentIds(send)[0]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(sentIds(send)[1]).toBe(sentIds(send)[0]);
    expect(result!.items[0].quantity).toBe(3);
    expect(deps.fetchCart).not.toHaveBeenCalled(); // nothing is inferred from quantities
  });

  it('gives different adds different ids', async () => {
    const send = jest.fn().mockResolvedValue(cartOf([line('a', 1)]));
    const { queue } = makeQueue({ send });
    await queue.enqueue(add('a', 1));
    await queue.enqueue(add('a', 1));
    expect(new Set(sentIds(send)).size).toBe(2);
  });

  it('never reports success for an unconfirmed add, even if the quantity rose (another device)', async () => {
    const send = jest.fn().mockRejectedValue(httpError(0));
    // The real cart shows more of this dish, but nothing proves our request did it.
    const fetchCart = jest.fn().mockResolvedValue(cartOf([line('a', 3)]));
    const { queue } = makeQueue({ send, fetchCart });

    const error = await queue.enqueue(add('a', 2)).catch((e) => e);

    expect(error).toBeInstanceOf(CartMutationFailed);
    expect(error.outcomeWasUnknown).toBe(true);
    expect(error.message).toMatch(/could not confirm/);
    expect(send).toHaveBeenCalledTimes(3);
    await queue.whenIdle();
    expect(queue.getConfirmedCart()!.items[0].quantity).toBe(3); // the refresh shows the truth
  });

  it('reports a definite refusal received on a re-send', async () => {
    const send = jest.fn().mockRejectedValueOnce(httpError(0)).mockRejectedValueOnce(httpError(400, 'unavailable'));
    const { queue } = makeQueue({ send });
    await expect(queue.enqueue(add('a', 1))).rejects.toMatchObject({ statusCode: 400 });
  });

  it('accepts a timed-out set when the real cart already has the requested quantity', async () => {
    const send = jest.fn().mockRejectedValue(httpError(0));
    const fetchCart = jest.fn().mockResolvedValue(cartOf([line('a', 5)]));
    const { queue } = makeQueue({ send, fetchCart });

    await expect(queue.enqueue({ kind: 'set', menuItemId: 'a', quantity: 5 })).resolves.toBeTruthy();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('accepts a timed-out remove when the dish is already gone from the real cart', async () => {
    const send = jest.fn().mockRejectedValue(httpError(0));
    const fetchCart = jest.fn().mockResolvedValue(cartOf([line('b', 1)]));
    const { queue } = makeQueue({ send, fetchCart });

    await expect(queue.enqueue({ kind: 'remove', menuItemId: 'a' })).resolves.toBeTruthy();
  });

  it('when even the check of a set fails, rejects as unknown and schedules a refresh', async () => {
    const send = jest.fn().mockRejectedValue(httpError(0));
    const fetchCart = jest.fn().mockRejectedValueOnce(httpError(0)).mockResolvedValueOnce(cartOf([line('a', 3)]));
    const { queue } = makeQueue({ send, fetchCart });

    const error = await queue.enqueue({ kind: 'set', menuItemId: 'a', quantity: 3 }).catch((e) => e);
    expect(error).toBeInstanceOf(CartMutationFailed);

    await queue.whenIdle();
    expect(fetchCart).toHaveBeenCalledTimes(2);
    expect(queue.getConfirmedCart()!.items[0].quantity).toBe(3);
  });

  it('keeps working for later changes after an unconfirmed add', async () => {
    const send = jest.fn(async (mutation: CartMutation) => {
      if (mutation.kind === 'add' && mutation.menuItemId === 'a') throw httpError(0);
      return cartOf([line('a', 1), line('b', 1)]);
    });
    const fetchCart = jest.fn().mockResolvedValue(cartOf([line('a', 1)]));
    const { queue } = makeQueue({ send, fetchCart });

    const failed = queue.enqueue(add('a', 2)).catch((e) => e);
    const next = queue.enqueue(add('b', 1));

    expect(await failed).toBeInstanceOf(CartMutationFailed);
    await expect(next).resolves.toBeTruthy();
  });
});

describe('mutationAppearsApplied (set and remove only)', () => {
  it('checks for the requested state', () => {
    expect(mutationAppearsApplied({ kind: 'set', menuItemId: 'a', quantity: 3 }, cartOf([line('a', 3)]))).toBe(true);
    expect(mutationAppearsApplied({ kind: 'set', menuItemId: 'a', quantity: 3 }, cartOf([line('a', 2)]))).toBe(false);
    expect(mutationAppearsApplied({ kind: 'remove', menuItemId: 'a' }, null)).toBe(true);
    expect(mutationAppearsApplied({ kind: 'remove', menuItemId: 'a' }, cartOf([line('a', 1)]))).toBe(false);
  });
});

describe('guest cart sync on sign-in (no silent data loss)', () => {
  const guestOf = (items: CartItem[], outletId = 'outlet-1') => cartOf(items, outletId);
  const isAmbiguous = (error: unknown) => (error as { statusCode?: number })?.statusCode === 0;
  const isConflict = (error: unknown) => (error as { statusCode?: number })?.statusCode === 409;

  function setup(overrides: Partial<GuestSyncDeps> = {}, initialServer: CartData | null = null) {
    let server = initialServer;
    const saves: Array<CartData | null> = [];
    const deps: GuestSyncDeps = {
      fetchServerCart: jest.fn(async () => server),
      addItem: jest.fn(async (outletId: string, menuItemId: string, quantity: number) => {
        const existing = server?.items.find((i) => i.menuItemId === menuItemId);
        server = cartOf(
          existing
            ? server!.items.map((i) => (i.menuItemId === menuItemId ? { ...i, quantity: i.quantity + quantity } : i))
            : [...(server?.items ?? []), line(menuItemId, quantity)],
          outletId,
        );
      }),
      saveRemaining: jest.fn(async (cart) => {
        saves.push(cart);
      }),
      isAmbiguousFailure: isAmbiguous,
      isOutletConflict: isConflict,
      ...overrides,
    };
    return { deps, saves, getServer: () => server, setServer: (next: CartData | null) => (server = next) };
  }

  it('adds every item once, then clears the saved guest cart', async () => {
    const { deps, saves, getServer } = setup();

    const result = await syncGuestCart(guestOf([line('a', 2), line('b', 1)]), deps);

    expect(result).toMatchObject({ status: 'done', synced: 2, remaining: null });
    expect(deps.addItem).toHaveBeenCalledTimes(2);
    expect(getServer()!.items.map((i) => [i.menuItemId, i.quantity])).toEqual([['a', 2], ['b', 1]]);
    expect(saves[saves.length - 1]).toBeNull();
  });

  it('keeps a failed item (with its reason) while the others are added, and never clears the saved cart', async () => {
    const { deps, saves } = setup({
      addItem: jest.fn(async (_o: string, id: string) => {
        if (id === 'sold-out') throw Object.assign(new Error("'sold-out' is currently unavailable."), { statusCode: 400 });
      }),
    });

    const result = await syncGuestCart(guestOf([line('a', 1), line('sold-out', 1), line('b', 1)]), deps);

    expect(result.status).toBe('partial');
    expect(result.synced).toBe(2);
    expect(result.remaining!.items).toHaveLength(1);
    expect(result.remaining!.items[0]).toMatchObject({ menuItemId: 'sold-out', syncError: expect.stringContaining('unavailable') });
    expect(saves[saves.length - 1]).not.toBeNull();
  });

  it('a retry after partial success sends only what is left and never re-adds what already landed', async () => {
    const failOnce = new Set(['b']);
    const { deps, getServer } = setup({
      addItem: jest.fn(async (_o: string, id: string, quantity: number) => {
        if (failOnce.delete(id)) throw Object.assign(new Error('Server error'), { statusCode: 500 });
        return undefined;
      }),
    });
    // Use a stateful server for realism.
    const add = deps.addItem as jest.Mock;
    const first = await syncGuestCart(guestOf([line('a', 2), line('b', 1)]), { ...deps, addItem: add });
    expect(first.status).toBe('partial');
    expect(add.mock.calls.map((c) => c[1])).toEqual(['a', 'b']);

    add.mockClear();
    const second = await syncGuestCart(first.remaining!, { ...deps, addItem: add });

    expect(second.status).toBe('done');
    expect(add.mock.calls.map((c) => c[1])).toEqual(['b']); // 'a' is not sent again
    expect(getServer()).toBeDefined();
  });

  it('does not send anything when the account cart belongs to another outlet, and keeps every guest item', async () => {
    const { deps } = setup({}, cartOf([line('x', 1)], 'outlet-other'));
    const guest = guestOf([line('a', 1), line('b', 1)]);

    const result = await syncGuestCart(guest, deps);

    expect(result.status).toBe('conflict');
    expect(deps.addItem).not.toHaveBeenCalled();
    expect(result.remaining).toEqual(guest);
    expect(result.serverCart!.outletId).toBe('outlet-other');
  });

  it('keeps the remaining items when the server reports an outlet conflict mid-run (another device changed the cart)', async () => {
    const { deps } = setup({
      addItem: jest.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(httpError(409, 'other outlet')),
    });

    const result = await syncGuestCart(guestOf([line('a', 1), line('b', 1), line('c', 1)]), deps);

    expect(result.status).toBe('conflict');
    expect(result.synced).toBe(1);
    expect(result.remaining!.items.map((i) => i.menuItemId)).toEqual(['b', 'c']);
    expect(deps.addItem).toHaveBeenCalledTimes(2); // stopped, did not hammer the rest
  });

  /** A server that records mutation ids, like the real one. */
  const idempotentAdd = (dropReplies: number) => {
    const applied = new Map<string, number>();
    let drops = dropReplies;
    const addItem = jest.fn(async (_o: string, _m: string, quantity: number, mutationId: string) => {
      if (!applied.has(mutationId)) applied.set(mutationId, quantity);
      if (drops > 0) {
        drops -= 1;
        throw httpError(0, 'Network error');
      }
    });
    return { addItem, total: () => [...applied.values()].reduce((a, b) => a + b, 0) };
  };

  it('after a lost reply it re-sends the same id, so the item is added once', async () => {
    const server = idempotentAdd(1);
    const { deps } = setup({ addItem: server.addItem });

    const result = await syncGuestCart(guestOf([line('a', 2)]), deps);

    expect(result).toMatchObject({ status: 'done', synced: 1 });
    expect(server.addItem).toHaveBeenCalledTimes(2);
    expect(server.addItem.mock.calls[1][3]).toBe(server.addItem.mock.calls[0][3]);
    expect(server.total()).toBe(2);
  });

  it('keeps an item as UNCERTAIN with its id and stops; the next run re-sends that id and adds it once', async () => {
    const server = idempotentAdd(2);
    const { deps } = setup({ addItem: server.addItem });

    const first = await syncGuestCart(guestOf([line('a', 2), line('b', 1)]), deps);

    expect(first.status).toBe('unreachable');
    expect(first.remaining!.items.map((i) => i.menuItemId)).toEqual(['a', 'b']);
    expect(first.remaining!.items[0]).toMatchObject({ syncUncertain: true, syncMutationId: server.addItem.mock.calls[0][3] });

    const second = await syncGuestCart(first.remaining!, deps);

    expect(second.status).toBe('done');
    expect(server.total()).toBe(3);
  });

  it('saves the mutation id before sending, so an interrupted run re-uses it', async () => {
    const saved: Array<string | undefined> = [];
    let sentId = '';
    const { deps } = setup({
      saveRemaining: jest.fn(async (cart: CartData | null) => void saved.push(cart?.items[0]?.syncMutationId)),
      addItem: jest.fn(async (_o: string, _m: string, _q: number, mutationId: string) => {
        expect(saved).toContain(mutationId);
        sentId = mutationId;
      }),
    });

    await syncGuestCart(guestOf([line('a', 1)]), deps);

    expect(sentId).not.toBe('');
  });

  it('never infers success from quantities: a saved id is re-sent even if the dish is already in the cart', async () => {
    const interrupted = guestOf([{ ...line('a', 2), syncMutationId: 'saved-id', syncUncertain: true }]);
    const { deps } = setup({}, cartOf([line('a', 9)]));

    await syncGuestCart(interrupted, deps);

    expect(deps.addItem).toHaveBeenCalledWith('outlet-1', 'a', 2, 'saved-id');
  });

  it('loses nothing when the server cannot be reached at all', async () => {
    const { deps } = setup({ fetchServerCart: jest.fn().mockRejectedValue(httpError(0)) });
    const guest = guestOf([line('a', 1)]);

    const result = await syncGuestCart(guest, deps);

    expect(result).toMatchObject({ status: 'unreachable', synced: 0 });
    expect(result.remaining).toEqual(guest);
    expect(deps.addItem).not.toHaveBeenCalled();
    expect(deps.saveRemaining).not.toHaveBeenCalled(); // storage untouched
  });
});
