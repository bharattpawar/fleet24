import { randomBytes, randomUUID } from 'crypto';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { UnauthorizedException } from '@nestjs/common';
import * as schema from '../../database/schema';
import { PaymentsService } from '../payments.service';
import { RefundReconciliationService } from '../refund-reconciliation.service';
import { DodoGateway, DodoPaymentView } from './dodo.gateway';
import { DodoPaymentsService } from './dodo-payments.service';

// The SDK's own Standard Webhooks dependency, used here to sign test deliveries like Dodo does.
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { Webhook } = require(require.resolve('standardwebhooks', { paths: [require.resolve('dodopayments')] }));

/**
 * Dodo Payments flow against a real database, with Dodo's API replaced by an in-memory fake
 * (no network). Webhook signatures are real Standard Webhooks signatures checked by the SDK.
 * Uses its own customer, restaurant and outlet, and removes everything it created.
 */
describe('Dodo Payments checkout (database)', () => {
  let pool: Pool;
  let db: any;
  let gateway: DodoGateway;
  let payments: PaymentsService;
  let dodo: DodoPaymentsService;
  const publisher = { publishOrderCreated: jest.fn() };

  const webhookKey = `whsec_${randomBytes(32).toString('base64')}`;
  const signer = new Webhook(webhookKey);
  const restaurant = randomUUID();
  const outlet = randomUUID();
  const customers: string[] = [];
  const appReturn = 'fleet24://payment-callback';

  // ---- In-memory Dodo ----------------------------------------------------------------------
  const sessions = new Map<string, { id: string; payment_id: string | null; payment_status: string | null; created_at: string; body: any }>();
  const dodoPayments = new Map<string, DodoPaymentView>();
  const dodoRefunds = new Map<string, { refund_id: string; payment_id: string; status: string; amount: number; metadata: any }>();
  const refundCalls: Array<{ paymentId: string; productId: string; amount: number; key: string }> = [];
  let nextRefundStatus: 'succeeded' | 'pending' | 'failed' | 'network' = 'pending';
  const sessionKeys = new Map<string, string>();

  /** What Dodo does when the customer pays on a session. */
  const pay = (sessionId: string, status: string, overrides: Partial<DodoPaymentView> = {}) => {
    const session = sessions.get(sessionId)!;
    const id = `pay_${randomBytes(6).toString('hex')}`;
    const payment: DodoPaymentView = {
      payment_id: id,
      status,
      total_amount: session.body.product_cart[0].amount,
      currency: 'INR',
      checkout_session_id: sessionId,
      metadata: session.body.metadata,
      refunds: [],
      ...overrides,
    };
    dodoPayments.set(id, payment);
    session.payment_id = id;
    session.payment_status = status;
    return payment;
  };
  const setStatus = (paymentId: string, status: string) => {
    const p = dodoPayments.get(paymentId)!;
    p.status = status;
    const s = sessions.get(p.checkout_session_id!)!;
    s.payment_status = status;
  };

  const signedDelivery = (type: string, data: any) => {
    const id = `msg_${randomBytes(8).toString('hex')}`;
    const body = JSON.stringify({ business_id: 'bus_test', type, timestamp: new Date().toISOString(), data });
    const now = new Date();
    const signature = signer.sign(id, now, body);
    return { body, headers: { 'webhook-id': id, 'webhook-timestamp': String(Math.floor(now.getTime() / 1000)), 'webhook-signature': signature } };
  };

  const createOrder = async (total = 230) => {
    const customer = randomUUID();
    customers.push(customer);
    await pool.query("INSERT INTO users(id, full_name, email) VALUES ($1, 'Dodo QA Customer', $2)", [customer, `dodo-qa-${customer}@example.com`]);
    const id = randomUUID();
    await pool.query(
      `INSERT INTO orders(id, order_number, customer_id, outlet_id, status, item_total, total_payable,
         delivery_address_snapshot, delivery_latitude, delivery_longitude)
       VALUES ($1, $2, $3, $4, 'pending_payment', $5, $5, $6::jsonb, 28.47, 77.5)`,
      [id, `DQA-${id.slice(0, 8)}`, customer, outlet, total, JSON.stringify({ city: 'Noida', postalCode: '201301', addressLine1: 'QA street' })],
    );
    return { id, customer };
  };
  const orderRow = async (id: string) => (await pool.query('SELECT status FROM orders WHERE id = $1', [id])).rows[0];
  const paymentRow = async (orderId: string) => (await pool.query('SELECT * FROM payments WHERE order_id = $1', [orderId])).rows[0];

  beforeAll(async () => {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL must point to a migrated database.');
    pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 10, ssl: { rejectUnauthorized: false } });
    db = drizzle(pool, { schema });
    await pool.query(
      "INSERT INTO restaurants(id, name, slug, verification_status) VALUES ($1, 'Dodo QA Kitchen', $2, 'approved')",
      [restaurant, `dodo-qa-${restaurant}`],
    );
    await pool.query(
      "INSERT INTO restaurant_outlets(id, restaurant_id, name, phone, address, latitude, longitude) VALUES ($1, $2, 'Dodo QA Outlet', '9000000002', 'QA address', 28.47, 77.5)",
      [outlet, restaurant],
    );

    const env: Record<string, unknown> = {
      NODE_ENV: 'test',
      DODO_PAYMENTS_API_KEY: 'test_key_not_used',
      DODO_PAYMENTS_WEBHOOK_KEY: webhookKey,
      DODO_PAYMENTS_ENVIRONMENT: 'test_mode',
      DODO_ORDER_PRODUCT_ID: 'pdt_fleet24_order',
      PUBLIC_API_BASE_URL: 'https://api.qa.fleet24.in',
      DODO_CHECKOUT_EXPIRY_MINUTES: 60,
    };
    const config = { get: (key: string, fallback?: unknown) => (key in env ? env[key] : fallback) } as any;

    gateway = new DodoGateway(config);
    jest.spyOn(gateway, 'createCheckoutSession').mockImplementation(async (body: any, key: string) => {
      // Same idempotency key -> same session, like Dodo.
      if (sessionKeys.has(key)) {
        const id = sessionKeys.get(key)!;
        return { sessionId: id, checkoutUrl: `https://test.checkout.dodopayments.com/session/${id}` };
      }
      const id = `cks_${randomBytes(6).toString('hex')}`;
      sessionKeys.set(key, id);
      sessions.set(id, { id, payment_id: null, payment_status: null, created_at: new Date().toISOString(), body });
      return { sessionId: id, checkoutUrl: `https://test.checkout.dodopayments.com/session/${id}` };
    });
    jest.spyOn(gateway, 'retrieveCheckoutSession').mockImplementation(async (id: string) => {
      const s = sessions.get(id);
      if (!s) throw new Error('404 session');
      return { id: s.id, payment_id: s.payment_id, payment_status: s.payment_status, created_at: s.created_at };
    });
    jest.spyOn(gateway, 'retrievePayment').mockImplementation(async (id: string) => {
      const p = dodoPayments.get(id);
      if (!p) throw new Error('404 payment');
      return { ...p, refunds: [...dodoRefunds.values()].filter((r) => r.payment_id === id).map((r) => ({ refund_id: r.refund_id, status: r.status, amount: r.amount })) };
    });
    jest.spyOn(gateway, 'createRefundForEngine').mockImplementation(async (paymentId, productId, payload, key) => {
      refundCalls.push({ paymentId, productId, amount: payload.amount, key });
      if (nextRefundStatus === 'network') throw Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' });
      const existing = [...dodoRefunds.values()].find((r) => r.metadata.__key === key);
      const refund = existing || {
        refund_id: `ref_${randomBytes(6).toString('hex')}`,
        payment_id: paymentId,
        status: nextRefundStatus,
        amount: payload.amount,
        metadata: { ...payload.notes, __key: key },
      };
      dodoRefunds.set(refund.refund_id, refund);
      if (refund.status === 'failed') return { status: 400, data: { error: { code: 'DODO_REFUND_FAILED', description: 'failed' } } };
      return { status: 200, data: { id: refund.refund_id, status: refund.status === 'succeeded' ? 'processed' : 'pending' } };
    });
    jest.spyOn(gateway, 'listRefundsForPayment').mockImplementation(async (paymentId: string) =>
      [...dodoRefunds.values()]
        .filter((r) => r.payment_id === paymentId)
        .map((r) => ({ id: r.refund_id, status: r.status === 'succeeded' ? 'processed' : r.status === 'failed' ? 'failed' : 'pending', notes: r.metadata })),
    );

    payments = new PaymentsService(db, config, publisher as any, gateway);
    const reconciliation = new RefundReconciliationService(db, payments);
    dodo = new DodoPaymentsService(db, config, gateway, payments, reconciliation);
  });

  afterAll(async () => {
    if (!pool) return;
    await pool.query(
      'DELETE FROM refunds WHERE payment_id IN (SELECT p.id FROM payments p JOIN orders o ON o.id = p.order_id WHERE o.outlet_id = $1)',
      [outlet],
    );
    await pool.query('DELETE FROM payments WHERE order_id IN (SELECT id FROM orders WHERE outlet_id = $1)', [outlet]);
    await pool.query('DELETE FROM audit_logs WHERE entity_id IN (SELECT id::text FROM orders WHERE outlet_id = $1)', [outlet]);
    await pool.query("DELETE FROM payment_webhook_events WHERE provider = 'dodo' AND payload->>'business_id' = 'bus_test'");
    await pool.query('DELETE FROM orders WHERE outlet_id = $1', [outlet]);
    await pool.query('DELETE FROM restaurant_outlets WHERE id = $1', [outlet]);
    await pool.query('DELETE FROM restaurants WHERE id = $1', [restaurant]);
    await pool.query('DELETE FROM users WHERE id = ANY($1)', [customers]);
    await pool.end();
  });

  beforeEach(() => {
    publisher.publishOrderCreated.mockClear();
    nextRefundStatus = 'pending';
  });

  it('creates the checkout server-side with the order amount and reuses it on a second tap', async () => {
    const order = await createOrder(230.5);
    const first = await dodo.createSession(order.customer, order.id, appReturn);
    expect(first).toMatchObject({ provider: 'dodo', orderId: order.id, amount: 23050, currency: 'INR' });
    expect(first.checkoutUrl).toMatch(/^https:\/\/test\.checkout\.dodopayments\.com\//);

    const body = sessions.get(first.sessionId)!.body;
    expect(body.product_cart).toEqual([{ product_id: 'pdt_fleet24_order', quantity: 1, amount: 23050 }]);
    expect(body.metadata.fleet24_order_id).toBe(order.id);
    expect(body.return_url).toBe(
      `https://api.qa.fleet24.in/api/v1/payments/dodo/return?orderId=${order.id}&returnUrl=${encodeURIComponent(appReturn)}`,
    );
    expect(body.allowed_payment_method_types).toEqual(expect.arrayContaining(['credit', 'debit']));

    const again = await dodo.createSession(order.customer, order.id, appReturn);
    expect(again.sessionId).toBe(first.sessionId);
    const row = await paymentRow(order.id);
    expect(row).toMatchObject({ provider: 'dodo', provider_order_id: first.sessionId, status: 'pending', amount: '230.50' });
  });

  it('does not place an order from the browser return alone', async () => {
    const order = await createOrder();
    const s = await dodo.createSession(order.customer, order.id, appReturn);
    pay(s.sessionId, 'requires_customer_action');
    const state = await dodo.syncFromReturnPage(order.id);
    expect(state?.outcome).toBe('pending');
    expect((await orderRow(order.id)).status).toBe('pending_payment');
    expect(publisher.publishOrderCreated).not.toHaveBeenCalled();
  });

  it('places the order once from a signed webhook and ignores repeated deliveries', async () => {
    const order = await createOrder();
    const s = await dodo.createSession(order.customer, order.id, appReturn);
    const p = pay(s.sessionId, 'succeeded');
    const delivery = signedDelivery('payment.succeeded', { payment_id: p.payment_id });

    await dodo.handleWebhook(delivery.body, delivery.headers);
    await expect(dodo.handleWebhook(delivery.body, delivery.headers)).resolves.toMatchObject({ duplicate: true });
    // A second, different delivery about the same payment changes nothing either.
    const another = signedDelivery('payment.succeeded', { payment_id: p.payment_id });
    await dodo.handleWebhook(another.body, another.headers);
    await dodo.syncOrderPaymentForCustomer(order.customer, order.id);

    expect((await orderRow(order.id)).status).toBe('placed');
    const row = await paymentRow(order.id);
    expect(row).toMatchObject({ status: 'captured', provider_payment_id: p.payment_id });
    expect(publisher.publishOrderCreated).toHaveBeenCalledTimes(1);
    const history = await pool.query("SELECT count(*)::int AS n FROM order_status_history WHERE order_id = $1 AND new_status = 'placed'", [order.id]);
    expect(history.rows[0].n).toBe(1);
  });

  it('rejects webhooks with a bad signature without touching the order', async () => {
    const order = await createOrder();
    const s = await dodo.createSession(order.customer, order.id, appReturn);
    const p = pay(s.sessionId, 'succeeded');
    const delivery = signedDelivery('payment.succeeded', { payment_id: p.payment_id });
    const forged = { ...delivery.headers, 'webhook-signature': 'v1,' + Buffer.from('nope').toString('base64') };
    await expect(dodo.handleWebhook(delivery.body, forged)).rejects.toThrow(UnauthorizedException);
    await expect(dodo.handleWebhook(delivery.body.replace('bus_test', 'bus_evil'), delivery.headers)).rejects.toThrow(UnauthorizedException);
    await expect(dodo.handleWebhook(delivery.body, {})).rejects.toThrow(UnauthorizedException);
    expect((await orderRow(order.id)).status).toBe('pending_payment');
  });

  it('handles out-of-order events: a stale "failed" event never undoes a success', async () => {
    const order = await createOrder();
    const s = await dodo.createSession(order.customer, order.id, appReturn);
    const p = pay(s.sessionId, 'processing');
    const failedEvent = signedDelivery('payment.failed', { payment_id: p.payment_id, status: 'failed' });
    setStatus(p.payment_id, 'succeeded'); // Dodo's API already says succeeded when the late event lands
    await dodo.handleWebhook(failedEvent.body, failedEvent.headers);
    expect((await orderRow(order.id)).status).toBe('placed');

    // And once captured, even a payment that Dodo now reports failed does not downgrade it.
    setStatus(p.payment_id, 'failed');
    const late = signedDelivery('payment.failed', { payment_id: p.payment_id });
    await dodo.handleWebhook(late.body, late.headers);
    expect((await paymentRow(order.id)).status).toBe('captured');
    expect((await orderRow(order.id)).status).toBe('placed');
  });

  it('records a failed payment, keeps the order payable, and places it after a successful retry', async () => {
    const order = await createOrder();
    const first = await dodo.createSession(order.customer, order.id, appReturn);
    pay(first.sessionId, 'failed', { error_code: 'DECLINED' });
    const afterFail = await dodo.syncOrderPaymentForCustomer(order.customer, order.id);
    expect(afterFail).toMatchObject({ outcome: 'failed', orderStatus: 'pending_payment' });

    const retry = await dodo.createSession(order.customer, order.id, appReturn);
    expect(retry.sessionId).not.toBe(first.sessionId);
    const meta = (await paymentRow(order.id)).raw_response_metadata;
    expect(meta.previousSessions.map((x: any) => x.sessionId)).toContain(first.sessionId);

    pay(retry.sessionId, 'succeeded');
    const done = await dodo.syncOrderPaymentForCustomer(order.customer, order.id);
    expect(done).toMatchObject({ outcome: 'placed', orderStatus: 'placed', paymentStatus: 'captured' });
  });

  it('records a cancelled checkout as cancelled', async () => {
    const order = await createOrder();
    const s = await dodo.createSession(order.customer, order.id, appReturn);
    pay(s.sessionId, 'cancelled');
    await expect(dodo.syncOrderPaymentForCustomer(order.customer, order.id)).resolves.toMatchObject({ outcome: 'cancelled' });
  });

  it('never fulfils a payment whose amount or currency differs from the order', async () => {
    const order = await createOrder(230);
    const s = await dodo.createSession(order.customer, order.id, appReturn);
    pay(s.sessionId, 'succeeded', { total_amount: 100 });
    const state = await dodo.syncOrderPaymentForCustomer(order.customer, order.id);
    expect(state).toMatchObject({ outcome: 'review', orderStatus: 'pending_payment', paymentStatus: 'pending' });
    const audit = await pool.query("SELECT details FROM audit_logs WHERE entity_id = $1 AND action = 'payment_amount_mismatch'", [order.id]);
    expect(audit.rows[0].details).toMatchObject({ expectedPaise: 23000, reportedPaise: 100 });
    expect(publisher.publishOrderCreated).not.toHaveBeenCalled();
  });

  it('expires an abandoned checkout but still honours a late success', async () => {
    const order = await createOrder();
    const s = await dodo.createSession(order.customer, order.id, appReturn);
    await pool.query(
      `UPDATE payments SET updated_at = now() - interval '2 hours',
         raw_response_metadata = jsonb_set(raw_response_metadata, '{sessionCreatedAt}', to_jsonb((now() - interval '2 hours')::text))
       WHERE order_id = $1`,
      [order.id],
    );
    await dodo.reconcilePendingPayments(500);
    expect((await paymentRow(order.id)).status).toBe('expired');

    pay(s.sessionId, 'succeeded');
    const late = signedDelivery('payment.succeeded', { payment_id: sessions.get(s.sessionId)!.payment_id });
    await dodo.handleWebhook(late.body, late.headers);
    expect((await orderRow(order.id)).status).toBe('placed');
  });

  it('refunds a second successful payment on an already-paid order instead of fulfilling twice', async () => {
    const order = await createOrder();
    const first = await dodo.createSession(order.customer, order.id, appReturn);
    // The customer keeps the first checkout tab open and a new session is opened later.
    await pool.query(
      `UPDATE payments SET raw_response_metadata = jsonb_set(raw_response_metadata, '{sessionCreatedAt}', to_jsonb((now() - interval '1 hour')::text)) WHERE order_id = $1`,
      [order.id],
    );
    const second = await dodo.createSession(order.customer, order.id, appReturn);
    expect(second.sessionId).not.toBe(first.sessionId);

    const p2 = pay(second.sessionId, 'succeeded');
    const p1 = pay(first.sessionId, 'succeeded');
    for (const p of [p2, p1, p1]) {
      const d = signedDelivery('payment.succeeded', { payment_id: p.payment_id });
      await dodo.handleWebhook(d.body, d.headers);
    }

    expect(publisher.publishOrderCreated).toHaveBeenCalledTimes(1);
    const row = await paymentRow(order.id);
    expect(row.provider_payment_id).toBe(p2.payment_id);
    const dupCalls = refundCalls.filter((c) => c.paymentId === p1.payment_id);
    expect(dupCalls.length).toBeGreaterThanOrEqual(1);
    expect(new Set(dupCalls.map((c) => c.key))).toEqual(new Set([`fleet24-dup-${p1.payment_id}`]));
    expect(row.raw_response_metadata.duplicatePayments).toEqual([
      expect.objectContaining({ paymentId: p1.payment_id, refundStatus: 'pending', amountInPaise: 23000 }),
    ]);
  });

  it('refunds through Dodo and completes the refund from the refund webhook', async () => {
    const order = await createOrder(150);
    const s = await dodo.createSession(order.customer, order.id, appReturn);
    const p = pay(s.sessionId, 'succeeded');
    await dodo.syncOrderPaymentForCustomer(order.customer, order.id);

    const result: any = await payments.initiateOrderRefund(order.id, 'Restaurant rejected the order');
    expect(result.status).toBe('pending');
    const call = refundCalls.find((c) => c.paymentId === p.payment_id)!;
    expect(call).toMatchObject({ productId: 'pdt_fleet24_order', amount: 15000 });

    // Dodo finishes the refund and tells us.
    const refund = [...dodoRefunds.values()].find((r) => r.payment_id === p.payment_id)!;
    refund.status = 'succeeded';
    const d = signedDelivery('refund.succeeded', { refund_id: refund.refund_id, payment_id: p.payment_id, status: 'succeeded' });
    await dodo.handleWebhook(d.body, d.headers);

    const rows = await pool.query('SELECT status, provider_refund_id FROM refunds WHERE payment_id = $1', [(await paymentRow(order.id)).id]);
    expect(rows.rows).toEqual([{ status: 'processed', provider_refund_id: refund.refund_id }]);
    expect((await paymentRow(order.id)).status).toBe('refunded');
  });

  it('keeps a refund pending when Dodo cannot be reached, and retries with the same key', async () => {
    const order = await createOrder(120);
    const s = await dodo.createSession(order.customer, order.id, appReturn);
    const p = pay(s.sessionId, 'succeeded');
    await dodo.syncOrderPaymentForCustomer(order.customer, order.id);

    nextRefundStatus = 'network';
    const first: any = await payments.initiateOrderRefund(order.id, 'Customer cancelled');
    expect(first.status).toBe('pending');
    const stored = (await pool.query('SELECT id, status, idempotency_key FROM refunds WHERE payment_id = $1', [(await paymentRow(order.id)).id])).rows[0];
    expect(stored.status).toBe('pending');

    nextRefundStatus = 'succeeded';
    const reconciliation = new RefundReconciliationService(db, payments);
    await expect(reconciliation.reconcileSingleRefund(stored.id)).resolves.toBe('processed');
    const keys = refundCalls.filter((c) => c.paymentId === p.payment_id).map((c) => c.key);
    expect(new Set(keys)).toEqual(new Set([stored.idempotency_key]));
  });

  it('marks a refund Dodo rejects as failed and keeps the payment captured', async () => {
    const order = await createOrder(90);
    const s = await dodo.createSession(order.customer, order.id, appReturn);
    pay(s.sessionId, 'succeeded');
    await dodo.syncOrderPaymentForCustomer(order.customer, order.id);

    nextRefundStatus = 'failed';
    await expect(payments.initiateOrderRefund(order.id, 'Customer cancelled')).rejects.toThrow('Refund rejected by the payment gateway');
    const refund = (await pool.query('SELECT status FROM refunds WHERE payment_id = $1', [(await paymentRow(order.id)).id])).rows[0];
    expect(refund.status).toBe('failed');
    // The money is still with Fleet24, so the payment stays captured for a person to resolve.
    expect((await paymentRow(order.id)).status).toBe('captured');
  });
});
