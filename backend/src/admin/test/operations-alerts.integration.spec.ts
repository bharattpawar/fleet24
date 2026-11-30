import { randomUUID } from 'crypto';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import * as schema from '../../database/schema';
import { AdminDashboardService } from '../admin-dashboard.service';
import { OrdersService } from '../../orders/orders.service';

/**
 * Database-backed checks for the live operations safety nets:
 *  - delayed-order detection on the admin dashboard
 *  - auto-cancel (+ refund) of paid orders the restaurant never accepted
 * Uses its own customer/restaurant/outlet and removes everything it created.
 */
describe('Operations alerts and auto-cancel (database)', () => {
  let pool: Pool;
  let db: any;
  const customer = randomUUID();
  const restaurant = randomUUID();
  const outlet = randomUUID();
  const ids = {
    placedLong: randomUUID(),
    placedFresh: randomUUID(),
    preparingLong: randomUUID(),
    deliveringShort: randomUUID(),
  };
  const refunds: string[] = [];
  const paymentsService = { initiateOrderRefund: jest.fn(async (orderId: string) => { refunds.push(orderId); }) };
  const riderOffersService = { cleanupDeliveryForCancelledOrder: jest.fn(async () => ({})) };
  const trackingPublisher = { publishDeliveryCancelled: jest.fn() };

  const insertOrder = async (id: string, status: string, minutesInStatus: number) => {
    await pool.query(
      `INSERT INTO orders(id, order_number, customer_id, outlet_id, status, item_total, total_payable,
         delivery_address_snapshot, delivery_latitude, delivery_longitude, placed_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, 200, 230, '{}'::jsonb, 28.47, 77.5, now() - make_interval(mins => $6), now() - make_interval(mins => $6))`,
      [id, `QA-${id.slice(0, 8)}`, customer, outlet, status, minutesInStatus],
    );
    await pool.query(
      `INSERT INTO order_status_history(order_id, previous_status, new_status, reason, created_at)
       VALUES ($1, NULL, $2, 'qa seed', now() - make_interval(mins => $3))`,
      [id, status, minutesInStatus],
    );
  };

  beforeAll(async () => {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL must point to a migrated database.');
    pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 3, ssl: { rejectUnauthorized: false } });
    db = drizzle(pool, { schema });
    await pool.query("INSERT INTO users(id, full_name) VALUES ($1, 'Ops QA Customer')", [customer]);
    await pool.query(
      "INSERT INTO restaurants(id, name, slug, verification_status) VALUES ($1, 'Ops QA Kitchen', $2, 'approved')",
      [restaurant, `ops-qa-${restaurant}`],
    );
    await pool.query(
      "INSERT INTO restaurant_outlets(id, restaurant_id, name, phone, address, latitude, longitude) VALUES ($1, $2, 'Ops QA Outlet', '9000000001', 'QA address', 28.47, 77.5)",
      [outlet, restaurant],
    );
    // Only one active order per customer is allowed, so the other three belong to extra QA users.
    await insertOrder(ids.placedLong, 'placed', 20);
    for (const [key, status, mins] of [
      ['placedFresh', 'placed', 2],
      ['preparingLong', 'preparing', 50],
      ['deliveringShort', 'out_for_delivery', 10],
    ] as const) {
      const extraCustomer = randomUUID();
      await pool.query("INSERT INTO users(id, full_name) VALUES ($1, 'Ops QA Extra')", [extraCustomer]);
      const id = ids[key];
      await pool.query(
        `INSERT INTO orders(id, order_number, customer_id, outlet_id, status, item_total, total_payable,
           delivery_address_snapshot, delivery_latitude, delivery_longitude, placed_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, 200, 230, '{}'::jsonb, 28.47, 77.5, now() - make_interval(mins => $6), now() - make_interval(mins => $6))`,
        [id, `QA-${id.slice(0, 8)}`, extraCustomer, outlet, status, mins],
      );
      await pool.query(
        `INSERT INTO order_status_history(order_id, previous_status, new_status, reason, created_at)
         VALUES ($1, NULL, $2, 'qa seed', now() - make_interval(mins => $3))`,
        [id, status, mins],
      );
    }
  });

  afterAll(async () => {
    if (!pool) return;
    await pool.query('DELETE FROM orders WHERE outlet_id = $1', [outlet]);
    await pool.query('DELETE FROM restaurant_outlets WHERE id = $1', [outlet]);
    await pool.query('DELETE FROM restaurants WHERE id = $1', [restaurant]);
    await pool.query("DELETE FROM users WHERE full_name IN ('Ops QA Customer', 'Ops QA Extra') AND created_at > now() - interval '1 hour'");
    await pool.end();
  });

  it('flags only orders that stayed too long in their current status', async () => {
    const service = new AdminDashboardService(db);
    const { items } = await service.getDelayedOrders(500);
    const mine = items.filter((i: any) => Object.values(ids).includes(i.orderId));
    const flagged = mine.map((i: any) => i.orderId).sort();
    expect(flagged).toEqual([ids.placedLong, ids.preparingLong].sort());
    const preparing = mine.find((i: any) => i.orderId === ids.preparingLong)!;
    expect(preparing.minutesInStatus).toBeGreaterThanOrEqual(49);
    expect(preparing.restaurantName).toBe('Ops QA Kitchen');
    expect(preparing.reason).toBe('Kitchen is taking long');
  });

  it('auto-cancels and refunds paid orders the restaurant did not accept in time', async () => {
    const orders = new OrdersService(
      db,
      {} as any,
      paymentsService as any,
      trackingPublisher as any,
      {} as any,
      riderOffersService as any,
      {} as any,
    );
    const cancelled = await orders.autoCancelUnacceptedOrders(10, 20, { outletId: outlet });
    expect(cancelled).toBe(1);

    const { rows } = await pool.query('SELECT id, status, cancellation_reason FROM orders WHERE outlet_id = $1', [outlet]);
    const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
    expect(byId[ids.placedLong].status).toBe('cancelled');
    expect(byId[ids.placedLong].cancellation_reason).toMatch(/did not accept/);
    expect(byId[ids.placedFresh].status).toBe('placed');
    expect(byId[ids.preparingLong].status).toBe('preparing');

    const history = await pool.query(
      "SELECT changed_by_user_id FROM order_status_history WHERE order_id = $1 AND new_status = 'cancelled'",
      [ids.placedLong],
    );
    expect(history.rows).toEqual([{ changed_by_user_id: null }]);
    expect(refunds).toEqual([ids.placedLong]);
    expect(riderOffersService.cleanupDeliveryForCancelledOrder).toHaveBeenCalledTimes(1);

    // Running again does nothing: the order is no longer 'placed'.
    expect(await orders.autoCancelUnacceptedOrders(10, 20, { outletId: outlet })).toBe(0);
  });
});
