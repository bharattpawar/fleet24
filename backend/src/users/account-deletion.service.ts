import { Inject, Injectable, Logger, NotFoundException, Optional, forwardRef } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { DRIZZLE_CONNECTION } from '../database/database.constants';
import * as schema from '../database/schema';
import { TrackingGateway } from '../tracking/tracking.gateway';

@Injectable()
export class AccountDeletionService {
  private readonly logger = new Logger(AccountDeletionService.name);

  constructor(
    @Inject(DRIZZLE_CONNECTION) private readonly db: NodePgDatabase<typeof schema>,
    @Optional() @Inject(forwardRef(() => TrackingGateway)) private readonly tracking?: TrackingGateway,
  ) {}

  async requestDeletion(userId: string) {
    const result = await this.db.transaction(async (tx) => {
      // Same lock as checkout/finalisation: deletion cannot race a new order for this customer.
      await tx.execute(sql`select id from users where id = ${userId} for update`);
      const user = await tx.query.users.findFirst({ where: eq(schema.users.id, userId) });
      if (!user) throw new NotFoundException('Account not found.');
      const previous = await tx.query.accountDeletionRequests.findFirst({
        where: eq(schema.accountDeletionRequests.userId, userId),
      });
      if (previous?.status === 'completed') return this.result('completed');

      await tx.insert(schema.accountDeletionRequests).values({ userId }).onConflictDoNothing();
      const roles = await tx.query.userRoles.findMany({ where: eq(schema.userRoles.userId, userId) });
      const rider = await tx.query.riders.findFirst({ where: eq(schema.riders.userId, userId) });
      const application = await tx.query.restaurantApplications.findFirst({
        where: eq(schema.restaurantApplications.applicantUserId, userId),
      });
      // Partner/business records can carry KYC and unsettled balances. Persist for staff review.
      const needsReview = roles.some((role) => role.role !== 'customer') || !!rider || !!application;
      const activeOrder = await tx.query.orders.findFirst({
        where: and(eq(schema.orders.customerId, userId), inArray(schema.orders.status, [
          'pending_payment', 'placed', 'confirmed', 'preparing', 'ready_for_pickup',
          'out_for_delivery', 'payment_conflict',
        ])),
      });
      const status = needsReview ? 'manual_review' : activeOrder ? 'awaiting_orders' : 'completed';
      const now = new Date();

      await tx.update(schema.users).set({
        isActive: false, blockedReason: status === 'completed' ? 'account_deleted' : 'account_deletion_requested',
        updatedAt: now,
      }).where(eq(schema.users.id, userId));
      await tx.delete(schema.userSessions).where(eq(schema.userSessions.userId, userId));
      await tx.delete(schema.userDeviceTokens).where(eq(schema.userDeviceTokens.userId, userId));

      if (status === 'completed') {
        await tx.delete(schema.customerAddresses).where(eq(schema.customerAddresses.userId, userId));
        await tx.delete(schema.customerCarts).where(eq(schema.customerCarts.customerId, userId));
        await tx.delete(schema.cartMutations).where(eq(schema.cartMutations.customerId, userId));
        await tx.delete(schema.customerEatListItems).where(eq(schema.customerEatListItems.userId, userId));
        await tx.delete(schema.customerFavoriteOutlets).where(eq(schema.customerFavoriteOutlets.userId, userId));
        await tx.delete(schema.orderFeedback).where(eq(schema.orderFeedback.customerId, userId));
        if (user.phone) await tx.delete(schema.phoneOtpChallenges).where(eq(schema.phoneOtpChallenges.phone, user.phone));
        // Keep order/payment amounts and references for refunds, accounting and dispute handling.
        // Remove delivery address, coordinates and free text from completed historical orders.
        await tx.update(schema.orders).set({
          deliveryAddressSnapshot: { deleted: true }, deliveryLatitude: '0', deliveryLongitude: '0',
          customerInstructions: null, cancellationReason: null, updatedAt: now,
        }).where(eq(schema.orders.customerId, userId));
        await tx.update(schema.users).set({
          fullName: 'Deleted account', phone: null, email: null, googleId: null,
          blockedAt: null, blockedBy: null, updatedAt: now,
        }).where(eq(schema.users.id, userId));
      }
      await tx.update(schema.accountDeletionRequests).set({
        status, completedAt: status === 'completed' ? now : null, updatedAt: now,
      }).where(eq(schema.accountDeletionRequests.userId, userId));
      await tx.insert(schema.auditLogs).values({
        action: status === 'completed' ? 'account_deletion_completed' : 'account_deletion_requested',
        entityType: 'user', entityId: userId, performedByUserId: null, details: { status },
      });
      return this.result(status);
    });
    try { this.tracking?.disconnectUser(userId); }
    catch { this.logger.warn('Account access is closed; a tracking connection could not be disconnected.'); }
    return result;
  }

  private result(status: string) {
    return {
      status,
      message: status === 'completed'
        ? 'Your account and personal profile data have been deleted. Required transaction records are retained for accounting, refunds and disputes.'
        : status === 'manual_review'
          ? 'Your deletion request is saved. Access has been closed; support must resolve partner records and outstanding balances before completing deletion.'
          : 'Your deletion request is saved and access has been closed. Deletion will complete after outstanding orders, payments or refunds have been resolved.',
    };
  }

  @Cron(CronExpression.EVERY_HOUR)
  async processPendingDeletions() {
    const requests = await this.db.query.accountDeletionRequests.findMany({
      where: eq(schema.accountDeletionRequests.status, 'awaiting_orders'),
      orderBy: [asc(schema.accountDeletionRequests.updatedAt)], limit: 50,
    });
    for (const request of requests) {
      try { await this.requestDeletion(request.userId); }
      catch { this.logger.error(`Could not process account deletion ${request.id}; it remains queued.`); }
    }
  }
}
