import DodoPayments from 'dodopayments';
import { DodoGateway, mapPaymentStatus, mapRefundStatus } from './dodo.gateway';

const config = (env: Record<string, unknown>) => ({ get: (k: string, d?: unknown) => (k in env ? env[k] : d) }) as any;

describe('DodoGateway', () => {
  const ready = {
    DODO_PAYMENTS_API_KEY: 'test_key',
    DODO_PAYMENTS_WEBHOOK_KEY: `whsec_${Buffer.from('k'.repeat(32)).toString('base64')}`,
    DODO_ORDER_PRODUCT_ID: 'pdt_1',
    PUBLIC_API_BASE_URL: 'https://api.fleet24.in/',
  };

  it('defaults to test mode and only live_mode switches to live', () => {
    expect(new DodoGateway(config(ready)).environment).toBe('test_mode');
    expect(new DodoGateway(config({ ...ready, DODO_PAYMENTS_ENVIRONMENT: 'live_mode' })).environment).toBe('live_mode');
    expect(new DodoGateway(config({ ...ready, DODO_PAYMENTS_ENVIRONMENT: 'anything' })).environment).toBe('test_mode');
  });

  it('is not ready for checkout without key, product or public URL', () => {
    expect(new DodoGateway(config(ready)).isCheckoutReady()).toBe(true);
    for (const key of ['DODO_PAYMENTS_API_KEY', 'DODO_ORDER_PRODUCT_ID', 'PUBLIC_API_BASE_URL']) {
      expect(new DodoGateway(config({ ...ready, [key]: '' })).isCheckoutReady()).toBe(false);
    }
  });

  it('builds the return URL on the public API base', () => {
    const url = new DodoGateway(config(ready)).returnUrlFor('ord-1', 'fleet24://payment-callback');
    expect(url).toBe('https://api.fleet24.in/api/v1/payments/dodo/return?orderId=ord-1&returnUrl=fleet24%3A%2F%2Fpayment-callback');
  });

  it('maps Dodo statuses without inventing success', () => {
    expect(mapPaymentStatus('succeeded')).toBe('succeeded');
    expect(mapPaymentStatus('failed')).toBe('failed');
    expect(mapPaymentStatus('cancelled')).toBe('cancelled');
    for (const s of ['processing', 'requires_capture', 'requires_customer_action', null, undefined, 'something_new']) {
      expect(mapPaymentStatus(s as any)).toBe('pending');
    }
    expect(mapRefundStatus('succeeded')).toBe('processed');
    expect(mapRefundStatus('failed')).toBe('failed');
    expect(mapRefundStatus('review')).toBe('pending');
    expect(mapRefundStatus('pending')).toBe('pending');
  });

  describe('createRefundForEngine', () => {
    const setup = (impl: () => Promise<any>) => {
      const gateway = new DodoGateway(config(ready));
      const create = jest.fn(impl);
      (gateway as any).client.refunds.create = create;
      return { gateway, create };
    };

    it('sends an item refund in INR with the idempotency key', async () => {
      const { gateway, create } = setup(async () => ({ refund_id: 'ref_1', status: 'pending' }));
      const res = await gateway.createRefundForEngine('pay_1', 'pdt_1', { amount: 1500, notes: { operationKey: 'op', reason: 'r' } }, 'key-1');
      expect(res).toEqual({ status: 200, data: { id: 'ref_1', status: 'pending' } });
      expect(create).toHaveBeenCalledWith(
        expect.objectContaining({
          payment_id: 'pay_1',
          currency: 'INR',
          items: [{ item_id: 'pdt_1', amount: 1500, tax_inclusive: true }],
          metadata: { operationKey: 'op', reason: 'r' },
        }),
        { idempotencyKey: 'key-1' },
      );
    });

    it('reports a refund Dodo failed as a definitive rejection', async () => {
      const { gateway } = setup(async () => ({ refund_id: 'ref_2', status: 'failed' }));
      await expect(gateway.createRefundForEngine('pay', 'pdt', { amount: 1, notes: {} }, 'k')).resolves.toMatchObject({ status: 400 });
    });

    it('passes API status codes through and rethrows connection errors (outcome unknown)', async () => {
      const apiError = DodoPayments.APIError.generate(429, { message: 'slow down' }, 'slow down', new Headers());
      const { gateway } = setup(async () => { throw apiError; });
      await expect(gateway.createRefundForEngine('pay', 'pdt', { amount: 1, notes: {} }, 'k')).resolves.toMatchObject({ status: 429 });

      const conn = new DodoPayments.APIConnectionTimeoutError();
      const timeout = setup(async () => { throw conn; });
      await expect(timeout.gateway.createRefundForEngine('pay', 'pdt', { amount: 1, notes: {} }, 'k')).rejects.toBe(conn);
    });
  });

  it('refuses webhooks when no signing key is configured', () => {
    const gateway = new DodoGateway(config({ ...ready, DODO_PAYMENTS_WEBHOOK_KEY: '' }));
    expect(() => gateway.verifyWebhook('{}', { 'webhook-id': 'a', 'webhook-signature': 'b', 'webhook-timestamp': '1' })).toThrow(
      'DODO_PAYMENTS_WEBHOOK_KEY',
    );
  });
});
