import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { eq, and, sql, inArray } from 'drizzle-orm';
import { DRIZZLE_CONNECTION } from '../database/database.constants';
import * as schema from '../database/schema';
import { RiderAssignmentService } from './rider-assignment.service';
import { NotificationService } from './notification.service';
import { isDispatchRelaxed } from './dispatch-config';
import { Inject } from '@nestjs/common';

@Injectable()
export class OfferExpirationWorker {
  private readonly logger = new Logger(OfferExpirationWorker.name);
  private isRunning = false;

  constructor(
    @Inject(DRIZZLE_CONNECTION)
    private readonly db: NodePgDatabase<typeof schema>,
    private readonly riderAssignmentService: RiderAssignmentService,
    private readonly notificationService: NotificationService,
  ) {}

  /**
   * Runs every 10 seconds. Dispatch assigns riders directly (no offers), so this worker:
   *  1. finishes the move from timed offers (any leftover 'assigned' row is re-dispatched directly),
   *  2. takes deliveries back from riders who became unreachable or ineligible BEFORE pickup, and
   *  3. retries unassigned accepted orders so one is picked up as soon as a rider is available.
   * Every step is safe to repeat and safe if two instances run it at once: the row locks and
   * status re-checks inside assignOrder/releaseDelivery make a second pass a no-op.
   */
  @Cron('*/10 * * * * *')
  async handleCron() {
    if (this.isRunning) {
      return;
    }

    this.isRunning = true;
    try {
      await this.processLegacyOffers();
      await this.processUnresponsiveRiders();
      await this.processUnassignedDeliveries();
    } catch (err: any) {
      this.logger.error(`Error in dispatch worker: ${err?.message || err}`);
    } finally {
      this.isRunning = false;
    }
  }

  /**
   * Scans for orders awaiting rider assignment and dispatches them to available nearby riders.
   * Ensures orders confirmed or prepared while riders were offline get dispatched immediately
   * once a rider comes online.
   */
  async processUnassignedDeliveries(): Promise<number> {
    const cooldownThreshold = new Date(Date.now() - 10000); // 10s retry cooldown

    const unassignedDeliveries = await this.db
      .select({
        orderId: schema.deliveries.orderId,
      })
      .from(schema.deliveries)
      .innerJoin(schema.orders, eq(schema.deliveries.orderId, schema.orders.id))
      .where(
        and(
          eq(schema.deliveries.status, 'unassigned'),
          inArray(schema.orders.status, ['confirmed', 'preparing', 'ready_for_pickup']),
          sql`(${schema.deliveries.lastDispatchAttemptAt} IS NULL OR ${schema.deliveries.lastDispatchAttemptAt} <= ${cooldownThreshold})`,
        ),
      )
      .limit(10);

    for (const item of unassignedDeliveries) {
      try {
        await this.riderAssignmentService.assignOrder(item.orderId);
      } catch (err: any) {
        // Dispatch attempts record failure reasons directly on the delivery row
      }
    }

    return unassignedDeliveries.length;
  }

  /**
   * Timed offers no longer exist. A delivery still in the old 'assigned' (offered) state from
   * before direct assignment never reserved capacity; assignOrder withdraws the offer and assigns
   * the nearest eligible rider directly.
   */
  async processLegacyOffers(): Promise<number> {
    const leftovers = await this.db
      .select({ orderId: schema.deliveries.orderId })
      .from(schema.deliveries)
      .where(eq(schema.deliveries.status, 'assigned'))
      .limit(20);

    for (const item of leftovers) {
      try {
        await this.riderAssignmentService.assignOrder(item.orderId);
      } catch (err: any) {
        this.logger.warn(`Could not re-dispatch legacy offer for order ${item.orderId}: ${err?.message || err}`);
      }
    }
    return leftovers.length;
  }

  /**
   * Recovery for an assigned rider who cannot fulfil the delivery any more. Applies only BEFORE
   * pickup (accepted / at_restaurant); a picked-up delivery is never reassigned automatically.
   * A rider is treated as unavailable when they are no longer approved, were suspended, are
   * offline, or (unless DEV_RELAXED_DISPATCH is on locally) have not reported a location for UNRESPONSIVE_RIDER_SECONDS
   * by server receive time. The phone's own clock is not used for this decision.
   */
  async processUnresponsiveRiders(now: Date = new Date()): Promise<number> {
    const graceCutoff = new Date(now.getTime() - RiderAssignmentService.ASSIGNMENT_GRACE_SECONDS * 1000);
    const staleCutoff = new Date(now.getTime() - RiderAssignmentService.UNRESPONSIVE_RIDER_SECONDS * 1000);
    const checkLocation = !isDispatchRelaxed();

    const candidates = await this.db
      .select({
        orderId: schema.deliveries.orderId,
        riderId: schema.riders.id,
        verificationStatus: schema.riders.verificationStatus,
        suspensionReason: schema.riders.suspensionReason,
        availabilityStatus: schema.riders.availabilityStatus,
        locationUpdatedAt: schema.riderLocations.updatedAt,
      })
      .from(schema.deliveries)
      .innerJoin(schema.orders, eq(schema.deliveries.orderId, schema.orders.id))
      .innerJoin(schema.riders, eq(schema.deliveries.riderId, schema.riders.id))
      .leftJoin(schema.riderLocations, eq(schema.riderLocations.riderId, schema.riders.id))
      .where(
        and(
          inArray(schema.deliveries.status, ['accepted', 'at_restaurant']),
          inArray(schema.orders.status, ['confirmed', 'preparing', 'ready_for_pickup']),
          sql`${schema.deliveries.assignedAt} IS NOT NULL AND ${schema.deliveries.assignedAt} <= ${graceCutoff}`,
          // A grocery rider who already bought items keeps the order (releaseDelivery refuses it).
          sql`NOT EXISTS (
            SELECT 1 FROM grocery_purchases gp
            WHERE gp.order_id = ${schema.deliveries.orderId} AND jsonb_array_length(gp.items_found) > 0
          )`,
        ),
      )
      .limit(50);

    let released = 0;
    for (const row of candidates) {
      const reason = this.unavailableReason(row, checkLocation, staleCutoff);
      if (!reason) continue;
      if (released >= 10) break;
      try {
        const result = await this.riderAssignmentService.releaseDelivery({ orderId: row.orderId, riderId: undefined, reason });
        if (result.released) released += 1;
      } catch (err: any) {
        // Picked up in the meantime, cancelled, or already handled: nothing to do.
        this.logger.warn(`Did not release order ${row.orderId}: ${err?.message || err}`);
      }
    }
    return released;
  }

  private unavailableReason(
    row: {
      verificationStatus: string;
      suspensionReason: string | null;
      availabilityStatus: string;
      locationUpdatedAt: Date | null;
    },
    checkLocation: boolean,
    staleCutoff: Date,
  ): string | null {
    if (row.verificationStatus !== 'approved') return 'Rider is no longer approved';
    if (row.suspensionReason) return 'Rider was suspended';
    if (row.availabilityStatus === 'offline') return 'Rider went offline';
    if (checkLocation && (!row.locationUpdatedAt || new Date(row.locationUpdatedAt) < staleCutoff)) {
      return `Rider unreachable: no location for ${Math.round(RiderAssignmentService.UNRESPONSIVE_RIDER_SECONDS / 60)} minutes`;
    }
    return null;
  }
}
