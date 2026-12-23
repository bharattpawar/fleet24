import { Injectable } from '@nestjs/common';
import { RiderOffersService } from '../riders/rider-offers.service';
import { RoutingService } from '../routing/routing.service';
import type { Coordinates } from '../routing/routing.types';
import { isUsableLocation } from '../users/address-location.util';

export interface DeliveryRouteResponse {
  /** Google encoded polyline of the road route to the customer; null when there is no route to show. */
  polyline: string | null;
  distanceMeters: number | null;
  /** Travel time over the whole polyline. */
  durationSeconds: number | null;
  /** True when the route starts at the rider, false when it starts at the pickup point. */
  fromRider: boolean;
}

const NO_ROUTE: DeliveryRouteResponse = {
  polyline: null,
  distanceMeters: null,
  durationSeconds: null,
  fromRider: false,
};
const BEFORE_PICKUP = new Set(['unassigned', 'assigned', 'accepted', 'at_restaurant']);

/**
 * Road route shown on the customer's tracking map. Every route is a billed Google call, so a live
 * route is computed at most once per REUSE_MS for an order; the app moves the rider along it.
 */
@Injectable()
export class DeliveryRouteService {
  static readonly REUSE_MS = 30_000;
  private static readonly MAX_ENTRIES = 1000;
  private readonly recent = new Map<string, { at: number; route: Promise<DeliveryRouteResponse> }>();

  constructor(
    private readonly riderOffersService: RiderOffersService,
    private readonly routingService: RoutingService,
  ) {}

  async getForCustomer(customerId: string, orderId: string): Promise<DeliveryRouteResponse> {
    // Also checks that the order belongs to this customer.
    const tracking = await this.riderOffersService.getDeliveryForCustomer(customerId, orderId);
    if (['cancelled', 'rejected', 'delivered'].includes(tracking.orderStatus)) return NO_ROUTE;

    const dropoff = toPoint(tracking.deliveryAddress);
    const pickup = toPoint(tracking.restaurant);
    if (!dropoff) return NO_ROUTE;

    if (BEFORE_PICKUP.has(tracking.deliveryStatus)) {
      return pickup ? this.compute(pickup, dropoff, false) : NO_ROUTE;
    }
    if (tracking.deliveryStatus !== 'picked_up') return NO_ROUTE;

    const rider = toPoint(tracking.rider?.location);
    const origin = rider ?? pickup;
    if (!origin) return NO_ROUTE;

    const previous = this.recent.get(orderId);
    if (previous && Date.now() - previous.at < DeliveryRouteService.REUSE_MS) return previous.route;
    const route = this.compute(origin, dropoff, !!rider);
    this.recent.delete(orderId);
    this.recent.set(orderId, { at: Date.now(), route });
    if (this.recent.size > DeliveryRouteService.MAX_ENTRIES) {
      this.recent.delete(this.recent.keys().next().value as string);
    }
    return route;
  }

  private async compute(origin: Coordinates, destination: Coordinates, fromRider: boolean): Promise<DeliveryRouteResponse> {
    const result = await this.routingService.getRoute({
      origin,
      destination,
      includePolyline: true,
      isMovingEntity: fromRider,
    });
    if (result.status !== 'OK' || !result.polyline) return NO_ROUTE;
    return {
      polyline: result.polyline,
      distanceMeters: result.distanceMeters,
      durationSeconds: result.durationSeconds,
      fromRider,
    };
  }
}

function toPoint(value: { latitude?: unknown; longitude?: unknown } | null | undefined): Coordinates | null {
  if (!value || !isUsableLocation(value.latitude, value.longitude)) return null;
  return { latitude: Number(value.latitude), longitude: Number(value.longitude) };
}
