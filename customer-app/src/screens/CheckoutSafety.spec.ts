import { apiRequest, ApiError } from '../api/client';
import { runDodoCheckout } from '../api/dodoCheckout';
import { checkoutNoticeFor } from './CartScreen.notices';
import { paymentNoticeFor } from './OrdersScreen.notices';

declare const global: any;

jest.mock('../api/storage', () => ({
  authStorage: {
    getAccessToken: jest.fn(() => Promise.resolve('mock-access-token')),
  },
}));

const mockOpenAuthSessionAsync = jest.fn();
jest.mock('expo-web-browser', () => ({
  openAuthSessionAsync: (...args: unknown[]) => mockOpenAuthSessionAsync(...args),
  maybeCompleteAuthSession: jest.fn(),
}));
jest.mock('expo-linking', () => ({
  createURL: (path: string) => `fleet24://${path}`,
}));

const originalFetch = global.fetch;

/** Answers backend calls by path; `sync` responses are returned in order (last one repeats). */
function mockBackend(syncs: Array<Record<string, unknown> | Error>, session: Record<string, unknown> = {}) {
  const calls: Array<{ url: string; body?: string }> = [];
  let syncIndex = 0;
  global.fetch = jest.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, body: init?.body as string | undefined });
    if (url.endsWith('/payment-session')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          provider: 'dodo',
          orderId: 'ord-1',
          orderNumber: 'FL-1',
          checkoutUrl: 'https://test.checkout.dodopayments.com/session/cks_1',
          amount: 45000,
          currency: 'INR',
          ...session,
        }),
      };
    }
    if (url.endsWith('/sync')) {
      const next = syncs[Math.min(syncIndex++, syncs.length - 1)];
      if (next instanceof Error) throw next;
      return { ok: true, status: 200, json: async () => ({ orderId: 'ord-1', orderNumber: 'FL-1', ...next }) };
    }
    throw new Error(`unexpected ${url}`);
  });
  return calls;
}

describe('Customer checkout with Dodo Payments', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  it('opens the hosted checkout URL from the backend and sends the app return URL', async () => {
    mockOpenAuthSessionAsync.mockResolvedValue({ type: 'success', url: 'fleet24://payment-callback?status=placed' });
    const calls = mockBackend([{ outcome: 'placed', orderStatus: 'placed', paymentStatus: 'captured' }]);

    const result = await runDodoCheckout('ord-1', { delayMs: 0 });

    expect(result.outcome).toBe('placed');
    expect(mockOpenAuthSessionAsync).toHaveBeenCalledWith(
      'https://test.checkout.dodopayments.com/session/cks_1',
      'fleet24://payment-callback',
    );
    expect(JSON.parse(calls[0].body!)).toEqual({ returnUrl: 'fleet24://payment-callback' });
  });

  it('trusts the backend, not the redirect: a "placed" redirect with a pending backend stays pending', async () => {
    mockOpenAuthSessionAsync.mockResolvedValue({ type: 'success', url: 'fleet24://payment-callback?status=placed' });
    mockBackend([{ outcome: 'pending', orderStatus: 'pending_payment', paymentStatus: 'pending' }]);

    const result = await runDodoCheckout('ord-1', { attempts: 3, delayMs: 0 });

    expect(result.outcome).toBe('pending');
    expect(checkoutNoticeFor(result.outcome, 'FL-1').title).toBe('Verifying Payment');
  });

  it('waits for a webhook that lands just after the customer returns', async () => {
    mockOpenAuthSessionAsync.mockResolvedValue({ type: 'success', url: 'fleet24://payment-callback' });
    mockBackend([
      { outcome: 'pending', orderStatus: 'pending_payment', paymentStatus: 'pending' },
      { outcome: 'placed', orderStatus: 'placed', paymentStatus: 'captured' },
    ]);
    await expect(runDodoCheckout('ord-1', { delayMs: 0 })).resolves.toMatchObject({ outcome: 'placed' });
  });

  it('still finds a payment made before the customer closed the checkout', async () => {
    mockOpenAuthSessionAsync.mockResolvedValue({ type: 'dismiss' });
    mockBackend([{ outcome: 'placed', orderStatus: 'placed', paymentStatus: 'captured' }]);
    await expect(runDodoCheckout('ord-1', { delayMs: 0 })).resolves.toMatchObject({ outcome: 'placed' });
  });

  it('reports a closed checkout with no payment as dismissed', async () => {
    mockOpenAuthSessionAsync.mockResolvedValue({ type: 'cancel' });
    mockBackend([{ outcome: 'pending', orderStatus: 'pending_payment', paymentStatus: 'pending' }]);
    const result = await runDodoCheckout('ord-1', { attempts: 2, delayMs: 0 });
    expect(result.outcome).toBe('dismissed');
    expect(paymentNoticeFor(result.outcome)).toMatch(/Checkout closed/);
  });

  it.each([
    ['failed', 'Payment Failed'],
    ['cancelled', 'Checkout Cancelled'],
    ['expired', 'Checkout Expired'],
    ['conflict', undefined],
    ['review', 'Payment Under Review'],
  ])('passes through the backend outcome %s', async (outcome, title) => {
    mockOpenAuthSessionAsync.mockResolvedValue({ type: 'success', url: 'fleet24://payment-callback' });
    mockBackend([{ outcome, orderStatus: 'pending_payment', paymentStatus: outcome }]);
    const result = await runDodoCheckout('ord-1', { delayMs: 0 });
    expect(result.outcome).toBe(outcome);
    if (title) expect(checkoutNoticeFor(result.outcome, 'FL-1').title).toBe(title);
  });

  it('treats a network failure during the status check as pending, never as paid', async () => {
    mockOpenAuthSessionAsync.mockResolvedValue({ type: 'success', url: 'fleet24://payment-callback' });
    mockBackend([new Error('Network request failed')]);
    const result = await runDodoCheckout('ord-1', { attempts: 2, delayMs: 0 });
    expect(result.outcome).toBe('pending');
    expect(result.sync).toBeUndefined();
  });

  it('fails before opening a browser when the backend returns no checkout URL', async () => {
    mockBackend([], { checkoutUrl: '' });
    await expect(runDodoCheckout('ord-1', { delayMs: 0 })).rejects.toThrow('Payment could not be started');
    expect(mockOpenAuthSessionAsync).not.toHaveBeenCalled();
  });

  it('preserves ApiError with code ACTIVE_ORDER_IN_PROGRESS on checkout conflict', async () => {
    const mockBackendError = {
      statusCode: 400,
      error: 'Bad Request',
      code: 'ACTIVE_ORDER_IN_PROGRESS',
      message: 'You already have an active order #FL-ACTIVE-1 (preparing).',
      activeOrder: {
        id: 'ord-act-1',
        orderNumber: 'FL-ACTIVE-1',
        status: 'preparing',
        placedAt: '2026-11-15T06:00:00Z',
        totalPayable: '380.00',
      },
    };

    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 400,
      json: () => Promise.resolve(mockBackendError),
    });

    let caughtError: any;
    try {
      await apiRequest('/orders', {
        method: 'POST',
        body: JSON.stringify({ deliveryAddressId: 'addr-1' }),
      });
    } catch (err: any) {
      caughtError = err;
    }

    expect(caughtError).toBeInstanceOf(ApiError);
    expect(caughtError.code).toBe('ACTIVE_ORDER_IN_PROGRESS');
    expect(caughtError.activeOrder.orderNumber).toBe('FL-ACTIVE-1');
  });
});
