import { Injectable, Logger, Inject, forwardRef } from '@nestjs/common';
import { TrackingGateway } from './tracking.gateway';
import {
  DeliveryLocationPayload,
  DeliveryRiderAssignedPayload,
  DeliveryAssignedToRiderPayload,
  DeliveryStatusUpdatedPayload,
  DeliveryCompletedPayload,
  DeliveryCancelledPayload,
  OrderCreatedPayload,
} from './tracking.constants';

@Injectable()
export class TrackingPublisherService {
  private readonly logger = new Logger(TrackingPublisherService.name);

  constructor(
    @Inject(forwardRef(() => TrackingGateway))
    private readonly trackingGateway: TrackingGateway,
  ) {}

  /**
   * Publish rider location update to subscribers of the specific active order delivery.
   */
  publishLocationUpdate(payload: DeliveryLocationPayload): boolean {
    return this.trackingGateway.broadcastLocationUpdate(payload);
  }

  /**
   * Publish rider assignment event.
   */
  publishRiderAssigned(payload: DeliveryRiderAssignedPayload) {
    this.logger.log(`Publishing rider assigned event for order ${payload.orderId}`);
    this.trackingGateway.broadcastRiderAssigned(payload);
  }

  /**
   * Tell the rider a delivery was assigned to them directly (their private room only).
   */
  publishDeliveryAssigned(riderId: string, payload: DeliveryAssignedToRiderPayload) {
    this.logger.log(`Publishing direct assignment to rider ${riderId} for order ${payload.orderId}`);
    this.trackingGateway.broadcastDeliveryAssigned(riderId, payload);
  }

  /**
   * Publish delivery lifecycle status update.
   */
  publishStatusUpdated(payload: DeliveryStatusUpdatedPayload) {
    this.logger.log(
      `Publishing delivery status updated for order ${payload.orderId}: ${payload.status}`,
    );
    this.trackingGateway.broadcastStatusUpdated(payload);
  }

  /**
   * Publish a delivery status update to the assigned rider only.
   */
  publishStatusUpdatedToRider(riderId: string, payload: DeliveryStatusUpdatedPayload) {
    this.trackingGateway.broadcastStatusUpdatedToRider(riderId, payload);
  }

  /**
   * Publish delivery completion event.
   */
  publishDeliveryCompleted(payload: DeliveryCompletedPayload) {
    this.logger.log(`Publishing delivery completed event for order ${payload.orderId}`);
    this.trackingGateway.broadcastCompleted(payload);
  }

  /**
   * Publish delivery cancellation event.
   */
  publishDeliveryCancelled(payload: DeliveryCancelledPayload) {
    this.logger.log(`Publishing delivery cancelled event for order ${payload.orderId}`);
    this.trackingGateway.broadcastCancelled(payload);
  }

  /**
   * Publish newly placed order notification to the assigned restaurant kitchen outlet.
   */
  publishOrderCreated(outletId: string, payload: OrderCreatedPayload) {
    this.logger.log(
      `Publishing order created notification for order ${payload.orderNumber} to outlet ${outletId}`,
    );
    this.trackingGateway.broadcastOrderCreated(outletId, payload);
  }
}

