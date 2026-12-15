import { randomUUID } from 'crypto';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { eq, inArray } from 'drizzle-orm';
import { ConflictException } from '@nestjs/common';
import * as schema from '../database/schema';
import { CartService } from './cart.service';

/**
 * Cart mutations against a REAL Postgres: parallel requests must not lose increments, create a
 * second cart, break the single-outlet rule or leak a unique violation.
 *
 * Run ONLY against an isolated, migrated test database (it creates and removes its own rows):
 *   DATABASE_URL=postgresql://postgres@localhost:5433/fleet24_test NODE_ENV=test \
 *     npx jest src/orders/cart.service.integration.spec.ts
 * Companion to the in-memory model in cart.service.concurrency.spec.ts.
 */
describe('CartService concurrent mutations (database)', () => {
  let pool: Pool;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  let service: CartService;
  let customerId: string;
  let restaurantId: string;
  let outletA: string;
  let outletB: string;
  let menuItemId: string;

  beforeAll(async () => {
    const url = process.env.DATABASE_URL;
    if (!url || !['localhost', '127.0.0.1'].includes(new URL(url).hostname)) {
      throw new Error('DATABASE_URL must point to an isolated, migrated database on localhost.');
    }
    pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 20 });
    db = drizzle(pool, { schema });
    service = new CartService(db as any, {} as any);
    // Only the cart mutation is under test; the priced summary needs settings and routing.
    jest.spyOn(service, 'getCart').mockResolvedValue(null);

    const [customer] = await db
      .insert(schema.users)
      .values({ fullName: 'Cart Concurrency Customer', phone: `+9198${Math.floor(10000000 + Math.random() * 89999999)}` })
      .returning();
    customerId = customer.id;

    const [restaurant] = await db
      .insert(schema.restaurants)
      .values({ name: 'Cart Concurrency Restaurant', slug: `cart-conc-${Date.now()}` })
      .returning();
    restaurantId = restaurant.id;

    const outletValues = (name: string) => ({
      restaurantId,
      name,
      phone: '9876543210',
      address: 'Test Sector, Greater Noida 201310',
      latitude: '28.4744',
      longitude: '77.5040',
      deliveryRadiusKm: '5.0',
    });
    const [a, b] = await db
      .insert(schema.restaurantOutlets)
      .values([outletValues('Cart Outlet A'), outletValues('Cart Outlet B')])
      .returning();
    outletA = a.id;
    outletB = b.id;

    const [category] = await db.insert(schema.menuCategories).values({ restaurantId, name: 'Cart Category' }).returning();
    const [item] = await db
      .insert(schema.menuItems)
      .values({ restaurantId, categoryId: category.id, name: 'Cart Kulcha', basePrice: '100.00' })
      .returning();
    menuItemId = item.id;
  });

  afterEach(async () => {
    await db.delete(schema.customerCarts).where(eq(schema.customerCarts.customerId, customerId));
  });

  afterAll(async () => {
    if (!pool) return;
    await db.delete(schema.customerCarts).where(eq(schema.customerCarts.customerId, customerId));
    await db.delete(schema.menuItems).where(eq(schema.menuItems.restaurantId, restaurantId));
    await db.delete(schema.menuCategories).where(eq(schema.menuCategories.restaurantId, restaurantId));
    await db.delete(schema.restaurantOutlets).where(inArray(schema.restaurantOutlets.id, [outletA, outletB]));
    await db.delete(schema.restaurants).where(eq(schema.restaurants.id, restaurantId));
    await db.delete(schema.users).where(eq(schema.users.id, customerId));
    await pool.end();
  });

  const add = (outletId: string, quantity = 1) => service.addItem(customerId, { outletId, menuItemId, quantity });
  const cartRows = () => db.select().from(schema.customerCarts).where(eq(schema.customerCarts.customerId, customerId));
  const itemRows = async () => {
    const carts = await cartRows();
    return carts.length
      ? db.select().from(schema.cartItems).where(eq(schema.cartItems.cartId, carts[0].id))
      : [];
  };

  it('keeps every increment when 30 adds arrive at once, starting from an empty cart', async () => {
    const results = await Promise.allSettled(Array.from({ length: 30 }, () => add(outletA)));

    expect(results.filter((r) => r.status === 'rejected').map((r) => (r as PromiseRejectedResult).reason?.message)).toEqual([]);
    expect(await cartRows()).toHaveLength(1);
    const items = await itemRows();
    expect(items).toHaveLength(1);
    expect(items[0].quantity).toBe(30);
  });

  it('allows only one outlet when adds for two outlets arrive at once', async () => {
    const results = await Promise.allSettled([add(outletA), add(outletB), add(outletA), add(outletB)]);

    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(rejected.every((r) => r.reason instanceof ConflictException)).toBe(true);
    expect(await cartRows()).toHaveLength(1);
    const outletIds = new Set((await cartRows()).map((c) => c.outletId));
    expect(outletIds.size).toBe(1);
  });

  it('never exceeds 50 of one item under concurrent adds', async () => {
    const results = await Promise.allSettled(Array.from({ length: 60 }, () => add(outletA)));

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(50);
    expect((await itemRows())[0].quantity).toBe(50);
  });
});

