import 'reflect-metadata';
import { PaymentsController } from './payments.controller';

describe('PaymentsController hosted checkout page', () => {
  const ATTACK = '"></script><script>alert(document.domain)</script>';

  function makeController(nodeEnv: string, orderStatus = 'pending_payment', paymentsFlag = 'true') {
    const paymentsService = {
      getOrderForCheckout: jest.fn().mockResolvedValue({
        order: { id: 'order-1', orderNumber: 'F24-1001', totalPayable: '249.00', status: orderStatus },
        payment: { providerOrderId: 'order_RZP_1' },
        keyId: 'rzp_test_key',
        amountInPaise: 24900,
      }),
    };
    const configService = {
      get: jest.fn((key: string) =>
        key === 'NODE_ENV' ? nodeEnv : key === 'ONLINE_PAYMENTS_ENABLED' ? paymentsFlag : undefined,
      ),
    };
    return new PaymentsController(paymentsService as any, {} as any, configService as any);
  }

  function makeRes() {
    const res: any = { headers: {} as Record<string, string> };
    res.setHeader = jest.fn((k: string, v: string) => {
      res.headers[k.toLowerCase()] = v;
    });
    res.status = jest.fn(() => res);
    res.type = jest.fn(() => res);
    res.send = jest.fn((body: string) => {
      res.body = body;
      return res;
    });
    res.redirect = jest.fn((code: number, url: string) => {
      res.redirectCode = code;
      res.redirectUrl = url;
    });
    return res;
  }

  it('never reflects an attacker-controlled returnUrl into the page', async () => {
    const controller = makeController('production');
    const res = makeRes();
    await controller.renderCheckout('order-1', { query: { returnUrl: ATTACK } } as any, res);

    expect(res.body).not.toContain('<script>alert');
    expect(res.body).not.toContain(ATTACK);
    expect(res.body).toContain('fleet24://payment-callback');
    expect(res.headers['content-security-policy']).toMatch(/script-src 'nonce-/);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  it('keeps an allowed development return URL outside production', async () => {
    const controller = makeController('development');
    const res = makeRes();
    await controller.renderCheckout(
      'order-1',
      { query: { returnUrl: 'http://localhost:8081/payment-callback' } } as any,
      res,
    );
    expect(res.body).toContain('http://localhost:8081/payment-callback');
  });

  it('renders no checkout while online payments are off', async () => {
    const controller = makeController('production', 'pending_payment', 'false');
    const res = makeRes();
    await controller.renderCheckout('order-1', { query: {} } as any, res);
    expect(res.status).toHaveBeenCalledWith(503);
    expect(res.body).toContain('Payments temporarily unavailable');
    expect(res.body).not.toContain('order_RZP_1');
  });

  it('refuses to render for orders that are no longer awaiting payment', async () => {
    const controller = makeController('production', 'placed');
    const res = makeRes();
    await controller.renderCheckout('order-1', { query: {} } as any, res);
    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.body).not.toContain('F24-1001');
  });

  it('redirect callback ignores non-allowlisted return URLs', async () => {
    const controller = makeController('production');
    const res = makeRes();
    await controller.redirectCallback(
      { body: { orderId: 'order-1', returnUrl: 'https://evil.example/steal', razorpay_signature: 'sig' } } as any,
      res,
    );
    expect(res.redirectCode).toBe(303);
    expect(res.redirectUrl.startsWith('fleet24://payment-callback?orderId=order-1')).toBe(true);
  });

  it('returns 503 when Razorpay keyId is not configured', async () => {
    const paymentsService = {
      getOrderForCheckout: jest.fn().mockResolvedValue({
        order: { id: 'order-1', orderNumber: 'F24-1001', totalPayable: '249.00', status: 'pending_payment' },
        payment: { providerOrderId: 'order_RZP_1', currency: 'INR' },
        keyId: '',
        amountInPaise: 24900,
      }),
    };
    const configService = { get: jest.fn() };
    const controller = new PaymentsController(paymentsService as any, {} as any, configService as any);
    const res = makeRes();
    await controller.renderCheckout('order-1', { query: {} } as any, res);
    expect(res.status).toHaveBeenCalledWith(503);
  });

  it('wires payment.failed handler and currency into checkout script', async () => {
    const controller = makeController('development');
    const res = makeRes();
    await controller.renderCheckout('order-1', { query: {} } as any, res);
    expect(res.body).toContain("rzp.on('payment.failed'");
    expect(res.body).toContain('status=failed&orderId=');
  });

  it('returns to the app without a cross-origin form post', async () => {
    const controller = makeController('production');
    const res = makeRes();
    await controller.renderCheckout('order-1', { query: {} } as any, res);
    expect(res.body).not.toContain('<form');
    expect(res.body).toContain('razorpay_signature=');
    expect(res.body).toContain('window.location.href = target');
  });
});
