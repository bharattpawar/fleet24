import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { and, asc, eq, inArray, lt, sql } from 'drizzle-orm';
import { DRIZZLE_CONNECTION } from '../../database/database.constants';
import * as schema from '../../database/schema';
import { PaymentsService } from '../payments.service';
import { RefundReconciliationService } from '../refund-reconciliation.service';
import { DodoGateway, DodoPaymentView, mapPaymentStatus } from './dodo.gateway';
import {
  parsePaymentReturnAllowlist,
  resolvePaymentReturnUrl,
} from '../payment-return-url.util';

/** What the customer app gets back when it opens Dodo checkout. */
export interface DodoSessionResult {
  provider: 'dodo';
  orderId: string;
  orderNumber: string;
  sessionId: string;
  checkoutUrl: string;
  amount: number; // paise
  currency: 'INR';
  status: 'pending';
}

/**
 * Where a payment stands after Fleet24 asked Dodo. `placed` and `conflict` mean the money was
 * confirmed by Dodo server-to-server; nothing here trusts the browser redirect.
 */
export type PaymentOutcome = 'placed' | 'conflict' | 'pending' | 'failed' | 'cancelled' | 'expired' | 'review';

export interface PaymentSyncResult {
  orderId: string;
  orderNumber: string;
  orderStatus: string;
  paymentStatus: string;
  outcome: PaymentOutcome;
}

type PaymentRow = typeof schema.payments.$inferSelect;

/** Session statuses that mean the customer can still pay on that checkout page. */
const OPEN_SESSION_STATUSES = new Set([undefined, null, 'requires_payment_method', 'requires_customer_action', 'requires_confirmation']);
/** Statuses where money may already be moving: never open a second checkout during these. */
const IN_FLIGHT_STATUSES = new Set(['processing', 'requires_capture', 'requires_merchant_action', 'partially_captured', 'partially_captured_and_capturable']);

const SESSION_REUSE_MS = 20 * 60 * 1000;
const MAX_TRACKED_SESSIONS = 10;

/**
 * Dodo Payments checkout for Fleet24 orders.
 *
 * Rules this service keeps:
 * - The amount always comes from the order in the database, never from the client.
 * - An order is only placed after Dodo itself reports the payment succeeded, read back from
 *   Dodo's API (webhook, the return page, the app's status check or the reconciliation job all
 *   go through the same `applyDodoPayment`), and the amount, currency and order match.
 * - Every path is idempotent: finalisation runs through PaymentsService.finalizeCapturedPayment,
 *   which locks the customer row and moves pending_payment -> placed exactly once.
 * - A captured payment is never downgraded by a late failed/cancelled event.
 */
@Injectable()
export class DodoPaymentsService {
  private readonly logger = new Logger(DodoPaymentsService.name);
  private readonly expiryMinutes: number;

  constructor(
    @Inject(DRIZZLE_CONNECTION)
    private readonly db: NodePgDatabase<typeof schema>,
    private readonly configService: ConfigService,
    private readonly gateway: DodoGateway,
    private readonly paymentsService: PaymentsService,
    private readonly refundReconciliation: RefundReconciliationService,
  ) {
    const raw = Number(this.configService.get<string | number>('DODO_CHECKOUT_EXPIRY_MINUTES', 60));
    this.expiryMinutes = Number.isFinite(raw) && raw >= 10 ? raw : 60;
  }

  // ---------------------------------------------------------------------------------------------
  // Checkout session
  // ---------------------------------------------------------------------------------------------

  resolveAppReturnUrl(candidate: unknown): string {
    const allowlist = parsePaymentReturnAllowlist(this.configService.get<string>('PAYMENT_RETURN_URL_ALLOWLIST'));
    const allowLocalDev = this.configService.get<string>('NODE_ENV') !== 'production';
    return resolvePaymentReturnUrl(candidate, allowlist, allowLocalDev);
  }

