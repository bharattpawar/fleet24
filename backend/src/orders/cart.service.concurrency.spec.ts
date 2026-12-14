import 'reflect-metadata';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { CartService } from './cart.service';
import * as schema from '../database/schema';

/**
 * Concurrency regression tests for cart mutations.
 *
 * The fake database models what matters for the bugs: rows live in memory, every operation yields
 * to the event loop (so overlapping requests really interleave between a read and the write that
 * depends on it), `SELECT ... FOR UPDATE` on the customer row is a real mutex held until the
 * transaction ends, and the unique indexes (one cart per customer, one row per cart+menu item)
 * raise 23505 like Postgres. Without the customer lock these tests lose increments, create
 * duplicate carts or surface raw unique violations.
 *
 * Limits: this is a model of Postgres locking, not Postgres. A run against an isolated real
 * database (see cart.service.integration.spec.ts) is still needed before relying on it.
 */
describe('CartService concurrent mutations', () => {
  const CUSTOMER_ID = 'cust-1';
  const OUTLET_A = 'outlet-a';
  const OUTLET_B = 'outlet-b';
  const MENU_ITEM = 'item-1';

  const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

  class Mutex {
    private tail: Promise<void> = Promise.resolve();
    async acquire(): Promise<() => void> {
      let release!: () => void;
      const previous = this.tail;
      this.tail = new Promise<void>((resolve) => (release = resolve));
      await previous;
      return release;
    }
  }

  function setup(options: { failItemInsert?: boolean } = {}) {
    const state = {
      carts: [] as Array<{ id: string; customerId: string; outletId: string; promotionId: string | null }>,
      items: [] as Array<{ id: string; cartId: string; menuItemId: string; quantity: number }>,
      log: [] as string[],
      lockHeld: false,
      nextId: 1,
    };
    const mutex = new Mutex();
    const uniqueViolation = () => Object.assign(new Error('duplicate key value violates unique constraint'), { code: '23505' });

    const makeTx = () => {
      let release: (() => void) | null = null;
      const tx: any = {
        select: () => ({
          from: (table: unknown) => ({
            where: () => ({
              for: async () => {
                await tick();
                if (table === schema.users) {
                  state.log.push('lock');
                  release = await mutex.acquire();
                  state.lockHeld = true;
                  return [{ id: CUSTOMER_ID }];
                }
                return [];
              },
            }),
          }),
        }),
        query: {
          restaurantOutlets: {
            findFirst: async () => {
              await tick();
              return { id: 'any', restaurantId: 'rest-1', isActive: true, isAcceptingOrders: true, restaurant: { isActive: true } };
            },
          },
          menuItems: {
            findFirst: async () => {
              await tick();
              return { id: MENU_ITEM, name: 'Kulcha', isAvailable: true, outletOverrides: [] };
            },
          },
          customerCarts: {
            findFirst: async () => {
              await tick();
              state.log.push('read-cart');
              return state.carts.find((cart) => cart.customerId === CUSTOMER_ID);
            },
          },
          cartItems: {
            findFirst: async () => {
              await tick();
              return state.items[0];
            },
          },
        },
        insert: (table: unknown) => ({
          values: (values: any) => {
            const run = async (ignoreConflict: boolean) => {
              await tick();
              if (table === schema.customerCarts) {
                if (state.carts.some((cart) => cart.customerId === values.customerId)) {
                  if (ignoreConflict) return [];
                  throw uniqueViolation();
                }
                const row = { id: `cart-${state.nextId++}`, promotionId: null, ...values };
                state.carts.push(row);
                state.log.push('create-cart');
                return [row];
              }
              if (table === schema.cartItems) {
                if (options.failItemInsert) throw uniqueViolation();
                if (state.items.some((item) => item.cartId === values.cartId && item.menuItemId === values.menuItemId)) {
                  throw uniqueViolation();
                }
                const row = { id: `item-${state.nextId++}`, ...values };
                state.items.push(row);
                return [row];
              }
              return [];
            };
            const thenable: any = {
              onConflictDoNothing: () => ({ returning: () => run(true) }),
              returning: () => run(false),
              then: (resolve: any, reject: any) => run(false).then(resolve, reject),
            };
            return thenable;
          },
        }),
        update: (table: unknown) => ({
          set: (values: any) => ({
            where: async () => {
              await tick();
              if (table === schema.cartItems && state.items[0]) Object.assign(state.items[0], values);
              if (table === schema.customerCarts && state.carts[0]) Object.assign(state.carts[0], values);
              state.log.push(`update-${table === schema.cartItems ? 'item' : 'cart'}`);
            },
          }),
        }),
        delete: (table: unknown) => ({
          where: async () => {
            await tick();
            if (table === schema.cartItems) state.items.shift();
            if (table === schema.customerCarts) {
              state.carts.length = 0;
              state.items.length = 0; // ON DELETE CASCADE
            }
            state.log.push(`delete-${table === schema.cartItems ? 'item' : 'cart'}`);
          },
        }),
        release: () => {
          if (release) {
            state.lockHeld = false;
            release();
            release = null;
          }
        },
      };
      return tx;
    };

    const db: any = {
      transaction: async (callback: (tx: any) => Promise<unknown>) => {
        const tx = makeTx();
        try {
          return await callback(tx);
        } finally {
          tx.release();
        }
      },
    };

    const service = new CartService(db, {} as any);
    const summaryLockStates: boolean[] = [];
    jest.spyOn(service, 'getCart').mockImplementation(async () => {
      summaryLockStates.push(state.lockHeld);
      return { items: state.items.map((item) => ({ ...item })) } as any;
    });

    return { service, state, summaryLockStates };
  }

  const add = (service: CartService, outletId = OUTLET_A, quantity = 1) =>
    service.addItem(CUSTOMER_ID, { outletId, menuItemId: MENU_ITEM, quantity });

  it('never loses an increment when many adds for one item overlap', async () => {
    const { service, state } = setup();

    const results = await Promise.allSettled(Array.from({ length: 25 }, () => add(service)));

    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(0);
    expect(state.carts).toHaveLength(1);
    expect(state.items).toHaveLength(1);
    expect(state.items[0].quantity).toBe(25);
  });

  it('creates exactly one cart and never leaks a unique violation when first adds race', async () => {
    const { service, state } = setup();

    const results = await Promise.allSettled(Array.from({ length: 10 }, () => add(service)));

    const failures = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(failures.map((f) => f.reason?.message)).toEqual([]);
    expect(state.carts).toHaveLength(1);
    expect(state.log.filter((entry) => entry === 'create-cart')).toHaveLength(1);
    expect(state.items).toHaveLength(1);
    expect(state.items[0].quantity).toBe(10);
  });

  it('enforces a single outlet: of two simultaneous first adds exactly one wins and the other gets a 409', async () => {
    const { service, state } = setup();

    const results = await Promise.allSettled([add(service, OUTLET_A), add(service, OUTLET_B)]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toBeInstanceOf(ConflictException);
    expect(rejected[0].reason.getResponse()).toMatchObject({ currentOutletId: expect.any(String), newOutletId: expect.any(String) });
    expect(state.carts).toHaveLength(1);
    expect(state.items).toHaveLength(1);
    expect(state.items[0].quantity).toBe(1);
  });

  it('never exceeds the 50-per-item cap under concurrent adds', async () => {
    const { service, state } = setup();

    const results = await Promise.allSettled(Array.from({ length: 60 }, () => add(service)));

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(50);
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(rejected).toHaveLength(10);
    expect(rejected.every((r) => r.reason instanceof BadRequestException)).toBe(true);
    expect(state.items[0].quantity).toBe(50);
  });

  it('takes the customer lock before reading or writing any cart row', async () => {
    const { service, state } = setup();

    await add(service);
    await service.updateItemQuantity(CUSTOMER_ID, state.items[0].id, { quantity: 3 });
    await service.removePromoCode(CUSTOMER_ID);
    await service.clearCart(CUSTOMER_ID);

    // Every transaction starts with the lock: a 'lock' precedes the first cart access in each.
    expect(state.log[0]).toBe('lock');
    const lockIndexes = state.log.map((entry, index) => (entry === 'lock' ? index : -1)).filter((i) => i >= 0);
    expect(lockIndexes).toHaveLength(4);
    for (const [position, lockAt] of lockIndexes.entries()) {
      const nextLock = lockIndexes[position + 1] ?? state.log.length;
      const section = state.log.slice(lockAt + 1, nextLock);
      expect(section.length).toBeGreaterThan(0);
    }
  });

  it('builds the cart summary only after the lock is released (no lock held across provider calls)', async () => {
    const { service, summaryLockStates } = setup();

    await add(service);
    await service.removePromoCode(CUSTOMER_ID);

    expect(summaryLockStates).toEqual([false, false]);
  });

  it('turns a unique-constraint violation into a retryable 409, never a raw error', async () => {
    const { service } = setup({ failItemInsert: true });

    await expect(add(service)).rejects.toBeInstanceOf(ConflictException);
  });

  it('serializes update and add on the same item: the final quantity matches one serial order', async () => {
    const { service, state } = setup();
    await add(service, OUTLET_A, 2);
    const itemId = state.items[0].id;

    await Promise.all([
      service.updateItemQuantity(CUSTOMER_ID, itemId, { quantity: 10 }),
      add(service, OUTLET_A, 1),
    ]);

    // update-then-add => 11, add-then-update => 10. A lost update would give 3.
    expect([10, 11]).toContain(state.items[0].quantity);
  });

  it('keeps the cart consistent when removing the last item overlaps with an add', async () => {
    const { service, state } = setup();
    await add(service);
    const itemId = state.items[0].id;

    const results = await Promise.allSettled([service.removeItem(CUSTOMER_ID, itemId), add(service)]);

    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(0);
    // Either order is valid, but a cart must never exist without items or items without a cart.
    if (state.carts.length === 0) {
      expect(state.items).toHaveLength(0);
    } else {
      expect(state.items.length).toBeGreaterThan(0);
      expect(state.items.every((item) => item.cartId === state.carts[0].id)).toBe(true);
    }
  });
});
