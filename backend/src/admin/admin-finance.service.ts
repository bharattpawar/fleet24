import { getTableColumns } from 'drizzle-orm';
import {
  Injectable,
  Inject,
  Logger,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { eq, and, sql, desc, gte, lte, inArray } from 'drizzle-orm';
import { DRIZZLE_CONNECTION } from '../database/database.constants';
import * as schema from '../database/schema';
import { FinancialSettingsService } from './financial-settings.service';
import {
  AdminRiderEarningsQueryDto,
  CreateRiderPayoutRequestDto,
  AdminRiderPayoutQueryDto,
  AdminRejectPayoutDto,
  AdminRestaurantSettlementQueryDto,
  GenerateSettlementDto,
} from './dto/admin-finance.dto';

export interface PayoutProviderResult {
  success: boolean;
  providerTransferId?: string;
  failureReason?: string;
}

/**
 * Pluggable Payment/Disbursement Provider Interface
 * Safe abstraction: RazorpayX / Sandbox / Bank Transfer
 */
export interface IPayoutProvider {
  processPayout(params: {
    payoutId: string;
    amount: string;
    currency: string;
    beneficiaryId: string;
    beneficiaryType: 'rider' | 'restaurant';
    idempotencyKey: string;
  }): Promise<PayoutProviderResult>;
}

/**
 * Default Sandbox/Safe Payout Provider
 * Used in test/staging/development where live direct bank disbursement credentials are not configured
 */
export class SandboxPayoutProvider implements IPayoutProvider {
  private readonly logger = new Logger(SandboxPayoutProvider.name);

  async processPayout(params: {
    payoutId: string;
    amount: string;
    currency: string;
    beneficiaryId: string;
    beneficiaryType: 'rider' | 'restaurant';
    idempotencyKey: string;
  }): Promise<PayoutProviderResult> {
    this.logger.log(
      `[SandboxPayoutProvider] Processing sandbox transfer for ${params.beneficiaryType} ${params.beneficiaryId}: amount ${params.amount} ${params.currency} (Idempotency: ${params.idempotencyKey})`,
    );

    // Deterministic simulation: always succeeds in sandbox
    const mockTransferId = `sbx_xfer_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
    return {
      success: true,
      providerTransferId: mockTransferId,
    };
  }
}

@Injectable()
export class AdminFinanceService {
  private readonly logger = new Logger(AdminFinanceService.name);
  private payoutProvider: IPayoutProvider;

  // Standard platform fee parameters (clearly declared, never arbitrarily fabricated)
  // Delivery earnings default to full order delivery fee collected from customer, or configurable base rate
  public static readonly DEFAULT_RIDER_DELIVERY_PAY = '30.00';
  public static readonly DEFAULT_RESTAURANT_COMMISSION_PERCENTAGE = 0.0; // 0% unless configured

  constructor(
    @Inject(DRIZZLE_CONNECTION)
    private readonly db: NodePgDatabase<typeof schema>,
    private readonly settingsService: FinancialSettingsService,
  ) {
    this.payoutProvider = new SandboxPayoutProvider();
  }

  /**
   * Override provider for testing or production gateway integration
   */
  setPayoutProvider(provider: IPayoutProvider) {
    this.payoutProvider = provider;
  }

  /**
   * The sandbox provider only simulates a transfer. In production it would mark riders and
   * restaurants as paid without any money moving, so refuse until a real provider is set.
   */
  /**
   * Runs the transfer through the payout provider, or, when the admin already paid outside the
   * system (bank transfer/UPI), records that payment with its bank reference (UTR) instead.
   */
  private async executePayout(
    manualReference: string | undefined,
    params: Parameters<IPayoutProvider['processPayout']>[0],
  ): Promise<PayoutProviderResult> {
    const reference = manualReference?.trim();
    if (reference) {
      this.logger.log(
        `Recording manual ${params.beneficiaryType} payout ${params.payoutId} with bank reference ${reference}`,
      );
      return { success: true, providerTransferId: `manual:${reference}` };
    }
    return this.payoutProvider.processPayout(params);
  }

  private assertPayoutsEnabled(): void {
    if (process.env.NODE_ENV === 'production' && this.payoutProvider instanceof SandboxPayoutProvider) {
      throw new ServiceUnavailableException(
        'Automatic payouts are not connected yet. Pay this amount by bank transfer/UPI, then record it with the bank reference (UTR).',
      );
    }
  }

  // ==========================================
  // IMMUTABLE FINANCIAL LEDGER CORE
  // ==========================================

  /**
   * Append an immutable entry to the financial ledger.
   * Enforces idempotency via unique index on idempotencyKey.
   */
  async recordTransaction(
    params: {
      transactionReference: string;
      entityType: 'rider' | 'restaurant' | 'platform' | 'customer';
      entityId: string;
      orderId?: string | null;
      entryType:
        | 'order_payment'
        | 'rider_delivery_earning'
        | 'rider_incentive'
        | 'rider_payout'
        | 'rider_payout_reversal'
        | 'restaurant_order_credit'
        | 'restaurant_commission_debit'
        | 'restaurant_settlement'
        | 'restaurant_settlement_reversal'
        | 'customer_refund_debit'
        | 'manual_adjustment';
      direction: 'credit' | 'debit';
      amount: string;
      currency?: string;
      idempotencyKey: string;
      sourceReference?: string | null;
      metadata?: Record<string, any>;
    },
    txClient?: any,
  ) {
    const client = txClient || this.db;

    // Check for existing ledger entry with same idempotency key
    const [existing] = await client
      .select()
      .from(schema.financialLedger)
      .where(eq(schema.financialLedger.idempotencyKey, params.idempotencyKey));

    if (existing) {
      this.logger.debug(
        `Ledger entry with idempotency key ${params.idempotencyKey} already exists. Returning existing entry.`,
      );
      return existing;
    }

    const [inserted] = await client
      .insert(schema.financialLedger)
      .values({
        transactionReference: params.transactionReference,
        entityType: params.entityType,
        entityId: params.entityId,
        orderId: params.orderId || null,
        entryType: params.entryType,
        direction: params.direction,
        amount: params.amount,
        currency: params.currency || 'INR',
        idempotencyKey: params.idempotencyKey,
        sourceReference: params.sourceReference || null,
        metadata: params.metadata || null,
      })
      .returning();

    this.logger.log(
      `Ledger entry recorded: [${params.direction.toUpperCase()}] ${params.entryType} amount=${params.amount} entity=${params.entityType}:${params.entityId}`,
    );

    return inserted;
  }

  /**
   * Query financial ledger entries with pagination and filters
   */
  async getLedgerEntries(query: {
    entityType?: 'rider' | 'restaurant' | 'platform' | 'customer';
    entityId?: string;
    entryType?: string;
    orderId?: string;
    from?: string;
    to?: string;
    page?: number;
    limit?: number;
  }) {
    const page = query.page && query.page > 0 ? query.page : 1;
    const limit = query.limit && query.limit > 0 ? query.limit : 20;
    const offset = (page - 1) * limit;

    const conditions: any[] = [];

    if (query.entityType) {
      conditions.push(eq(schema.financialLedger.entityType, query.entityType));
    }
    if (query.entityId) {
      conditions.push(eq(schema.financialLedger.entityId, query.entityId));
    }
    if (query.orderId) {
      conditions.push(eq(schema.financialLedger.orderId, query.orderId));
    }
    if (query.entryType && query.entryType !== 'all') {
      conditions.push(eq(schema.financialLedger.entryType, query.entryType as any));
    }
    if (query.from) {
      conditions.push(gte(schema.financialLedger.createdAt, new Date(query.from)));
    }
    if (query.to) {
      conditions.push(lte(schema.financialLedger.createdAt, new Date(query.to)));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [countResult] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(schema.financialLedger)
      .where(whereClause);

    const total = countResult?.count ?? 0;

    const items = await this.db
      .select({
        ...getTableColumns(schema.financialLedger),
        paymentId: sql<string | null>`case when ${schema.financialLedger.entryType} = 'order_payment' then (
          select case when count(*) = 1 then min(p.id::text) end from payments p
          where p.order_id = ${schema.financialLedger.orderId}
            and ${schema.financialLedger.sourceReference} in (p.id::text, p.provider_payment_id)
        ) end`,
        refundId: sql<string | null>`case when ${schema.financialLedger.entryType} = 'customer_refund_debit' then (
          select case when count(*) = 1 then min(r.id::text) end from refunds r
          join payments p on p.id = r.payment_id
          where p.order_id = ${schema.financialLedger.orderId}
            and ${schema.financialLedger.sourceReference} in (r.id::text, r.provider_refund_id)
        ) end`,
      })
      .from(schema.financialLedger)
      .where(whereClause)
      .orderBy(desc(schema.financialLedger.createdAt), desc(schema.financialLedger.id))
      .limit(limit)
      .offset(offset);

    return {
      items,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  // ==========================================
  // RIDER EARNINGS MANAGEMENT
  // ==========================================

  /**
   * Record rider delivery earnings when a delivery completes.
   * Uses dynamic financial settings calculation strategy and saves version snapshot.
   * Credit rider balance in financial ledger.
   */
  async recordDeliveryEarning(
    orderId: string,
    riderId: string,
    deliveryId: string,
    distanceKmOverride?: number,
    txClient?: any,
  ) {
    const client = txClient || this.db;

    // Fetch order to inspect frozen delivery fee and placed time
    const [order] = await client
      .select()
      .from(schema.orders)
      .where(eq(schema.orders.id, orderId));

    if (!order) {
      throw new NotFoundException(`Order ${orderId} not found`);
    }

    // Fetch delivery distance if recorded
    const [delivery] = await client
      .select({ distanceMeters: schema.deliveries.distanceMeters })
      .from(schema.deliveries)
      .where(eq(schema.deliveries.id, deliveryId));

    // Resolve distance: explicit override (in km) or persisted distanceMeters from delivery
    let distanceMeters: number = 0;
    if (distanceKmOverride !== undefined && distanceKmOverride !== null) {
      distanceMeters = distanceKmOverride * 1000;
    } else if (delivery?.distanceMeters) {
      distanceMeters = parseFloat(delivery.distanceMeters);
    }

    // Resolve active financial settings
    const activeSettingsInfo = await this.settingsService.getActiveSettings();

    const calcResult = this.settingsService.calculateRiderEarning({
      settings: activeSettingsInfo.settings,
      distanceMeters,
      orderPlacedAt: order.placedAt || undefined,
    });

    const earningAmountStr = calcResult.finalEarning.toFixed(2);
    const calculationSnapshot = {
      versionId: activeSettingsInfo.versionId,
      versionNumber: activeSettingsInfo.versionNumber,
      strategy: activeSettingsInfo.settings.riderEarnings.calculationStrategy,
      baseFare: calcResult.baseFare,
      distanceUsedKm: calcResult.distanceUsedKm,
      distanceEarning: calcResult.distanceEarning,
      incentives: calcResult.incentives,
      waitingTimeEarning: calcResult.waitingTimeEarning,
      finalEarning: calcResult.finalEarning,
      breakdown: calcResult.calculationBreakdown,
    };

    const idempotencyKey = `rider_delivery_earning_${deliveryId}_${orderId}`;

    return this.recordTransaction(
      {
        transactionReference: `DEL_EARN_${deliveryId.substring(0, 8).toUpperCase()}`,
        entityType: 'rider',
        entityId: riderId,
        orderId,
        entryType: 'rider_delivery_earning',
        direction: 'credit',
        amount: earningAmountStr,
        currency: 'INR',
        idempotencyKey,
        sourceReference: deliveryId,
        metadata: {
          deliveryId,
          orderNumber: order.orderNumber,
          settingsVersionId: activeSettingsInfo.versionId,
          ...calculationSnapshot,
        },
      },
      client,
    );
  }

  /**
   * Rider earnings summary: total earned, total paid out, pending payout reservations, and available balance
   */
  async getRiderEarningsSummary(riderId: string) {
    // 1. Verify rider exists
    const [rider] = await this.db
      .select()
      .from(schema.riders)
      .where(eq(schema.riders.id, riderId));

    if (!rider) {
      throw new NotFoundException(`Rider with ID ${riderId} not found`);
    }

    // 2. Aggregate ledger credits (earnings, incentives)
    const [creditsResult] = await this.db
      .select({
        totalCredits: sql<string>`coalesce(sum(amount), 0.00)::text`,
      })
      .from(schema.financialLedger)
      .where(
        and(
          eq(schema.financialLedger.entityType, 'rider'),
          eq(schema.financialLedger.entityId, riderId),
          eq(schema.financialLedger.direction, 'credit'),
        ),
      );

    // 3. Aggregate ledger debits (processed payouts)
    const [debitsResult] = await this.db
      .select({
        totalDebits: sql<string>`coalesce(sum(amount), 0.00)::text`,
      })
      .from(schema.financialLedger)
      .where(
        and(
          eq(schema.financialLedger.entityType, 'rider'),
          eq(schema.financialLedger.entityId, riderId),
          eq(schema.financialLedger.direction, 'debit'),
        ),
      );

    // 4. Aggregate active payout reservations (requested, approved, processing) not yet debited from ledger
    const [pendingPayoutsResult] = await this.db
      .select({
        reservedAmount: sql<string>`coalesce(sum(amount), 0.00)::text`,
      })
      .from(schema.riderPayouts)
      .where(
        and(
          eq(schema.riderPayouts.riderId, riderId),
          inArray(schema.riderPayouts.status, ['requested', 'approved', 'processing']),
        ),
      );

    const totalEarned = parseFloat(creditsResult?.totalCredits || '0.00');
    const totalWithdrawn = parseFloat(debitsResult?.totalDebits || '0.00');
    const reservedPending = parseFloat(pendingPayoutsResult?.reservedAmount || '0.00');

    // Available balance = Total earned - Total withdrawn - Pending payout reservations
    const rawAvailable = totalEarned - totalWithdrawn - reservedPending;
    const availableBalance = Math.max(0, Math.round(rawAvailable * 100) / 100).toFixed(2);

    return {
      riderId,
      riderName: rider.fullName,
      totalEarned: totalEarned.toFixed(2),
      totalWithdrawn: totalWithdrawn.toFixed(2),
      reservedPending: reservedPending.toFixed(2),
      availableBalance,
      currency: 'INR',
    };
  }

  /**
   * List order-wise delivery earnings for a rider with pagination
   */
  async listRiderEarnings(query: AdminRiderEarningsQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const offset = (page - 1) * limit;

    const conditions = [
      eq(schema.financialLedger.entityType, 'rider'),
      inArray(schema.financialLedger.entryType, ['rider_delivery_earning', 'rider_incentive']),
    ];

    if (query.riderId) {
      conditions.push(eq(schema.financialLedger.entityId, query.riderId));
    }
    if (query.from) {
      conditions.push(gte(schema.financialLedger.createdAt, new Date(query.from)));
    }
    if (query.to) {
      conditions.push(lte(schema.financialLedger.createdAt, new Date(query.to)));
    }

    const whereClause = and(...conditions);

    const [countResult] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(schema.financialLedger)
      .where(whereClause);

    const total = countResult?.count ?? 0;

    const earnings = await this.db
      .select({
        id: schema.financialLedger.id,
        transactionReference: schema.financialLedger.transactionReference,
        riderId: schema.financialLedger.entityId,
        orderId: schema.financialLedger.orderId,
        entryType: schema.financialLedger.entryType,
        amount: schema.financialLedger.amount,
        currency: schema.financialLedger.currency,
        createdAt: schema.financialLedger.createdAt,
        metadata: schema.financialLedger.metadata,
      })
      .from(schema.financialLedger)
      .where(whereClause)
      .orderBy(desc(schema.financialLedger.createdAt))
      .limit(limit)
      .offset(offset);

    return {
      items: earnings,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  // ==========================================
  // RIDER PAYOUT WORKFLOW
  // ==========================================

  /**
   * Rider requests payout of available earnings balance.
   * Validates available balance and creates a 'requested' payout record.
   */
  async requestRiderPayout(riderId: string, dto: CreateRiderPayoutRequestDto) {
    const requestAmount = Number(dto.amount);
    if (isNaN(requestAmount) || requestAmount <= 0) {
      throw new BadRequestException('Payout request amount must be greater than 0');
    }

    const requestedAmountStr = requestAmount.toFixed(2);

    return await this.db.transaction(async (tx) => {
      // 1. Lock rider row
      const [rider] = await tx
        .select()
        .from(schema.riders)
        .where(eq(schema.riders.id, riderId))
        .for('update');

      if (!rider) {
        throw new NotFoundException(`Rider with ID ${riderId} not found`);
      }

      if (rider.verificationStatus !== 'approved') {
        throw new BadRequestException('Only verified and approved riders can request payouts');
      }

      // 2. Calculate current available balance within transaction
      const [creditsResult] = await tx
        .select({
          totalCredits: sql<string>`coalesce(sum(amount), 0.00)::text`,
        })
        .from(schema.financialLedger)
        .where(
          and(
            eq(schema.financialLedger.entityType, 'rider'),
            eq(schema.financialLedger.entityId, riderId),
            eq(schema.financialLedger.direction, 'credit'),
          ),
        );

      const [debitsResult] = await tx
        .select({
          totalDebits: sql<string>`coalesce(sum(amount), 0.00)::text`,
        })
        .from(schema.financialLedger)
        .where(
          and(
            eq(schema.financialLedger.entityType, 'rider'),
            eq(schema.financialLedger.entityId, riderId),
            eq(schema.financialLedger.direction, 'debit'),
          ),
        );

      const [pendingPayoutsResult] = await tx
        .select({
          reservedAmount: sql<string>`coalesce(sum(amount), 0.00)::text`,
        })
        .from(schema.riderPayouts)
        .where(
          and(
            eq(schema.riderPayouts.riderId, riderId),
            inArray(schema.riderPayouts.status, ['requested', 'approved', 'processing']),
          ),
        );

      const totalEarned = parseFloat(creditsResult?.totalCredits || '0.00');
      const totalWithdrawn = parseFloat(debitsResult?.totalDebits || '0.00');
      const reservedPending = parseFloat(pendingPayoutsResult?.reservedAmount || '0.00');
      const availableBalance = Math.max(0, totalEarned - totalWithdrawn - reservedPending);

      if (requestAmount > availableBalance) {
        throw new BadRequestException(
          `Insufficient available balance. Requested: ₹${requestedAmountStr}, Available: ₹${availableBalance.toFixed(2)}`,
        );
      }

      const idempotencyKey = `rider_payout_${riderId}_${Date.now()}`;

      const [payout] = await tx
        .insert(schema.riderPayouts)
        .values({
          riderId,
          amount: requestedAmountStr,
          currency: 'INR',
          status: 'requested',
          idempotencyKey,
        })
        .returning();

      this.logger.log(`Payout requested: Payout ID ${payout.id} for rider ${riderId}, amount ₹${requestedAmountStr}`);

      return payout;
    });
  }

  /**
   * Admin approves a requested rider payout.
   */
  async approveRiderPayout(adminUserId: string, payoutId: string) {
    return await this.db.transaction(async (tx) => {
      const [payout] = await tx
        .select()
        .from(schema.riderPayouts)
        .where(eq(schema.riderPayouts.id, payoutId))
        .for('update');

      if (!payout) {
        throw new NotFoundException(`Payout ${payoutId} not found`);
      }

      if (payout.status !== 'requested') {
        throw new BadRequestException(
          `Cannot approve payout with status '${payout.status}'. Payout must be in 'requested' status.`,
        );
      }

      const now = new Date();
      const [updated] = await tx
        .update(schema.riderPayouts)
        .set({
          status: 'approved',
          approvedAt: now,
          approvedByUserId: adminUserId,
          updatedAt: now,
        })
        .where(eq(schema.riderPayouts.id, payoutId))
        .returning();

      this.logger.log(`Payout ${payoutId} approved by admin user ${adminUserId}`);
      return updated;
    });
  }

  /**
   * Admin rejects a rider payout request with a mandatory reason.
   */
  async rejectRiderPayout(adminUserId: string, payoutId: string, dto: AdminRejectPayoutDto) {
    return await this.db.transaction(async (tx) => {
      const [payout] = await tx
        .select()
        .from(schema.riderPayouts)
        .where(eq(schema.riderPayouts.id, payoutId))
        .for('update');

      if (!payout) {
        throw new NotFoundException(`Payout ${payoutId} not found`);
      }

      if (payout.status !== 'requested' && payout.status !== 'approved') {
        throw new BadRequestException(
          `Cannot reject payout with status '${payout.status}'. Only 'requested' or 'approved' payouts can be rejected.`,
        );
      }

      const now = new Date();
      const [updated] = await tx
        .update(schema.riderPayouts)
        .set({
          status: 'rejected',
          rejectedAt: now,
          rejectedByUserId: adminUserId,
          rejectionReason: dto.rejectionReason,
          updatedAt: now,
        })
        .where(eq(schema.riderPayouts.id, payoutId))
        .returning();

      this.logger.log(`Payout ${payoutId} rejected by admin user ${adminUserId}. Reason: ${dto.rejectionReason}`);
      return updated;
    });
  }

  /**
   * Admin processes an approved rider payout through the payout provider.
   * If successful, records 'rider_payout' debit in financial ledger.
   * If failed, marks payout status as 'failed'.
   */
  async processRiderPayout(adminUserId: string, payoutId: string, manualReference?: string) {
    if (!manualReference) this.assertPayoutsEnabled();
    // 1. Lock and validate payout
    const [payout] = await this.db
      .select()
      .from(schema.riderPayouts)
      .where(eq(schema.riderPayouts.id, payoutId));

    if (!payout) {
      throw new NotFoundException(`Payout ${payoutId} not found`);
    }

    if (payout.status !== 'approved') {
      throw new BadRequestException(
        `Cannot process payout with status '${payout.status}'. Payout must be 'approved' before processing.`,
      );
    }

    // Set to 'processing' only if still approved, so two requests cannot both pay it out.
    const [claimed] = await this.db
      .update(schema.riderPayouts)
      .set({
        status: 'processing',
        updatedAt: new Date(),
      })
      .where(and(eq(schema.riderPayouts.id, payoutId), eq(schema.riderPayouts.status, 'approved')))
      .returning({ id: schema.riderPayouts.id });
    if (!claimed) {
      throw new ConflictException('This payout was just taken by another request.');
    }

    // 2. Delegate to payout provider abstraction
    let providerResult: PayoutProviderResult;
    try {
      providerResult = await this.executePayout(manualReference, {
        payoutId: payout.id,
        amount: payout.amount,
        currency: payout.currency,
        beneficiaryId: payout.riderId,
        beneficiaryType: 'rider',
        idempotencyKey: `disburse_${payout.id}`,
      });
    } catch (err: any) {
      this.logger.error(`Payout processing threw exception: ${err.message}`, err.stack);
      providerResult = {
        success: false,
        failureReason: err.message || 'Provider communication failure',
      };
    }

    const now = new Date();

    // 3. Update status and debit ledger if successful
    if (providerResult.success) {
      return await this.db.transaction(async (tx) => {
        const [updatedPayout] = await tx
          .update(schema.riderPayouts)
          .set({
            status: 'processed',
            processedAt: now,
            processedByUserId: adminUserId,
            providerTransferId: providerResult.providerTransferId,
            updatedAt: now,
          })
          .where(eq(schema.riderPayouts.id, payoutId))
          .returning();

        // Record debit transaction in financial ledger
        await this.recordTransaction(
          {
            transactionReference: `PAYOUT_${payout.id.substring(0, 8).toUpperCase()}`,
            entityType: 'rider',
            entityId: payout.riderId,
            entryType: 'rider_payout',
            direction: 'debit',
            amount: payout.amount,
            currency: payout.currency,
            idempotencyKey: `ledger_rider_payout_${payout.id}`,
            sourceReference: providerResult.providerTransferId || payout.id,
            metadata: {
              payoutId: payout.id,
              providerTransferId: providerResult.providerTransferId,
            },
          },
          tx,
        );

        this.logger.log(`Payout ${payoutId} successfully processed and recorded in ledger.`);
        return updatedPayout;
      });
    } else {
      const [failedPayout] = await this.db
        .update(schema.riderPayouts)
        .set({
          status: 'failed',
          failureReason: providerResult.failureReason || 'Disbursement provider failed',
          updatedAt: now,
        })
        .where(eq(schema.riderPayouts.id, payoutId))
        .returning();

      this.logger.warn(`Payout ${payoutId} failed: ${providerResult.failureReason}`);
      return failedPayout;
    }
  }

  /**
   * List rider payouts with pagination and status filters
   */
  async listRiderPayouts(query: AdminRiderPayoutQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const offset = (page - 1) * limit;

    const conditions: any[] = [];

    if (query.riderId) {
      conditions.push(eq(schema.riderPayouts.riderId, query.riderId));
    }
    if (query.status && query.status !== 'all') {
      conditions.push(eq(schema.riderPayouts.status, query.status as any));
    }
    if (query.from) {
      conditions.push(gte(schema.riderPayouts.createdAt, new Date(query.from)));
    }
    if (query.to) {
      conditions.push(lte(schema.riderPayouts.createdAt, new Date(query.to)));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [countResult] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(schema.riderPayouts)
      .where(whereClause);

    const total = countResult?.count ?? 0;

    const items = await this.db
      .select({
        id: schema.riderPayouts.id,
        riderName: schema.riders.fullName,
        riderId: schema.riderPayouts.riderId,
        amount: schema.riderPayouts.amount,
        currency: schema.riderPayouts.currency,
        status: schema.riderPayouts.status,
        requestedAt: schema.riderPayouts.requestedAt,
        approvedAt: schema.riderPayouts.approvedAt,
        rejectedAt: schema.riderPayouts.rejectedAt,
        rejectionReason: schema.riderPayouts.rejectionReason,
        processedAt: schema.riderPayouts.processedAt,
        providerTransferId: schema.riderPayouts.providerTransferId,
        failureReason: schema.riderPayouts.failureReason,
        createdAt: schema.riderPayouts.createdAt,
        updatedAt: schema.riderPayouts.updatedAt,
      })
      .from(schema.riderPayouts)
      .innerJoin(schema.riders, eq(schema.riderPayouts.riderId, schema.riders.id))
      .where(whereClause)
      .orderBy(desc(schema.riderPayouts.createdAt), desc(schema.riderPayouts.id))
      .limit(limit)
      .offset(offset);

    return {
      items,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  // ==========================================
  // RESTAURANT SETTLEMENT MANAGEMENT
  // ==========================================

  /**
   * Generates a settlement for the delivered orders of a restaurant in [periodStart, periodEnd).
   *
   * Period: a half-open interval of instants (start inclusive, end exclusive). Date-only values
   * mean UTC midnight; send an offset (e.g. +05:30) to settle an India day. Consecutive periods
   * that share a boundary never overlap.
   *
   * Orders: each delivered order is in at most one live settlement (primary key on
   * restaurant_settlement_orders), so overlapping or repeated requests only pick up orders that
   * are not settled yet. Settlements of one restaurant are generated one at a time.
   *
   * Refunds: only processed refunds of this restaurant's DELIVERED orders count, whether the
   * order is in this settlement or in an earlier one (a refund processed after its order was
   * settled is deducted from the next settlement). The restaurant never received money for an
   * order that was cancelled or rejected, so refunds of those are not deducted. A refund is
   * deducted at most up to its amount (across all settlements) and per order at most up to the
   * order's item total, because tax and delivery fee were never part of what the restaurant earns.
   *
   * Retry: the same restaurant and exact period returns the existing settlement unless it failed.
   */
  async generateRestaurantSettlement(adminUserId: string, dto: GenerateSettlementDto) {
    const periodStart = new Date(dto.periodStart);
    const periodEnd = new Date(dto.periodEnd);

    if (periodStart >= periodEnd) {
      throw new BadRequestException('periodStart must be before periodEnd (the end is exclusive)');
    }

    const [restaurant] = await this.db
      .select()
      .from(schema.restaurants)
      .where(eq(schema.restaurants.id, dto.restaurantId));

    if (!restaurant) {
      throw new NotFoundException(`Restaurant with ID ${dto.restaurantId} not found`);
    }

    const baseKey = `rest_settlement_${dto.restaurantId}_${periodStart.getTime()}_${periodEnd.getTime()}`;
    const money = (n: number) => Math.round(n * 100) / 100;

    return this.db.transaction(async (tx) => {
      // One settlement run per restaurant at a time; released when this transaction ends.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${'restaurant_settlement:' + dto.restaurantId}, 0))`);

      const sameRequests = await tx
        .select()
        .from(schema.restaurantSettlements)
        .where(
          and(
            eq(schema.restaurantSettlements.restaurantId, dto.restaurantId),
            sql`${schema.restaurantSettlements.idempotencyKey} like ${baseKey + '%'}`,
          ),
        );
      const live = sameRequests.find((row) => row.status !== 'failed');
      if (live) return live; // a retry of the same request

      const eligibleOrders = await tx
        .select({
          id: schema.orders.id,
          itemTotal: schema.orders.itemTotal,
          taxAmount: schema.orders.taxAmount,
          discountAmount: schema.orders.discountAmount,
          totalPayable: schema.orders.totalPayable,
        })
        .from(schema.orders)
        .innerJoin(schema.restaurantOutlets, eq(schema.orders.outletId, schema.restaurantOutlets.id))
        .where(
          and(
            eq(schema.restaurantOutlets.restaurantId, dto.restaurantId),
            eq(schema.orders.status, 'delivered'),
            gte(schema.orders.deliveredAt, periodStart),
            sql`${schema.orders.deliveredAt} < ${periodEnd}`,
            sql`not exists (select 1 from restaurant_settlement_orders so where so.order_id = ${schema.orders.id})`,
          ),
        );

      if (eligibleOrders.length === 0) {
        throw new BadRequestException(
          `No unsettled delivered orders for restaurant ${dto.restaurantId} from ${dto.periodStart} up to ${dto.periodEnd}`,
        );
      }

      const settings = (await this.settingsService.getActiveSettings()).settings;
      let grossTotal = 0;
      let totalTax = 0;
      let commissionTotal = 0;
      const perOrder = eligibleOrders.map((ord) => {
        const itemTotal = parseFloat(ord.itemTotal || '0');
        // Per order, so a fixed commission per order is charged once for every order.
        const commission = this.settingsService.calculateRestaurantCommission({
          settings,
          itemTotal,
          discountAmount: parseFloat(ord.discountAmount || '0'),
          totalPayable: parseFloat(ord.totalPayable || '0'),
        }).totalCommission;
        grossTotal += itemTotal;
        totalTax += parseFloat(ord.taxAmount || '0');
        commissionTotal += commission;
        return { id: ord.id, itemTotal, commission };
      });
      grossTotal = money(grossTotal);
      commissionTotal = money(commissionTotal);

      // Refund claims: processed refunds of delivered orders in this batch or settled earlier.
      const batchIds = perOrder.map((o) => o.id);
      const refundRows = await tx.execute(sql`
        select r.id as refund_id, r.amount as refund_amount, o.id as order_id, o.item_total as item_total,
          coalesce((select sum(c.amount) from restaurant_settlement_refund_claims c where c.refund_id = r.id), 0) as claimed,
          coalesce((select sum(c.amount) from restaurant_settlement_refund_claims c where c.order_id = o.id), 0) as order_claimed
        from refunds r
        join payments p on p.id = r.payment_id
        join orders o on o.id = p.order_id
        join restaurant_outlets ro on ro.id = o.outlet_id
        where ro.restaurant_id = ${dto.restaurantId}
          and r.status = 'processed'
          and o.status = 'delivered'
          and (o.id in (${sql.join(batchIds.map((id) => sql`${id}::uuid`), sql`, `)})
               or exists (select 1 from restaurant_settlement_orders so where so.order_id = o.id))
        order by r.created_at, r.id
      `);

      let payableLeft = money(grossTotal - commissionTotal);
      const orderClaimed = new Map<string, number>();
      const refundClaimed = new Map<string, number>();
      const claims: Array<{ refundId: string; orderId: string; amount: number }> = [];
      for (const row of refundRows.rows as any[]) {
        const alreadyOnOrder = orderClaimed.get(row.order_id) ?? parseFloat(row.order_claimed);
        const alreadyOnRefund = refundClaimed.get(row.refund_id) ?? parseFloat(row.claimed);
        const refundLeft = parseFloat(row.refund_amount) - alreadyOnRefund;
        const orderCapLeft = parseFloat(row.item_total) - alreadyOnOrder;
        const amount = money(Math.min(refundLeft, orderCapLeft, payableLeft));
        if (amount <= 0) continue;
        claims.push({ refundId: row.refund_id, orderId: row.order_id, amount });
        orderClaimed.set(row.order_id, alreadyOnOrder + amount);
        refundClaimed.set(row.refund_id, alreadyOnRefund + amount);
        payableLeft = money(payableLeft - amount);
      }
      const refundDeductions = money(claims.reduce((sum, c) => sum + c.amount, 0));
      const netPayable = money(grossTotal - commissionTotal - refundDeductions);

      const [settlement] = await tx
        .insert(schema.restaurantSettlements)
        .values({
          restaurantId: dto.restaurantId,
          periodStart,
          periodEnd,
          grossOrderAmount: grossTotal.toFixed(2),
          commissionAmount: commissionTotal.toFixed(2),
          taxAmount: totalTax.toFixed(2),
          refundDeductions: refundDeductions.toFixed(2),
          netPayableAmount: netPayable.toFixed(2),
          currency: 'INR',
          status: 'pending',
          settlementReference: `SETTLE_${restaurant.name.substring(0, 3).toUpperCase()}_${Date.now().toString().slice(-6)}`,
          idempotencyKey: sameRequests.length === 0 ? baseKey : `${baseKey}_retry${sameRequests.length}`,
        })
        .returning();

      // The primary key on order_id is the final guard: it fails the whole transaction if an
      // order was claimed by any other writer.
      await tx.insert(schema.restaurantSettlementOrders).values(
        perOrder.map((o) => ({
          orderId: o.id,
          settlementId: settlement.id,
          itemTotal: o.itemTotal.toFixed(2),
          commissionAmount: o.commission.toFixed(2),
        })),
      );
      if (claims.length > 0) {
        await tx.insert(schema.restaurantSettlementRefundClaims).values(
          claims.map((c) => ({
            settlementId: settlement.id,
            refundId: c.refundId,
            orderId: c.orderId,
            amount: c.amount.toFixed(2),
          })),
        );
      }

      this.logger.log(
        `Restaurant settlement generated: ${settlement.id} for restaurant ${dto.restaurantId}. Gross: ₹${grossTotal.toFixed(2)}, Net: ₹${netPayable.toFixed(2)}`,
      );
      return settlement;
    });
  }

  /**
   * Approve a pending restaurant settlement
   */
  async approveRestaurantSettlement(adminUserId: string, settlementId: string) {
    return await this.db.transaction(async (tx) => {
      const [settlement] = await tx
        .select()
        .from(schema.restaurantSettlements)
        .where(eq(schema.restaurantSettlements.id, settlementId))
        .for('update');

      if (!settlement) {
        throw new NotFoundException(`Settlement with ID ${settlementId} not found`);
      }

      if (settlement.status !== 'pending') {
        throw new BadRequestException(
          `Cannot approve settlement with status '${settlement.status}'. Status must be 'pending'.`,
        );
      }

      const now = new Date();
      const [updated] = await tx
        .update(schema.restaurantSettlements)
        .set({
          status: 'approved',
          approvedAt: now,
          approvedByUserId: adminUserId,
          updatedAt: now,
        })
        .where(eq(schema.restaurantSettlements.id, settlementId))
        .returning();

      return updated;
    });
  }

  /**
   * Process an approved restaurant settlement
   * Marks settlement as 'settled' and records debit in financial ledger
   */
  async processRestaurantSettlement(adminUserId: string, settlementId: string, manualReference?: string) {
    if (!manualReference) this.assertPayoutsEnabled();
    const [settlement] = await this.db
      .select()
      .from(schema.restaurantSettlements)
      .where(eq(schema.restaurantSettlements.id, settlementId));

    if (!settlement) {
      throw new NotFoundException(`Settlement with ID ${settlementId} not found`);
    }

    if (settlement.status !== 'approved') {
      throw new BadRequestException(
        `Cannot process settlement with status '${settlement.status}'. Settlement must be 'approved' first.`,
      );
    }

    // Execute disbursement via provider abstraction
    const providerResult = await this.executePayout(manualReference, {
      payoutId: settlement.id,
      amount: settlement.netPayableAmount,
      currency: settlement.currency,
      beneficiaryId: settlement.restaurantId,
      beneficiaryType: 'restaurant',
      idempotencyKey: `disburse_rest_${settlement.id}`,
    });

    const now = new Date();

    if (providerResult.success) {
      return await this.db.transaction(async (tx) => {
        // Only the first of two concurrent requests finds it still approved.
        const [updated] = await tx
          .update(schema.restaurantSettlements)
          .set({
            status: 'settled',
            settledAt: now,
            updatedAt: now,
          })
          .where(
            and(
              eq(schema.restaurantSettlements.id, settlementId),
              eq(schema.restaurantSettlements.status, 'approved'),
            ),
          )
          .returning();
        if (!updated) {
          throw new ConflictException('This settlement was just processed by another request.');
        }

        // Write ledger debit record
        await this.recordTransaction(
          {
            transactionReference: settlement.settlementReference || `SETTLE_${settlement.id.substring(0, 8)}`,
            entityType: 'restaurant',
            entityId: settlement.restaurantId,
            entryType: 'restaurant_settlement',
            direction: 'debit',
            amount: settlement.netPayableAmount,
            currency: settlement.currency,
            idempotencyKey: `ledger_rest_settlement_${settlement.id}`,
            sourceReference: providerResult.providerTransferId || settlement.id,
            metadata: {
              settlementId: settlement.id,
              grossAmount: settlement.grossOrderAmount,
              commission: settlement.commissionAmount,
              refunds: settlement.refundDeductions,
            },
          },
          tx,
        );

        return updated;
      });
    } else {
      // A failed settlement releases its orders and refund claims for the next one.
      return await this.db.transaction(async (tx) => {
        const [failed] = await tx
          .update(schema.restaurantSettlements)
          .set({
            status: 'failed',
            failureReason: providerResult.failureReason || 'Settlement transfer failed',
            updatedAt: now,
          })
          .where(eq(schema.restaurantSettlements.id, settlementId))
          .returning();
        await tx
          .delete(schema.restaurantSettlementOrders)
          .where(eq(schema.restaurantSettlementOrders.settlementId, settlementId));
        await tx
          .delete(schema.restaurantSettlementRefundClaims)
          .where(eq(schema.restaurantSettlementRefundClaims.settlementId, settlementId));
        return failed;
      });
    }
  }

  /**
   * List restaurant settlements with pagination and status filters
   */
  async listRestaurantSettlements(query: AdminRestaurantSettlementQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const offset = (page - 1) * limit;

    const conditions: any[] = [];

    if (query.restaurantId) {
      conditions.push(eq(schema.restaurantSettlements.restaurantId, query.restaurantId));
    }
    if (query.status && query.status !== 'all') {
      conditions.push(eq(schema.restaurantSettlements.status, query.status as any));
    }
    if (query.from) {
      conditions.push(gte(schema.restaurantSettlements.createdAt, new Date(query.from)));
    }
    if (query.to) {
      conditions.push(lte(schema.restaurantSettlements.createdAt, new Date(query.to)));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [countResult] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(schema.restaurantSettlements)
      .where(whereClause);

    const total = countResult?.count ?? 0;

    const items = await this.db
      .select({
        id: schema.restaurantSettlements.id,
        restaurantName: schema.restaurants.name,
        restaurantId: schema.restaurantSettlements.restaurantId,
        periodStart: schema.restaurantSettlements.periodStart,
        periodEnd: schema.restaurantSettlements.periodEnd,
        grossOrderAmount: schema.restaurantSettlements.grossOrderAmount,
        commissionAmount: schema.restaurantSettlements.commissionAmount,
        taxAmount: schema.restaurantSettlements.taxAmount,
        refundDeductions: schema.restaurantSettlements.refundDeductions,
        netPayableAmount: schema.restaurantSettlements.netPayableAmount,
        currency: schema.restaurantSettlements.currency,
        status: schema.restaurantSettlements.status,
        settlementReference: schema.restaurantSettlements.settlementReference,
        approvedAt: schema.restaurantSettlements.approvedAt,
        providerTransferId: sql<string | null>`(
          select nullif(${schema.financialLedger.sourceReference}, ${schema.restaurantSettlements.id}::text) from ${schema.financialLedger}
          where ${schema.financialLedger.idempotencyKey} = concat('ledger_rest_settlement_', ${schema.restaurantSettlements.id})
            and ${schema.financialLedger.entryType} = 'restaurant_settlement'
        )`,
        settledAt: schema.restaurantSettlements.settledAt,
        failureReason: schema.restaurantSettlements.failureReason,
        createdAt: schema.restaurantSettlements.createdAt,
        updatedAt: schema.restaurantSettlements.updatedAt,
      })
      .from(schema.restaurantSettlements)
      .innerJoin(schema.restaurants, eq(schema.restaurantSettlements.restaurantId, schema.restaurants.id))
      .where(whereClause)
      .orderBy(desc(schema.restaurantSettlements.createdAt), desc(schema.restaurantSettlements.id))
      .limit(limit)
      .offset(offset);

    return {
      items,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  // ==========================================
  // FINANCIAL OVERVIEW & RECONCILIATION
  // ==========================================

  /**
   * Consolidated financial dashboard overview:
   * Total customer payments captured, refunds processed, rider earnings & payouts,
   * restaurant payable and settled amounts, and net platform balance.
   */
  async getFinancialOverview() {
    // 1. Total payments captured
    const [paymentsResult] = await this.db
      .select({
        totalCaptured: sql<string>`coalesce(sum(${schema.payments.amount}), 0.00)::text`,
      })
      .from(schema.payments)
      .where(inArray(schema.payments.status, ['captured', 'refunded', 'partially_refunded']));

    // 1b. Total refunds processed
    const [refundsResult] = await this.db
      .select({
        totalRefunded: sql<string>`coalesce(sum(${schema.refunds.amount}), 0.00)::text`,
      })
      .from(schema.refunds)
      .where(eq(schema.refunds.status, 'processed'));

    // 2. Total rider earnings credited
    const [riderCreditsResult] = await this.db
      .select({
        totalRiderEarned: sql<string>`coalesce(sum(amount), 0.00)::text`,
      })
      .from(schema.financialLedger)
      .where(
        and(
          eq(schema.financialLedger.entityType, 'rider'),
          eq(schema.financialLedger.direction, 'credit'),
        ),
      );

    // 3. Total rider payouts disbursed
    const [riderPayoutsResult] = await this.db
      .select({
        totalRiderPaid: sql<string>`coalesce(sum(amount), 0.00)::text`,
      })
      .from(schema.riderPayouts)
      .where(eq(schema.riderPayouts.status, 'processed'));

    // 4. Total restaurant settlements settled
    const [settlementsResult] = await this.db
      .select({
        totalSettled: sql<string>`coalesce(sum(net_payable_amount), 0.00)::text`,
      })
      .from(schema.restaurantSettlements)
      .where(eq(schema.restaurantSettlements.status, 'settled'));

    const totalCaptured = parseFloat(paymentsResult?.totalCaptured || '0.00');
    const totalRefunded = parseFloat(refundsResult?.totalRefunded || '0.00');
    const totalRiderEarned = parseFloat(riderCreditsResult?.totalRiderEarned || '0.00');
    const totalRiderPaid = parseFloat(riderPayoutsResult?.totalRiderPaid || '0.00');
    const totalRestaurantSettled = parseFloat(settlementsResult?.totalSettled || '0.00');

    // Pending rider liability = Total rider earned - Total rider paid
    const pendingRiderLiability = Math.max(0, totalRiderEarned - totalRiderPaid);

    // Net platform funds = Total captured - Total refunded - Total rider paid - Total restaurant settled
    const netPlatformFunds = totalCaptured - totalRefunded - totalRiderPaid - totalRestaurantSettled;

    return {
      currency: 'INR',
      customerCollections: {
        totalCaptured: totalCaptured.toFixed(2),
        totalRefunded: totalRefunded.toFixed(2),
        netCollections: (totalCaptured - totalRefunded).toFixed(2),
      },
      riderLiabilities: {
        totalEarned: totalRiderEarned.toFixed(2),
        totalDisbursed: totalRiderPaid.toFixed(2),
        pendingLiability: pendingRiderLiability.toFixed(2),
      },
      restaurantSettlements: {
        totalSettled: totalRestaurantSettled.toFixed(2),
      },
      platformNetBalance: netPlatformFunds.toFixed(2),
    };
  }

  /**
   * Run comprehensive financial integrity reconciliation:
   * 1. Detect order total vs captured payment mismatches
   * 2. Detect completed deliveries with missing rider earnings entries
   * 3. Detect failed payouts requiring administrative action
   */
  async runFinancialReconciliation() {
    // Check 1: Order total payable vs payment amount mismatch
    const orderMismatches = await this.db
      .select({
        orderId: schema.orders.id,
        orderNumber: schema.orders.orderNumber,
        orderTotal: schema.orders.totalPayable,
        paymentAmount: schema.payments.amount,
        paymentStatus: schema.payments.status,
      })
      .from(schema.orders)
      .innerJoin(schema.payments, eq(schema.orders.id, schema.payments.orderId))
      .where(
        and(
          eq(schema.payments.status, 'captured'),
          sql`${schema.orders.totalPayable} != ${schema.payments.amount}`,
        ),
      );

    // Check 2: Completed deliveries without rider earnings entry in ledger
    const missingEarningsDeliveries = await this.db
      .select({
        deliveryId: schema.deliveries.id,
        orderId: schema.deliveries.orderId,
        riderId: schema.deliveries.riderId,
        deliveredAt: schema.deliveries.deliveredAt,
      })
      .from(schema.deliveries)
      .where(
        and(
          eq(schema.deliveries.status, 'completed'),
          sql`NOT EXISTS (
            SELECT 1 FROM ${schema.financialLedger}
            WHERE ${schema.financialLedger.orderId} = ${schema.deliveries.orderId}
              AND ${schema.financialLedger.entryType} = 'rider_delivery_earning'
          )`,
        ),
      );

    // Check 3: Failed rider payouts
    const failedPayouts = await this.db
      .select({
        id: schema.riderPayouts.id,
        riderId: schema.riderPayouts.riderId,
        amount: schema.riderPayouts.amount,
        failureReason: schema.riderPayouts.failureReason,
        createdAt: schema.riderPayouts.createdAt,
      })
      .from(schema.riderPayouts)
      .where(eq(schema.riderPayouts.status, 'failed'));

    // Check 4: Failed restaurant settlements
    const failedSettlements = await this.db
      .select({
        id: schema.restaurantSettlements.id,
        restaurantId: schema.restaurantSettlements.restaurantId,
        amount: schema.restaurantSettlements.netPayableAmount,
        failureReason: schema.restaurantSettlements.failureReason,
        createdAt: schema.restaurantSettlements.createdAt,
      })
      .from(schema.restaurantSettlements)
      .where(eq(schema.restaurantSettlements.status, 'failed'));

    const isHealthy =
      orderMismatches.length === 0 &&
      missingEarningsDeliveries.length === 0 &&
      failedPayouts.length === 0 &&
      failedSettlements.length === 0;

    return {
      status: isHealthy ? 'healthy' : 'discrepancies_detected',
      checkedAt: new Date().toISOString(),
      orderPaymentMismatchesCount: orderMismatches.length,
      orderPaymentMismatches: orderMismatches,
      uncreditedDeliveriesCount: missingEarningsDeliveries.length,
      uncreditedDeliveries: missingEarningsDeliveries,
      failedPayoutsCount: failedPayouts.length,
      failedPayouts,
      failedSettlementsCount: failedSettlements.length,
      failedSettlements,
    };
  }
}
