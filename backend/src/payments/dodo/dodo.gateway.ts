import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import DodoPayments from 'dodopayments';

/** Payment statuses Fleet24 derives from a Dodo payment (IntentStatus). */
export type DodoOutcome = 'succeeded' | 'failed' | 'cancelled' | 'pending';

/** The subset of a Dodo payment Fleet24 reads. */
export interface DodoPaymentView {
  payment_id: string;
  status?: string | null;
  total_amount: number;
  currency: string;
  checkout_session_id?: string | null;
  metadata?: Record<string, string | number | boolean> | null;
  payment_method_type?: string | null;
  error_code?: string | null;
  error_message?: string | null;
  created_at?: string;
  refunds?: Array<{ refund_id: string; status: string; amount?: number | null }>;
}

export interface DodoCheckoutSessionView {
  id: string;
  payment_id?: string | null;
  payment_status?: string | null;
  created_at: string;
}

/** Refund lookup result normalised to the refund engine's vocabulary. */
export interface GatewayRefundView {
  id: string;
  status: 'processed' | 'pending' | 'failed';
  notes: Record<string, unknown>;
}

/**
 * Thin wrapper around the official Dodo Payments SDK. Keeps every Dodo-specific call in one
 * place so the payment flow can be tested with a fake gateway, and so secrets never leave the
 * backend. Test mode uses https://test.dodopayments.com, live mode https://live.dodopayments.com.
 */
@Injectable()
export class DodoGateway {
  private readonly logger = new Logger(DodoGateway.name);
  private readonly client: DodoPayments | null;
  readonly environment: 'test_mode' | 'live_mode';
  readonly productId: string;
  private readonly webhookKey: string;
  private readonly publicApiBaseUrl: string;

  constructor(private readonly configService: ConfigService) {
    const apiKey = this.configService.get<string>('DODO_PAYMENTS_API_KEY', '')?.trim();
    this.webhookKey = this.configService.get<string>('DODO_PAYMENTS_WEBHOOK_KEY', '')?.trim() || '';
    this.environment =
      this.configService.get<string>('DODO_PAYMENTS_ENVIRONMENT', 'test_mode') === 'live_mode' ? 'live_mode' : 'test_mode';
    this.productId = this.configService.get<string>('DODO_ORDER_PRODUCT_ID', '')?.trim() || '';
    this.publicApiBaseUrl = (this.configService.get<string>('PUBLIC_API_BASE_URL', '') || '').trim().replace(/\/+$/, '');

    this.client = apiKey
      ? new DodoPayments({
          bearerToken: apiKey,
          environment: this.environment,
          webhookKey: this.webhookKey || null,
          timeout: 20_000,
          maxRetries: 2,
        })
      : null;

    if (!this.client) {
      this.logger.warn('DODO_PAYMENTS_API_KEY is not set: online payments are disabled until it is configured.');
    } else {
      this.logger.log(`Dodo Payments client initialised in ${this.environment}.`);
      if (!this.productId) this.logger.warn('DODO_ORDER_PRODUCT_ID is not set: checkout sessions cannot be created.');
      if (!this.webhookKey) this.logger.warn('DODO_PAYMENTS_WEBHOOK_KEY is not set: Dodo webhooks will be rejected.');
      if (!this.publicApiBaseUrl) this.logger.warn('PUBLIC_API_BASE_URL is not set: Dodo cannot return customers to Fleet24.');
    }
  }

  /** True when checkout sessions can be created. */
  isCheckoutReady(): boolean {
    return !!this.client && !!this.productId && !!this.publicApiBaseUrl;
  }

  /** The backend URL Dodo sends the customer to after checkout. */
  returnUrlFor(orderId: string, appReturnUrl: string): string {
    const params = new URLSearchParams({ orderId, returnUrl: appReturnUrl });
    return `${this.publicApiBaseUrl}/api/v1/payments/dodo/return?${params.toString()}`;
  }

  private requireClient(): DodoPayments {
    if (!this.client) throw new Error('Dodo Payments is not configured (DODO_PAYMENTS_API_KEY).');
    return this.client;
  }

