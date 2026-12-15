import { BadRequestException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import * as crypto from 'crypto';
import { PaymentsService } from './payments.service';

/**
 * Webhook failures must be predictable and side-effect free: nothing is read or written, and the
 * log never contains the body, the signature or a secret.
 */
describe('PaymentsService webhook failures', () => {
  const SECRET = 'webhook-secret-for-this-test';
  const BODY = Buffer.from(JSON.stringify({ event: 'payment.captured', payload: { marker: 'BODY-MARKER' } }));

  function build(webhookSecret: string) {
    const db: any = new Proxy({}, { get: () => { throw new Error('the database must not be touched'); } });
    const config = {
      get: jest.fn((key: string, fallback?: unknown) =>
        ({ RAZORPAY_KEY_ID: 'rzp_test_x', RAZORPAY_KEY_SECRET: 'k', RAZORPAY_WEBHOOK_SECRET: webhookSecret, RAZORPAY_MODE: 'test' } as any)[key] ?? fallback,
      ),
    };
    const service = new PaymentsService(db, config as any);
    const logged: string[] = [];
    for (const level of ['log', 'warn', 'error', 'debug', 'verbose'] as const) {
      jest.spyOn((service as any).logger, level).mockImplementation((message: unknown) => {
        logged.push(String(message));
      });
    }
    return { service, logged };
  }
  const sign = (body: Buffer, secret = SECRET) => crypto.createHmac('sha256', secret).update(body).digest('hex');

  it('answers 503 when the webhook secret is not configured, without touching the database', async () => {
    const { service, logged } = build('');
    await expect(service.handleWebhook(BODY, sign(BODY))).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(logged.join('\n')).not.toContain('BODY-MARKER');
    expect(logged.join('\n')).not.toContain(sign(BODY));
  });

  it('answers 401 for a wrong signature, without touching the database or logging the request', async () => {
    const { service, logged } = build(SECRET);
    const bad = sign(BODY, 'another-secret');
    await expect(service.handleWebhook(BODY, bad)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(logged.join('\n')).not.toContain('BODY-MARKER');
    expect(logged.join('\n')).not.toContain(bad);
    expect(logged.join('\n')).not.toContain(SECRET);
  });

  it('answers 401 for a signature of the wrong length', async () => {
    const { service } = build(SECRET);
    await expect(service.handleWebhook(BODY, '00')).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('answers 400 for a correctly signed body that is not JSON', async () => {
    const { service } = build(SECRET);
    const junk = Buffer.from('not json');
    await expect(service.handleWebhook(junk, sign(junk))).rejects.toBeInstanceOf(BadRequestException);
  });
});