/** Idempotency of adds, against the same real database (migration 0032 applied). */
describe('CartService add idempotency (database)', () => {
  let pool: Pool;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  let service: CartService;
  const users: string[] = [];
  let restaurantId: string;
  let outletId: string;
  let menuItemId: string;

  beforeAll(async () => {
    const url = process.env.DATABASE_URL;
    if (!url || !['localhost', '127.0.0.1'].includes(new URL(url).hostname)) {
      throw new Error('DATABASE_URL must point to an isolated, migrated database on localhost.');
    }
    pool = new Pool({ connectionString: url, max: 20 });
    db = drizzle(pool, { schema });
    service = new CartService(db as any, {} as any);
    jest.spyOn(service, 'getCart').mockResolvedValue(null);
    for (let i = 0; i < 2; i += 1) {
      const [u] = await db.insert(schema.users).values({ fullName: 'Idem', phone: `+9192${Math.floor(10000000 + Math.random() * 89999999)}` }).returning();
      users.push(u.id);
    }
    const [r] = await db.insert(schema.restaurants).values({ name: 'Idem Restaurant', slug: `idem-${Date.now()}` }).returning();
    restaurantId = r.id;
    const [o] = await db
      .insert(schema.restaurantOutlets)
      .values({ restaurantId, name: 'Idem Outlet', phone: '9876543210', address: 'Alpha', latitude: '28.4744', longitude: '77.5040', deliveryRadiusKm: '5.0' })
      .returning();
    outletId = o.id;
    const [c] = await db.insert(schema.menuCategories).values({ restaurantId, name: 'Idem' }).returning();
    const [m] = await db.insert(schema.menuItems).values({ restaurantId, categoryId: c.id, name: 'Idem Dish', basePrice: '100.00' }).returning();
    menuItemId = m.id;
  });

  afterAll(async () => {
    if (!pool) return;
    await db.delete(schema.customerCarts).where(inArray(schema.customerCarts.customerId, users));
    await db.delete(schema.menuItems).where(eq(schema.menuItems.restaurantId, restaurantId));
    await db.delete(schema.menuCategories).where(eq(schema.menuCategories.restaurantId, restaurantId));
    await db.delete(schema.restaurantOutlets).where(eq(schema.restaurantOutlets.id, outletId));
    await db.delete(schema.restaurants).where(eq(schema.restaurants.id, restaurantId));
    await db.delete(schema.users).where(inArray(schema.users.id, users)); // records cascade
    await pool.end();
  });

  beforeEach(async () => {
    await db.delete(schema.customerCarts).where(inArray(schema.customerCarts.customerId, users));
    await db.delete(schema.cartMutations).where(inArray(schema.cartMutations.customerId, users));
  });

  const add = (customer: string, mutationId: string, quantity = 2) =>
    service.addItem(customer, { outletId, menuItemId, quantity, mutationId });
  const quantity = async (customer: string) => {
    const [cart] = await db.select().from(schema.customerCarts).where(eq(schema.customerCarts.customerId, customer));
    if (!cart) return 0;
    const items = await db.select().from(schema.cartItems).where(eq(schema.cartItems.cartId, cart.id));
    return items.reduce((sum, i) => sum + i.quantity, 0);
  };

  it('applies one add once however many times it arrives, even all at once', async () => {
    const id = randomUUID();
    await Promise.all(Array.from({ length: 10 }, () => add(users[0], id)));
    expect(await quantity(users[0])).toBe(2);
  });

  it('rejects the same id with a different payload', async () => {
    const id = randomUUID();
    await add(users[0], id, 2);
    await expect(add(users[0], id, 3)).rejects.toMatchObject({ status: 422 });
    expect(await quantity(users[0])).toBe(2);
  });

  it('scopes ids to the customer', async () => {
    const id = randomUUID();
    await add(users[0], id);
    await add(users[1], id);
    expect([await quantity(users[0]), await quantity(users[1])]).toEqual([2, 2]);
  });

  it('does not re-add after the cart is gone (checked out or cleared)', async () => {
    const id = randomUUID();
    await add(users[0], id);
    await db.delete(schema.customerCarts).where(eq(schema.customerCarts.customerId, users[0]));
    await add(users[0], id);
    expect(await quantity(users[0])).toBe(0);
  });

  it('records nothing when the change is refused, so the same id can succeed later', async () => {
    const id = randomUUID();
    await db.update(schema.menuItems).set({ isAvailable: false }).where(eq(schema.menuItems.id, menuItemId));
    await expect(add(users[0], id)).rejects.toThrow(/unavailable/);
    await db.update(schema.menuItems).set({ isAvailable: true }).where(eq(schema.menuItems.id, menuItemId));
    await add(users[0], id);
    expect(await quantity(users[0])).toBe(2);
  });

  it('cancelling an unapplied add means a late copy can never apply', async () => {
    const id = randomUUID();
    await expect(service.resolveMutation(users[0], id)).resolves.toEqual({ outcome: 'cancelled' });
    await expect(add(users[0], id)).rejects.toMatchObject({ status: 422 });
    expect(await quantity(users[0])).toBe(0);
    await expect(service.resolveMutation(users[0], id)).resolves.toEqual({ outcome: 'cancelled' });
  });

  it('a late add racing its cancellation ends in exactly one definite outcome', async () => {
    for (let i = 0; i < 10; i += 1) {
      await db.delete(schema.customerCarts).where(eq(schema.customerCarts.customerId, users[0]));
      const id = randomUUID();
      const [settled] = await Promise.all([service.resolveMutation(users[0], id), add(users[0], id).catch(() => undefined)]);
      expect(await quantity(users[0])).toBe(settled.outcome === 'applied' ? 2 : 0);
    }
  });
});