  async createSession(customerId: string, orderId: string, appReturnUrlCandidate?: unknown): Promise<DodoSessionResult> {
    if (!this.gateway.isCheckoutReady()) {
      throw new ServiceUnavailableException('Online payment is not available right now. Please try again later.');
    }

    const order = await this.paymentsService.assertOrderPayable(customerId, orderId);
    const appReturnUrl = this.resolveAppReturnUrl(appReturnUrlCandidate);
    const amountInPaise = this.paymentsService.convertRupeesToPaise(order.totalPayable);

    // One session decision per order at a time, so two taps cannot open two checkouts.
    return this.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`dodo-session:${order.id}`}))`);

      let payment = await tx.query.payments.findFirst({ where: eq(schema.payments.orderId, order.id) });

      if (payment?.status === 'captured' || payment?.status === 'refunded' || payment?.status === 'partially_refunded') {
        throw new BadRequestException('This order is already paid. Refresh your orders.');
      }

      if (payment && payment.provider !== 'dodo' && payment.providerOrderId) {
        // Checkout started on Razorpay before the switch. If Razorpay already took the money, its
        // webhook finalises the order; never open a second checkout and charge twice.
        if (await this.paymentsService.isLegacyRazorpayOrderPaid(payment.providerOrderId)) {
          throw new ConflictException('Your earlier payment is being confirmed. Refresh your order shortly.');
        }
      }

      const meta = (payment?.provider === 'dodo' ? (payment.rawResponseMetadata as any) : null) || {};

      if (payment?.provider === 'dodo' && payment.providerOrderId) {
        // Look at the newest open session before creating another one.
        const session = await this.gateway.retrieveCheckoutSession(payment.providerOrderId).catch((err) => {
          this.logger.warn(`Could not read Dodo session ${payment!.providerOrderId}: ${err?.message || err}`);
          throw new ServiceUnavailableException('Could not check your previous payment attempt. Please try again.');
        });

        if (session.payment_status === 'succeeded' && session.payment_id) {
          throw new ConflictException('Your payment went through and is being confirmed. Refresh your order.');
        }
        if (session.payment_status && IN_FLIGHT_STATUSES.has(session.payment_status)) {
          throw new ConflictException('Your payment is being processed. Please wait a moment and refresh.');
        }

        const createdAt = meta.sessionCreatedAt ? new Date(meta.sessionCreatedAt).getTime() : 0;
        const sameAmount = Number(meta.amountInPaise) === amountInPaise;
        const sameReturn = meta.appReturnUrl === appReturnUrl;
        if (
          OPEN_SESSION_STATUSES.has(session.payment_status as any) &&
          meta.checkoutUrl &&
          sameAmount &&
          sameReturn &&
          Date.now() - createdAt < SESSION_REUSE_MS
        ) {
          return this.toSessionResult(order, payment.providerOrderId, meta.checkoutUrl, amountInPaise);
        }
      }

      // Create (or move) the payment row to Dodo first, so the session metadata can carry its id.
      if (!payment) {
        [payment] = await tx
          .insert(schema.payments)
          .values({
            orderId: order.id,
            provider: 'dodo',
            amount: order.totalPayable,
            currency: 'INR',
            status: 'pending',
          })
          .returning();
      }

      const previousSessions: any[] = Array.isArray(meta.previousSessions) ? meta.previousSessions : [];
      if (payment.provider === 'dodo' && payment.providerOrderId) {
        previousSessions.push({ sessionId: payment.providerOrderId, createdAt: meta.sessionCreatedAt || null });
      }
      const legacy =
        payment.provider !== 'dodo' && payment.providerOrderId
          ? { provider: payment.provider, providerOrderId: payment.providerOrderId, switchedAt: new Date().toISOString() }
          : meta.legacyProvider || null;

      const attempt = previousSessions.length + 1;
      const customer = await tx.query.users.findFirst({ where: eq(schema.users.id, customerId) });
      const address = (order.deliveryAddressSnapshot as any) || {};

      let created: { sessionId: string; checkoutUrl: string };
      try {
        created = await this.gateway.createCheckoutSession(
          {
            product_cart: [{ product_id: this.gateway.productId, quantity: 1, amount: amountInPaise }],
            ...(customer?.email
              ? { customer: { email: customer.email, name: customer.fullName || undefined, phone_number: customer.phone || undefined } }
              : {}),
            billing_address: {
              country: 'IN',
              city: address.city || null,
              zipcode: address.postalCode || null,
              street: [address.addressLine1, address.addressLine2].filter(Boolean).join(', ') || null,
            },
            billing_currency: 'INR',
            allowed_payment_method_types: ['upi_intent', 'upi_collect', 'credit', 'debit'],
            feature_flags: {
              allow_currency_selection: false,
              allow_discount_code: false,
              allow_tax_id: false,
              redirect_immediately: true,
            },
            metadata: {
              fleet24_order_id: order.id,
              fleet24_order_number: order.orderNumber,
              fleet24_payment_id: payment.id,
            },
            return_url: this.gateway.returnUrlFor(order.id, appReturnUrl),
            cancel_url: this.gateway.returnUrlFor(order.id, appReturnUrl),
          } as any,
          `fleet24-session-${payment.id}-${attempt}`,
        );
      } catch (err: any) {
        this.logger.error(`Dodo checkout session failed for ${order.orderNumber}: ${err?.message || err}`);
        throw new ServiceUnavailableException('Could not start the payment. Please try again.');
      }

      await tx
        .update(schema.payments)
        .set({
          provider: 'dodo',
          providerOrderId: created.sessionId,
          providerPaymentId: null,
          amount: order.totalPayable,
          currency: 'INR',
          status: 'pending',
          failedAt: null,
          rawResponseMetadata: {
            gateway: 'dodo',
            environment: this.gateway.environment,
            productId: this.gateway.productId,
            checkoutUrl: created.checkoutUrl,
            sessionCreatedAt: new Date().toISOString(),
            amountInPaise,
            appReturnUrl,
            previousSessions: previousSessions.slice(-MAX_TRACKED_SESSIONS),
            ...(legacy ? { legacyProvider: legacy } : {}),
            ...(meta.duplicatePayments ? { duplicatePayments: meta.duplicatePayments } : {}),
          },
          updatedAt: new Date(),
        })
        .where(eq(schema.payments.id, payment.id));

      return this.toSessionResult(order, created.sessionId, created.checkoutUrl, amountInPaise);
    });
  }

  private toSessionResult(order: { id: string; orderNumber: string }, sessionId: string, checkoutUrl: string, amount: number): DodoSessionResult {
    return {
      provider: 'dodo',
      orderId: order.id,
      orderNumber: order.orderNumber,
      sessionId,
      checkoutUrl,
      amount,
      currency: 'INR',
      status: 'pending',
    };
  }

  // ---------------------------------------------------------------------------------------------
  // Status: ask Dodo, then apply
  // ---------------------------------------------------------------------------------------------

  /** Customer-triggered status check (after the checkout closes, or "check payment" in the app). */
  async syncOrderPaymentForCustomer(customerId: string, orderId: string): Promise<PaymentSyncResult> {
    const order = await this.db.query.orders.findFirst({
      where: and(eq(schema.orders.id, orderId), eq(schema.orders.customerId, customerId)),
    });
    if (!order) throw new NotFoundException('Order not found or does not belong to customer.');
    return this.syncOrderPayment(orderId);
  }

  /** Reads every Dodo checkout session this order opened and applies what Dodo reports. */
  async syncOrderPayment(orderId: string): Promise<PaymentSyncResult> {
    const payment = await this.db.query.payments.findFirst({
      where: eq(schema.payments.orderId, orderId),
      with: { order: true },
    });
    if (!payment || !payment.order) throw new NotFoundException('No payment found for this order.');

    if (payment.provider === 'dodo' && payment.status !== 'captured') {
      const sessionIds = this.sessionIdsOf(payment);
      for (const sessionId of sessionIds) {
        let session;
        try {
          session = await this.gateway.retrieveCheckoutSession(sessionId);
        } catch (err: any) {
          this.logger.warn(`Dodo session lookup failed for ${sessionId}: ${err?.message || err}`);
          continue; // unknown: leave as is, the next check or the webhook will settle it
        }
        if (!session.payment_id) continue;
        try {
          const dodoPayment = await this.gateway.retrievePayment(session.payment_id);
          await this.applyDodoPayment(dodoPayment, 'reconciliation');
        } catch (err: any) {
          this.logger.warn(`Dodo payment sync failed for ${session.payment_id}: ${err?.message || err}`);
        }
      }
    }

    return this.currentState(orderId);
  }

  private readonly publicSyncAt = new Map<string, number>();

  /**
   * Status check from the public return page. The page is reachable without a login, so it only
   * asks Dodo about orders that still have a pending Dodo payment, at most once every few seconds
   * per order; otherwise it reports the stored state.
   */
  async syncFromReturnPage(orderId: string): Promise<PaymentSyncResult | null> {
    const payment = await this.db.query.payments.findFirst({ where: eq(schema.payments.orderId, orderId) });
    if (!payment) return null;
    const now = Date.now();
    const last = this.publicSyncAt.get(orderId) || 0;
    if (payment.provider === 'dodo' && payment.status !== 'captured' && now - last > 5000) {
      this.publicSyncAt.set(orderId, now);
      if (this.publicSyncAt.size > 5000) {
        for (const [key, at] of this.publicSyncAt) if (now - at > 60000) this.publicSyncAt.delete(key);
      }
      return this.syncOrderPayment(orderId);
    }
    return this.currentState(orderId);
  }

  private sessionIdsOf(payment: PaymentRow): string[] {
    const meta = (payment.rawResponseMetadata as any) || {};
    const ids = [payment.providerOrderId, ...((meta.previousSessions || []) as any[]).map((s) => s?.sessionId)]
      .filter((id): id is string => typeof id === 'string' && id.length > 0);
    return [...new Set(ids)].slice(0, MAX_TRACKED_SESSIONS + 1);
  }

  async currentState(orderId: string): Promise<PaymentSyncResult> {
    const payment = await this.db.query.payments.findFirst({
      where: eq(schema.payments.orderId, orderId),
      with: { order: true },
    });
    if (!payment || !payment.order) throw new NotFoundException('No payment found for this order.');
    const order = payment.order;
    const meta = (payment.rawResponseMetadata as any) || {};

    let outcome: PaymentOutcome = 'pending';
    if (order.status === 'payment_conflict') outcome = 'conflict';
    else if (payment.status === 'captured' && order.status !== 'pending_payment') outcome = 'placed';
    else if (meta.reviewRequired) outcome = 'review';
    else if (payment.status === 'failed') outcome = 'failed';
    else if (payment.status === 'cancelled') outcome = 'cancelled';
    else if (payment.status === 'expired') outcome = 'expired';

    return {
      orderId: order.id,
      orderNumber: order.orderNumber,
      orderStatus: order.status,
      paymentStatus: payment.status,
      outcome,
    };
  }

  /**
   * Applies a payment as Dodo reports it. `payment` must come from Dodo's API or a verified
   * webhook. Safe to call any number of times, in any order.
   */
  async applyDodoPayment(dodoPayment: DodoPaymentView, source: 'webhook' | 'reconciliation'): Promise<void> {
    const meta = dodoPayment.metadata || {};
    const fleetPaymentId = typeof meta.fleet24_payment_id === 'string' ? meta.fleet24_payment_id : null;
    const fleetOrderId = typeof meta.fleet24_order_id === 'string' ? meta.fleet24_order_id : null;

    let row: PaymentRow | undefined;
    if (fleetPaymentId) {
      row = await this.db.query.payments.findFirst({ where: eq(schema.payments.id, fleetPaymentId) });
    }
    if (!row && dodoPayment.checkout_session_id) {
      row = await this.db.query.payments.findFirst({
        where: eq(schema.payments.providerOrderId, dodoPayment.checkout_session_id),
      });
    }
    if (!row && dodoPayment.payment_id) {
      row = await this.db.query.payments.findFirst({
        where: eq(schema.payments.providerPaymentId, dodoPayment.payment_id),
      });
    }
    if (!row) {
      this.logger.warn(`Dodo payment ${dodoPayment.payment_id} does not match any Fleet24 payment. Ignored.`);
      return;
    }
    if (row.provider !== 'dodo') {
      await this.audit('dodo_payment_for_non_dodo_row', row.orderId, { dodoPaymentId: dodoPayment.payment_id, status: dodoPayment.status });
      return;
    }
    if (fleetOrderId && fleetOrderId !== row.orderId) {
      await this.audit('dodo_payment_order_mismatch', row.orderId, {
        dodoPaymentId: dodoPayment.payment_id,
        reportedOrderId: fleetOrderId,
      });
      return;
    }

    const outcome = mapPaymentStatus(dodoPayment.status);
    const expectedPaise = this.paymentsService.convertRupeesToPaise(row.amount);
    const rowMeta = (row.rawResponseMetadata as any) || {};
    const summary = {
      paymentId: dodoPayment.payment_id,
      status: dodoPayment.status ?? null,
      totalAmount: dodoPayment.total_amount,
      currency: dodoPayment.currency,
      paymentMethodType: dodoPayment.payment_method_type ?? null,
      errorCode: dodoPayment.error_code ?? null,
      errorMessage: dodoPayment.error_message ?? null,
      source,
      seenAt: new Date().toISOString(),
    };

    if (outcome === 'succeeded') {
      if (dodoPayment.total_amount !== expectedPaise || dodoPayment.currency !== 'INR') {
        // Money arrived but not what Fleet24 asked for: never fulfil, flag for a person.
        await this.db
          .update(schema.payments)
          .set({ rawResponseMetadata: { ...rowMeta, reviewRequired: 'amount_mismatch', lastPayment: summary }, updatedAt: new Date() })
          .where(eq(schema.payments.id, row.id));
        await this.audit('payment_amount_mismatch', row.orderId, {
          dodoPaymentId: dodoPayment.payment_id,
          expectedPaise,
          reportedPaise: dodoPayment.total_amount,
          reportedCurrency: dodoPayment.currency,
        });
        return;
      }

      if (row.status === 'captured' || row.status === 'refunded' || row.status === 'partially_refunded') {
        if (row.providerPaymentId && row.providerPaymentId !== dodoPayment.payment_id) {
          await this.refundDuplicateCharge(row, dodoPayment);
        }
        return;
      }

      await this.paymentsService.finalizeCapturedPayment({
        orderId: row.orderId,
        paymentId: row.id,
        providerPaymentId: dodoPayment.payment_id,
        rawGatewayMetadata: { ...rowMeta, reviewRequired: undefined, lastPayment: summary },
        source,
      });
      return;
    }

    if (outcome === 'failed' || outcome === 'cancelled') {
      // An older session failing must not mark a newer, still-open attempt as failed.
      const isCurrentSession =
        !dodoPayment.checkout_session_id ||
        dodoPayment.checkout_session_id === row.providerOrderId ||
        row.providerPaymentId === dodoPayment.payment_id;
      if (!isCurrentSession) return;
      await this.db
        .update(schema.payments)
        .set({
          status: outcome,
          providerPaymentId: dodoPayment.payment_id,
          failedAt: new Date(),
          rawResponseMetadata: { ...rowMeta, lastPayment: summary },
          updatedAt: new Date(),
        })
        // Never downgrade a captured (or refunded) payment because of a late event.
        .where(and(eq(schema.payments.id, row.id), inArray(schema.payments.status, ['pending', 'failed', 'cancelled', 'expired'])));
      return;
    }

    // Still in progress at Dodo (processing / requires action): remember the payment id only.
    await this.db
      .update(schema.payments)
      .set({
        providerPaymentId: dodoPayment.payment_id,
        rawResponseMetadata: { ...rowMeta, lastPayment: summary },
        updatedAt: new Date(),
      })
      .where(and(eq(schema.payments.id, row.id), eq(schema.payments.status, 'pending')));
  }

  /**
   * A second successful Dodo payment for an order that is already paid (for example two
   * checkout tabs). The extra charge is refunded in full straight away with a stable idempotency
   * key, and recorded on the payment and in the activity log with Dodo's actual answer.
   */
  private async refundDuplicateCharge(row: PaymentRow, dodoPayment: DodoPaymentView): Promise<void> {
    const meta = (row.rawResponseMetadata as any) || {};
    const duplicates: any[] = Array.isArray(meta.duplicatePayments) ? meta.duplicatePayments : [];
    const known = duplicates.find((d) => d.paymentId === dodoPayment.payment_id);
    if (known && (known.refundStatus === 'processed' || known.refundStatus === 'pending')) return;

    let refundId: string | null = null;
    let refundStatus: 'processed' | 'pending' | 'failed' | 'unknown' = 'unknown';
    let error: string | null = null;
    try {
      const res = await this.gateway.createRefundForEngine(
        dodoPayment.payment_id,
        meta.productId || this.gateway.productId,
        {
          amount: dodoPayment.total_amount,
          notes: { fleet24OrderId: row.orderId, reason: 'Duplicate payment for an order that was already paid', operationKey: `duplicate_${dodoPayment.payment_id}` },
        },
        `fleet24-dup-${dodoPayment.payment_id}`,
      );
      if (res.status >= 200 && res.status < 300) {
        refundId = res.data.id;
        refundStatus = res.data.status;
      } else {
        refundStatus = 'failed';
        error = res.data?.error?.description || `HTTP ${res.status}`;
      }
    } catch (err: any) {
      error = err?.message || String(err);
    }

    const entry = {
      paymentId: dodoPayment.payment_id,
      amountInPaise: dodoPayment.total_amount,
      detectedAt: known?.detectedAt || new Date().toISOString(),
      refundId,
      refundStatus,
      error,
    };
    await this.db
      .update(schema.payments)
      .set({
        rawResponseMetadata: {
          ...meta,
          duplicatePayments: [...duplicates.filter((d) => d.paymentId !== dodoPayment.payment_id), entry],
        },
        updatedAt: new Date(),
      })
      .where(eq(schema.payments.id, row.id));
    await this.audit('duplicate_payment_refund', row.orderId, entry);
    if (refundStatus === 'failed' || refundStatus === 'unknown') {
      this.logger.error(
        `Duplicate Dodo payment ${dodoPayment.payment_id} on order ${row.orderId} could not be refunded automatically (${error}). Manual refund needed.`,
      );
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Webhooks
  // ---------------------------------------------------------------------------------------------

  async handleWebhook(rawBody: string, headers: Record<string, string | string[] | undefined>): Promise<{ received: true; duplicate?: boolean }> {
    const flatHeaders: Record<string, string> = {};
    for (const name of ['webhook-id', 'webhook-signature', 'webhook-timestamp']) {
      const value = headers[name];
      flatHeaders[name] = Array.isArray(value) ? value[0] : value || '';
    }
    if (!flatHeaders['webhook-id'] || !flatHeaders['webhook-signature'] || !flatHeaders['webhook-timestamp']) {
      throw new UnauthorizedException('Missing webhook signature headers.');
    }

    let event: { type: string; data: any };
    try {
      event = this.gateway.verifyWebhook(rawBody, flatHeaders);
    } catch (err: any) {
      this.logger.warn(`Rejected Dodo webhook ${flatHeaders['webhook-id']}: ${err?.message || err}`);
      throw new UnauthorizedException('Invalid webhook signature.');
    }

    const eventId = `dodo:${flatHeaders['webhook-id']}`.slice(0, 100);
    const already = await this.db.query.paymentWebhookEvents.findFirst({
      where: eq(schema.paymentWebhookEvents.eventId, eventId),
    });
    if (already) return { received: true, duplicate: true };

    const type = String(event.type || '');
    if (type.startsWith('payment.')) {
      const paymentId = event.data?.payment_id;
      if (paymentId) {
        // Always read the payment back from Dodo: events can arrive late or out of order, and the
        // API holds the latest status.
        let latest: DodoPaymentView;
        try {
          latest = await this.gateway.retrievePayment(paymentId);
        } catch (err: any) {
          this.logger.warn(`Dodo payment ${paymentId} lookup failed during webhook: ${err?.message || err}`);
          throw new ServiceUnavailableException('Temporary error, please retry.'); // Dodo retries
        }
        await this.applyDodoPayment(latest, 'webhook');
      }
    } else if (type.startsWith('refund.')) {
      const refundId = event.data?.refund_id;
      if (refundId) {
        const refund = await this.db.query.refunds.findFirst({ where: eq(schema.refunds.providerRefundId, refundId) });
        if (refund && refund.status === 'pending') {
          await this.refundReconciliation.reconcileSingleRefund(refund.id);
        }
      }
    }

    await this.db
      .insert(schema.paymentWebhookEvents)
      .values({ eventId, eventType: type.slice(0, 100), provider: 'dodo', payload: event as any })
      .onConflictDoNothing();
    return { received: true };
  }

  // ---------------------------------------------------------------------------------------------
  // Reconciliation job
  // ---------------------------------------------------------------------------------------------

  /**
   * Checks Dodo for pending Dodo payments (covers missed webhooks and customers who closed the
   * app), then marks long-abandoned checkouts expired. Expired orders stay payable: a new
   * checkout can be opened, and a late success on an old session is still honoured.
   */
  async reconcilePendingPayments(batchSize = 25): Promise<{ checked: number; expired: number }> {
    const staleBefore = new Date(Date.now() - 60 * 1000);
    const rows = await this.db
      .select({ id: schema.payments.id, orderId: schema.payments.orderId })
      .from(schema.payments)
      .where(
        and(
          eq(schema.payments.provider, 'dodo'),
          eq(schema.payments.status, 'pending'),
          lt(schema.payments.updatedAt, staleBefore),
        ),
      )
      .orderBy(asc(schema.payments.updatedAt))
      .limit(batchSize);

    let expired = 0;
    for (const row of rows) {
      try {
        const state = await this.syncOrderPayment(row.orderId);
        if (state.paymentStatus === 'pending' && (await this.expireIfAbandoned(row.id))) expired += 1;
        // Touch the row so the next run looks at others first.
        await this.db
          .update(schema.payments)
          .set({ updatedAt: new Date() })
          .where(and(eq(schema.payments.id, row.id), eq(schema.payments.status, 'pending')));
      } catch (err: any) {
        this.logger.warn(`Dodo reconciliation failed for payment ${row.id}: ${err?.message || err}`);
      }
    }
    return { checked: rows.length, expired };
  }

  private async expireIfAbandoned(paymentRowId: string): Promise<boolean> {
    const row = await this.db.query.payments.findFirst({ where: eq(schema.payments.id, paymentRowId) });
    if (!row || row.status !== 'pending') return false;
    const meta = (row.rawResponseMetadata as any) || {};
    const startedAt = new Date(meta.sessionCreatedAt || row.createdAt).getTime();
    if (Date.now() - startedAt < this.expiryMinutes * 60 * 1000) return false;
    const lastStatus = meta.lastPayment?.status;
    if (lastStatus && IN_FLIGHT_STATUSES.has(lastStatus)) return false; // money may be moving

    const [updated] = await this.db
      .update(schema.payments)
      .set({ status: 'expired', failedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(schema.payments.id, row.id), eq(schema.payments.status, 'pending')))
      .returning({ id: schema.payments.id });
    return !!updated;
  }

  private async audit(action: string, orderId: string, details: Record<string, unknown>) {
    try {
      await this.db.insert(schema.auditLogs).values({
        action,
        entityType: 'order',
        entityId: orderId,
        performedByUserId: null,
        details,
      });
    } catch (err: any) {
      this.logger.error(`Could not write audit log ${action} for order ${orderId}: ${err?.message || err}`);
    }
    this.logger.warn(`Payment audit [${action}] order=${orderId} ${JSON.stringify(details)}`);
  }

}