  async createCheckoutSession(
    body: DodoPayments.CheckoutSessions.CheckoutSessionCreateParams,
    idempotencyKey: string,
  ): Promise<{ sessionId: string; checkoutUrl: string }> {
    const res = await this.requireClient().checkoutSessions.create(body, { idempotencyKey });
    if (!res.checkout_url) throw new Error('Dodo did not return a checkout URL.');
    return { sessionId: res.session_id, checkoutUrl: res.checkout_url };
  }

  async retrieveCheckoutSession(sessionId: string): Promise<DodoCheckoutSessionView> {
    return (await this.requireClient().checkoutSessions.retrieve(sessionId)) as DodoCheckoutSessionView;
  }

  async retrievePayment(paymentId: string): Promise<DodoPaymentView> {
    return (await this.requireClient().payments.retrieve(paymentId)) as unknown as DodoPaymentView;
  }

  /**
   * Verifies a webhook with the Standard Webhooks scheme (webhook-id, webhook-timestamp,
   * webhook-signature; 5-minute timestamp tolerance) and returns the parsed event.
   * Throws when the key is missing or the signature/timestamp is invalid.
   */
  verifyWebhook(rawBody: string, headers: Record<string, string>): { type: string; data: any; timestamp?: string } {
    if (!this.webhookKey) throw new Error('DODO_PAYMENTS_WEBHOOK_KEY is not configured.');
    const client = this.client ?? new DodoPayments({ bearerToken: 'unused', webhookKey: this.webhookKey });
    return client.webhooks.unwrap(rawBody, { headers, key: this.webhookKey }) as any;
  }

  /**
   * Creates a refund and answers in the refund engine's HTTP-like vocabulary:
   * 2xx with { id, status } when Dodo accepted it, the API status code with an error description
   * when Dodo refused it, and a thrown error when the outcome is unknown (network/timeout).
   */
  async createRefundForEngine(
    providerPaymentId: string,
    productId: string,
    payload: { amount: number; notes: Record<string, unknown> },
    idempotencyKey: string,
  ): Promise<{ status: number; data: any }> {
    const client = this.requireClient();
    try {
      const refund = await client.refunds.create(
        {
          payment_id: providerPaymentId,
          currency: 'INR',
          items: [{ item_id: productId, amount: payload.amount, tax_inclusive: true }],
          reason: String(payload.notes.reason ?? 'Fleet24 order refund').slice(0, 3000),
          metadata: toDodoMetadata(payload.notes),
        },
        { idempotencyKey },
      );
      const status = mapRefundStatus(refund.status);
      if (status === 'failed') {
        return { status: 400, data: { error: { code: 'DODO_REFUND_FAILED', description: 'Dodo Payments marked the refund as failed.' } } };
      }
      return { status: 200, data: { id: refund.refund_id, status } };
    } catch (err: any) {
      if (err instanceof DodoPayments.APIConnectionError) throw err; // unknown outcome: retry later
      if (err instanceof DodoPayments.APIError && typeof err.status === 'number') {
        return { status: err.status, data: { error: { code: `DODO_${err.status}`, description: err.message } } };
      }
      throw err;
    }
  }

  /** Refunds Dodo knows for a payment, with the metadata Fleet24 attached, for reconciliation. */
  async listRefundsForPayment(providerPaymentId: string): Promise<GatewayRefundView[]> {
    const client = this.requireClient();
    const payment = (await client.payments.retrieve(providerPaymentId)) as unknown as DodoPaymentView;
    const views: GatewayRefundView[] = [];
    for (const item of payment.refunds ?? []) {
      const refund = await client.refunds.retrieve(item.refund_id);
      views.push({ id: refund.refund_id, status: mapRefundStatus(refund.status), notes: refund.metadata ?? {} });
    }
    return views;
  }
}

export function mapPaymentStatus(status?: string | null): DodoOutcome {
  if (status === 'succeeded') return 'succeeded';
  if (status === 'failed') return 'failed';
  if (status === 'cancelled') return 'cancelled';
  return 'pending';
}

export function mapRefundStatus(status?: string | null): 'processed' | 'pending' | 'failed' {
  if (status === 'succeeded') return 'processed';
  if (status === 'failed') return 'failed';
  return 'pending'; // pending | review
}

function toDodoMetadata(notes: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(notes)) {
    if (value === undefined || value === null) continue;
    out[key] = String(value).slice(0, 500);
  }
  return out;
}
