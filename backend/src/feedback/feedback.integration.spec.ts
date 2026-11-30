import { randomUUID } from 'crypto';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import * as schema from '../database/schema';
import { FeedbackService } from './feedback.service';

/** Ratings and complaints against a migrated database; removes everything it creates. */
describe('Order feedback (database)', () => {
  let pool: Pool;
  let service: FeedbackService;
  const customer = randomUUID();
  const other = randomUUID();
  const admin = randomUUID();
  const restaurant = randomUUID();
  const outlet = randomUUID();
  const riderUser = randomUUID();
  const rider = randomUUID();
  const delivered = randomUUID();
  const preparing = randomUUID();

  const order = (id: string, who: string, status: string) =>
    pool.query(
      `INSERT INTO orders(id, order_number, customer_id, outlet_id, status, item_total, total_payable,
         delivery_address_snapshot, delivery_latitude, delivery_longitude)
       VALUES ($1, $2, $3, $4, $5, 200, 230, '{}'::jsonb, 28.47, 77.5)`,
      [id, `FB-${id.slice(0, 8)}`, who, outlet, status],
    );

  beforeAll(async () => {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL must point to a migrated database.');
    pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 3, ssl: { rejectUnauthorized: false } });
    service = new FeedbackService(drizzle(pool, { schema }));
    await pool.query(
      "INSERT INTO users(id, full_name) VALUES ($1, 'FB QA Customer'), ($2, 'FB QA Other'), ($3, 'FB QA Admin'), ($4, 'FB QA Rider')",
      [customer, other, admin, riderUser],
    );
    await pool.query("INSERT INTO restaurants(id, name, slug, verification_status) VALUES ($1, 'FB QA Kitchen', $2, 'approved')", [restaurant, `fb-qa-${restaurant}`]);
    await pool.query(
      "INSERT INTO restaurant_outlets(id, restaurant_id, name, phone, address, latitude, longitude) VALUES ($1, $2, 'FB QA Outlet', '9000000002', 'QA', 28.47, 77.5)",
      [outlet, restaurant],
    );
    await pool.query("INSERT INTO riders(id, user_id, full_name, verification_status) VALUES ($1, $2, 'FB QA Rider', 'approved')", [rider, riderUser]);
    await order(delivered, customer, 'delivered');
    await order(preparing, other, 'preparing');
    await pool.query(
      "INSERT INTO deliveries(order_id, rider_id, status) VALUES ($1, $2, 'completed')",
      [delivered, rider],
    );
  });

  afterAll(async () => {
    if (!pool) return;
    await pool.query('DELETE FROM order_feedback WHERE outlet_id = $1', [outlet]);
    await pool.query('DELETE FROM audit_logs WHERE entity_id = $1', [delivered]);
    await pool.query('DELETE FROM deliveries WHERE order_id IN ($1, $2)', [delivered, preparing]);
    await pool.query('DELETE FROM orders WHERE outlet_id = $1', [outlet]);
    await pool.query('DELETE FROM riders WHERE id = $1', [rider]);
    await pool.query('DELETE FROM restaurant_outlets WHERE id = $1', [outlet]);
    await pool.query('DELETE FROM restaurants WHERE id = $1', [restaurant]);
    await pool.query('DELETE FROM users WHERE id IN ($1, $2, $3, $4)', [customer, other, admin, riderUser]);
    await pool.end();
  });

  it('accepts one rating per delivered order, with the rider attached', async () => {
    const saved = await service.submit(customer, delivered, {
      foodRating: 2,
      deliveryRating: 4,
      comment: '  Cold food  ',
      issueType: 'food_quality',
    });
    expect(saved).toMatchObject({ foodRating: 2, deliveryRating: 4, comment: 'Cold food', issueStatus: 'open' });
    const { rows } = await pool.query('SELECT rider_id, outlet_id FROM order_feedback WHERE order_id = $1', [delivered]);
    expect(rows[0]).toEqual({ rider_id: rider, outlet_id: outlet });

    await expect(service.submit(customer, delivered, { foodRating: 5 })).rejects.toThrow('already rated');
    expect((await service.getForCustomer(customer, delivered)).feedback?.foodRating).toBe(2);
  });

  it('refuses other customers and undelivered orders', async () => {
    await expect(service.submit(other, delivered, { foodRating: 5 })).rejects.toThrow('Order not found');
    await expect(service.submit(other, preparing, { foodRating: 5 })).rejects.toThrow('after it is delivered');
    expect((await service.getForCustomer(other, delivered)).feedback).toBeNull();
  });

  it('lists complaints for admin and resolves them once', async () => {
    const open = await service.adminList({ issue: 'open', outletId: outlet });
    expect(open.items).toHaveLength(1);
    expect(open.items[0]).toMatchObject({ orderId: delivered, restaurantName: 'FB QA Kitchen', riderName: 'FB QA Rider', customerName: 'FB QA Customer' });
    expect((await service.adminList({ maxRating: 1, outletId: outlet })).items).toHaveLength(0);

    await expect(service.resolve(admin, delivered, { resolutionNote: '  ' })).rejects.toThrow('Write what was done');
    const resolved = await service.resolve(admin, delivered, { resolutionNote: 'Refunded ₹50 as goodwill' });
    expect(resolved).toMatchObject({ issueStatus: 'resolved', resolvedBy: admin });
    await expect(service.resolve(admin, delivered, { resolutionNote: 'again' })).rejects.toThrow('already resolved');
    expect((await service.adminList({ issue: 'open', outletId: outlet })).items).toHaveLength(0);
    const audit = await pool.query("SELECT action FROM audit_logs WHERE entity_id = $1", [delivered]);
    expect(audit.rows).toEqual([{ action: 'complaint_resolved' }]);
  });

  it('summarises ratings for the last 30 days', async () => {
    const summary = await service.adminSummary();
    expect(summary.ratings).toBeGreaterThanOrEqual(1);
    expect(summary.averageFoodRating).not.toBeNull();
    expect(Array.isArray(summary.lowestRatedOutlets)).toBe(true);
    // One rating is below the 3-rating minimum, so this outlet is not ranked yet.
    expect(summary.lowestRatedOutlets.find((o) => o.outletId === outlet)).toBeUndefined();
  });
});
