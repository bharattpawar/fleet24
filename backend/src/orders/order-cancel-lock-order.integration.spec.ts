import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { eq } from 'drizzle-orm';
import * as schema from '../database/schema';
import { OrdersService } from './orders.service';

/**
 * Lock order between customer cancellation and payment capture, against a REAL Postgres.
 *
 * Payment finalization locks the customer row, then the order row. Cancellation used to update the
 * order first and then insert a history row naming the customer, whose foreign key needs a lock on
 * the customer row: the opposite order, so Postgres aborted one of the two as a deadlock.
 * The raw connection below plays the payment side exactly in that order.
 */
describe('Cancel vs payment capture lock order (database)', () => {
  let pool: Pool;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  let service: OrdersService;
  let customerId: string;
  let restaurantId: string;
  let outletId: string;
  let orderId: string;
  const unique = Date.now().toString().slice(-7);

  beforeAll(async () => {
    const url = process.env.DATABASE_URL;
    if (!url || !['localhost', '127.0.0.1'].includes(new URL(url).hostname)) {
      throw new Error('DATABASE_URL must point to an isolated, migrated database on localhost.');
    }
    pool = new Pool({ connectionString: url, max: 10 });
    db = drizzle(pool, { schema });
    service = new OrdersService(
      db as any,
      {} as any,
      { initiateOrderRefund: async () => undefined } as any,
      { publishDeliveryCancelled: () => undefined } as any,
      {} as any,
      { cleanupDeliveryForCancelledOrder: async () => ({}) } as any,
      {} as any,
    );
    const [customer] = await db.insert(schema.users).values({ fullName: 'Lock Order', phone: `+9193${unique}3` }).returning();
    customerId = customer.id;
    const [restaurant] = await db.insert(schema.restaurants).values({ name: 'Lock Restaurant', slug: `lock-${unique}` }).returning();
    restaurantId = restaurant.id;
    const [outlet] = await db
      .insert(schema.restaurantOutlets)
      .values({ restaurantId, name: 'Lock Outlet', phone: '9876543210', address: 'Alpha 1', latitude: '28.4682', longitude: '77.5117', deliveryRadiusKm: '5.0' })
      .returning();
    outletId = outlet.id;
    const [order] = await db
      .insert(schema.orders)
      .values({
        orderNumber: `LOCK-${unique}`,
        customerId,
        outletId,
        status: 'pending_payment',
        itemTotal: '100.00',
        deliveryFee: '30.00',
        taxAmount: '5.00',
        totalPayable: '135.00',
        deliveryAddressSnapshot: {},
        deliveryLatitude: '28.4720',
        deliveryLongitude: '77.5150',
      })
      .returning();
    orderId = order.id;
  });

  afterAll(async () => {
    if (!pool) return;
    await db.delete(schema.orderStatusHistory).where(eq(schema.orderStatusHistory.orderId, orderId));
    await db.delete(schema.orders).where(eq(schema.orders.id, orderId));
    await db.delete(schema.restaurantOutlets).where(eq(schema.restaurantOutlets.id, outletId));
    await db.delete(schema.restaurants).where(eq(schema.restaurants.id, restaurantId));
    await db.delete(schema.users).where(eq(schema.users.id, customerId));
    await pool.end();
  });

  it('does not deadlock when a cancel lands while payment capture holds the customer lock', async () => {
    const payment = await pool.connect();
    try {
      await payment.query('BEGIN');
      await payment.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [customerId]);

      const cancel = service.cancelOrder(customerId, orderId, {} as any).then(
        () => 'cancelled',
        (err) => `failed: ${err?.cause?.message ?? err?.message}`,
      );
      await new Promise((resolve) => setTimeout(resolve, 400)); // let the cancel take its first lock

      const capture = await payment
        .query('UPDATE orders SET updated_at = now() WHERE id = $1', [orderId])
        .then(
          () => 'captured',
          (err) => `failed: ${err.message}`,
        );
      await payment.query(capture === 'captured' ? 'COMMIT' : 'ROLLBACK');

      expect({ capture, cancel: await cancel }).toEqual({ capture: 'captured', cancel: 'cancelled' });
    } finally {
      payment.release();
    }
  });
});
