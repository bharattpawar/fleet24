import { randomUUID } from 'crypto';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { eq, inArray, sql } from 'drizzle-orm';
import { BadRequestException, ConflictException } from '@nestjs/common';
import * as schema from '../database/schema';
import { AdminFinanceService } from './admin-finance.service';
import { FinancialSettingsService } from './financial-settings.service';

/**
 * Restaurant settlements against a REAL Postgres (migrations 0000-0033).
 *
 * Run ONLY against an isolated, migrated database on localhost; it creates and removes its rows:
 *   DATABASE_URL=postgresql://postgres:test@localhost:5433/fleet24_test NODE_ENV=test \
 *     npx jest src/admin/admin-finance.settlement.integration.spec.ts
 */
describe('Restaurant settlements (database)', () => {
  let pool: Pool;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  let service: AdminFinanceService;
  let settings: FinancialSettingsService;
  let restaurantId: string;
  let outletId: string;
  let customerId: string;
  const created = { restaurants: [] as string[], users: [] as string[] };

  const at = (iso: string) => new Date(iso);
  const day = (d: number, h = 12) => at(`2026-11-${String(d).padStart(2, '0')}T${String(h).padStart(2, '0')}:00:00.000Z`);

  beforeAll(async () => {
    const url = process.env.DATABASE_URL;
    if (!url || !['localhost', '127.0.0.1'].includes(new URL(url).hostname)) {
      throw new Error('DATABASE_URL must point to an isolated, migrated database on localhost.');
    }
    pool = new Pool({ connectionString: url, max: 20 });
    db = drizzle(pool, { schema });
    settings = new FinancialSettingsService(db as any);
    service = new AdminFinanceService(db as any, settings);
  });

  afterAll(async () => {
    await pool.end();
  });

  beforeEach(async () => {
    const [customer] = await db
      .insert(schema.users)
      .values({ fullName: 'Settlement Customer', phone: `+9197${Math.floor(10000000 + Math.random() * 89999999)}` })
      .returning();
    customerId = customer.id;
    const [restaurant] = await db
      .insert(schema.restaurants)
      .values({ name: 'Settlement Restaurant', slug: `settle-${randomUUID()}` })
      .returning();
    restaurantId = restaurant.id;
    const [outlet] = await db
      .insert(schema.restaurantOutlets)
      .values({ restaurantId, name: 'Settle Outlet', phone: '9876543210', address: 'Test', latitude: '28.47', longitude: '77.50' })
      .returning();
    outletId = outlet.id;
    created.restaurants.push(restaurantId);
    created.users.push(customerId);
    setCommission(0, 0);
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    const orderIds = (await db.select({ id: schema.orders.id }).from(schema.orders).where(eq(schema.orders.customerId, customerId))).map((o) => o.id);
    await db.delete(schema.restaurantSettlements).where(eq(schema.restaurantSettlements.restaurantId, restaurantId));
    if (orderIds.length) {
      const payments = await db.select({ id: schema.payments.id }).from(schema.payments).where(inArray(schema.payments.orderId, orderIds));
      if (payments.length) {
        await db.delete(schema.refunds).where(inArray(schema.refunds.paymentId, payments.map((p) => p.id)));
        await db.delete(schema.payments).where(inArray(schema.payments.id, payments.map((p) => p.id)));
      }
      await db.delete(schema.orders).where(inArray(schema.orders.id, orderIds));
    }
    await db.delete(schema.restaurantOutlets).where(eq(schema.restaurantOutlets.restaurantId, restaurantId));
    await db.delete(schema.restaurants).where(eq(schema.restaurants.id, restaurantId));
    await db.delete(schema.users).where(eq(schema.users.id, customerId));
  });

  function setCommission(percentage: number, fixedPerOrder: number) {
    jest.spyOn(settings, 'getActiveSettings').mockResolvedValue({
      versionId: 'test',
      versionNumber: 1,
      settings: {
        restaurantCommission: { commissionBasis: 'item_total', commissionPercentage: percentage, fixedCommissionPerOrder: fixedPerOrder },
      },
    } as any);
  }

  let sequence = 0;
  async function order(opts: { itemTotal?: number; status?: 'delivered' | 'cancelled' | 'rejected'; deliveredAt?: Date; tax?: number; deliveryFee?: number }) {
    const itemTotal = opts.itemTotal ?? 300;
    const tax = opts.tax ?? 15;
    const deliveryFee = opts.deliveryFee ?? 0;
    const status = opts.status ?? 'delivered';
    const [row] = await db
      .insert(schema.orders)
      .values({
        orderNumber: `SET-${Date.now()}-${sequence++}`,
        customerId,
        outletId,
        status,
        itemTotal: itemTotal.toFixed(2),
        taxAmount: tax.toFixed(2),
        deliveryFee: deliveryFee.toFixed(2),
        totalPayable: (itemTotal + tax + deliveryFee).toFixed(2),
        deliveryAddressSnapshot: {},
        deliveryLatitude: '28.47',
        deliveryLongitude: '77.50',
        deliveredAt: status === 'delivered' ? opts.deliveredAt ?? day(10) : null,
        cancelledAt: status === 'delivered' ? null : day(10),
      } as any)
      .returning();
    const [payment] = await db
      .insert(schema.payments)
      .values({ orderId: row.id, provider: 'razorpay', providerOrderId: `order_${randomUUID()}`, providerPaymentId: `pay_${randomUUID()}`, amount: row.totalPayable, status: 'captured' })
      .returning();
    return { ...row, paymentId: payment.id };
  }

  async function refund(paymentId: string, amount: number, status: 'processed' | 'pending' | 'failed' = 'processed', createdAt?: Date) {
    const [row] = await db
      .insert(schema.refunds)
      .values({ paymentId, idempotencyKey: `k_${randomUUID()}`, operationKey: `op_${randomUUID()}`, amount: amount.toFixed(2), reason: 'test', status, createdAt: createdAt ?? new Date() })
      .returning();
    return row;
  }

  const generate = (from: Date, to: Date) =>
    service.generateRestaurantSettlement('admin', { restaurantId, periodStart: from.toISOString(), periodEnd: to.toISOString() });
  const rowsFor = async (settlementId: string) => ({
    orders: await db.select().from(schema.restaurantSettlementOrders).where(eq(schema.restaurantSettlementOrders.settlementId, settlementId)),
    claims: await db.select().from(schema.restaurantSettlementRefundClaims).where(eq(schema.restaurantSettlementRefundClaims.settlementId, settlementId)),
  });

  describe('refund accounting', () => {
    it('does not deduct refunds of orders that were cancelled or rejected (the reproduced bug)', async () => {
      await order({});
      await order({});
      const cancelled = await order({ status: 'cancelled' });
      const rejected = await order({ status: 'rejected' });
      await refund(cancelled.paymentId, 315);
      await refund(rejected.paymentId, 315);

      const s = await generate(day(1, 0), day(30, 0));
      expect(s.grossOrderAmount).toBe('600.00');
      expect(s.refundDeductions).toBe('0.00');
      expect(s.netPayableAmount).toBe('600.00');
    });

    it('deducts a partial refund of a delivered order in full', async () => {
      const o = await order({});
      await refund(o.paymentId, 50);
      const s = await generate(day(1, 0), day(30, 0));
      expect(s.refundDeductions).toBe('50.00');
      expect(s.netPayableAmount).toBe('250.00');
    });

    it('deducts a full refund of a delivered order only up to its item total, not tax or fees', async () => {
      const o = await order({ itemTotal: 300, tax: 15, deliveryFee: 25 });
      await refund(o.paymentId, 340);
      const s = await generate(day(1, 0), day(30, 0));
      expect(s.refundDeductions).toBe('300.00');
      expect(s.netPayableAmount).toBe('0.00');
    });

    it('ignores refunds that are not processed (pending or failed)', async () => {
      const o = await order({});
      await refund(o.paymentId, 100, 'pending');
      await refund(o.paymentId, 100, 'failed');
      const s = await generate(day(1, 0), day(30, 0));
      expect(s.refundDeductions).toBe('0.00');
    });

    it('deducts a refund processed after the order was settled from the next settlement, once', async () => {
      const early = await order({ deliveredAt: day(5) });
      const first = await generate(day(1, 0), day(10, 0));
      expect(first.netPayableAmount).toBe('300.00');

      await refund(early.paymentId, 80); // processed after settlement #1
      await order({ deliveredAt: day(15) });
      const second = await generate(day(10, 0), day(20, 0));
      expect(second.grossOrderAmount).toBe('300.00');
      expect(second.refundDeductions).toBe('80.00');
      expect(second.netPayableAmount).toBe('220.00');

      await order({ deliveredAt: day(25) });
      const third = await generate(day(20, 0), day(30, 0));
      expect(third.refundDeductions).toBe('0.00');
      expect(third.netPayableAmount).toBe('300.00');
    });

    it('carries a refund forward when the payable cannot absorb it yet', async () => {
      const early = await order({ itemTotal: 300, deliveredAt: day(5) });
      await generate(day(1, 0), day(10, 0));
      await refund(early.paymentId, 300);

      await order({ itemTotal: 100, tax: 0, deliveredAt: day(15) });
      const second = await generate(day(10, 0), day(20, 0));
      expect(second.refundDeductions).toBe('100.00');
      expect(second.netPayableAmount).toBe('0.00');

      await order({ itemTotal: 150, tax: 0, deliveredAt: day(25) });
      const third = await generate(day(20, 0), day(30, 0));
      expect(third.refundDeductions).toBe('150.00');
      expect(third.netPayableAmount).toBe('0.00');

      await order({ itemTotal: 200, tax: 0, deliveredAt: day(28, 13) });
      const fourth = await generate(day(28, 12), day(29, 0));
      expect(fourth.refundDeductions).toBe('50.00'); // 300 - 100 - 150 still owed
      expect(fourth.netPayableAmount).toBe('150.00');
      const claimed = await db.select({ total: sql<string>`sum(amount)::text` }).from(schema.restaurantSettlementRefundClaims);
      expect(parseFloat(claimed[0].total)).toBeLessThanOrEqual(300 + 0.001); // never more than the refund
    });

    it('charges a fixed commission once for every order', async () => {
      setCommission(10, 2);
      await order({ itemTotal: 100 });
      await order({ itemTotal: 100 });
      await order({ itemTotal: 100 });
      const s = await generate(day(1, 0), day(30, 0));
      expect(s.commissionAmount).toBe('36.00'); // 3 x (10% of 100 + 2)
      expect(s.netPayableAmount).toBe('264.00');
    });
  });

  describe('duplicate protection', () => {
    it('does not settle orders again for an overlapping period (the reproduced bug)', async () => {
      await order({ deliveredAt: day(5) });
      await order({ deliveredAt: day(6) });
      const a = await generate(day(1, 0), day(30, 0));
      expect(a.grossOrderAmount).toBe('600.00');

      await expect(generate(day(2, 0), day(30, 0))).rejects.toBeInstanceOf(BadRequestException);

      await order({ deliveredAt: day(7) });
      const b = await generate(day(2, 0), day(30, 0)); // overlaps A, but only the new order is unsettled
      expect(b.grossOrderAmount).toBe('300.00');
      const total = await db.select().from(schema.restaurantSettlementOrders);
      expect(new Set(total.map((r) => r.orderId)).size).toBe(total.length);
    });

    it('returns the same settlement when the exact request is repeated', async () => {
      await order({});
      const a = await generate(day(1, 0), day(30, 0));
      const b = await generate(day(1, 0), day(30, 0));
      expect(b.id).toBe(a.id);
      const all = await db.select().from(schema.restaurantSettlements).where(eq(schema.restaurantSettlements.restaurantId, restaurantId));
      expect(all).toHaveLength(1);
    });

    it('treats the period as [start, end): consecutive periods never share an order', async () => {
      await order({ deliveredAt: day(10, 0) }); // exactly on the boundary
      await order({ deliveredAt: day(5) });
      const first = await generate(day(1, 0), day(10, 0));
      expect(first.grossOrderAmount).toBe('300.00'); // the boundary order is NOT in it
      const second = await generate(day(10, 0), day(20, 0));
      expect(second.grossOrderAmount).toBe('300.00'); // it IS here, exactly once
    });

    it('lets the orders of a failed settlement be settled again', async () => {
      await order({});
      const a = await generate(day(1, 0), day(30, 0));
      await service.approveRestaurantSettlement(customerId, a.id);
      await db.update(schema.restaurantSettlements).set({ status: 'approved' }).where(eq(schema.restaurantSettlements.id, a.id));
      service.setPayoutProvider({ processPayout: async () => ({ success: false, failureReason: 'bank down' }) });
      const failed = await service.processRestaurantSettlement(customerId, a.id);
      expect(failed.status).toBe('failed');
      expect((await rowsFor(a.id)).orders).toHaveLength(0);

      const retry = await generate(day(1, 0), day(30, 0));
      expect(retry.id).not.toBe(a.id);
      expect(retry.grossOrderAmount).toBe('300.00');
    });

    it('the database itself refuses a second live settlement for the same order', async () => {
      const o = await order({});
      const a = await generate(day(1, 0), day(30, 0));
      const [other] = await db
        .insert(schema.restaurantSettlements)
        .values({ restaurantId, periodStart: day(1, 0), periodEnd: day(2, 0), grossOrderAmount: '0', netPayableAmount: '0', idempotencyKey: `manual_${randomUUID()}` })
        .returning();
      await expect(
        db.insert(schema.restaurantSettlementOrders).values({ orderId: o.id, settlementId: other.id, itemTotal: '300.00' }),
      ).rejects.toThrow(/duplicate key|unique|violates/i);
      expect((await rowsFor(a.id)).orders).toHaveLength(1);
    });

    it('survives concurrent requests: every order settled exactly once, refunds claimed once', async () => {
      const orders = [];
      for (let i = 0; i < 6; i += 1) orders.push(await order({ deliveredAt: day(5 + i) }));
      await refund(orders[0].paymentId, 40);

      const periods: Array<[Date, Date]> = [
        [day(1, 0), day(30, 0)],
        [day(1, 0), day(30, 0)],
        [day(2, 0), day(30, 0)],
        [day(1, 0), day(8, 0)],
        [day(6, 0), day(30, 0)],
        [day(1, 0), day(30, 0)],
        [day(4, 0), day(12, 0)],
        [day(1, 0), day(30, 0)],
      ];
      const results = await Promise.allSettled(periods.map(([from, to]) => generate(from, to)));

      const settled = await db.select().from(schema.restaurantSettlementOrders);
      expect(settled).toHaveLength(6);
      expect(new Set(settled.map((r) => r.orderId)).size).toBe(6);

      const live = await db.select().from(schema.restaurantSettlements).where(eq(schema.restaurantSettlements.restaurantId, restaurantId));
      const gross = live.reduce((sum, s) => sum + parseFloat(s.grossOrderAmount), 0);
      const deductions = live.reduce((sum, s) => sum + parseFloat(s.refundDeductions), 0);
      expect(gross).toBe(1800);
      expect(deductions).toBe(40);

      for (const r of results) {
        if (r.status === 'rejected') expect(r.reason).toBeInstanceOf(BadRequestException); // "nothing left to settle"
      }
    });

    it('lets only one of two simultaneous processing requests succeed', async () => {
      await order({});
      const a = await generate(day(1, 0), day(30, 0));
      await service.approveRestaurantSettlement(customerId, a.id);
      const results = await Promise.allSettled([
        service.processRestaurantSettlement(customerId, a.id, 'UTR-1'),
        service.processRestaurantSettlement(customerId, a.id, 'UTR-2'),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const rejected = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
      expect(rejected.reason).toBeInstanceOf(ConflictException);
      const ledger = await db.select().from(schema.financialLedger).where(eq(schema.financialLedger.entryType, 'restaurant_settlement'));
      expect(ledger.filter((l) => l.entityId === restaurantId)).toHaveLength(1);
    });
  });
});
