import type { Logger } from '@nestjs/common';
import type { RoutingService } from '../routing/routing.service';

/**
 * Typical ratio of road distance to straight-line distance in Indian cities. Used only when the
 * routing provider is down, to estimate the delivery distance instead of refusing every checkout.
 */
const ROAD_DETOUR_FACTOR = 1.4;

export interface GeoPoint {
  latitude: number;
  longitude: number;
}

export type DeliveryDistance =
  | { deliverable: false }
  | { deliverable: true; distanceMeters: number; durationSeconds: number | null; provider: string };

/**
 * Road distance from a pickup point to the customer, and whether it is within the platform limit.
 * Shared by food checkout, grocery checkout and the grocery cart fee, so all three agree.
 * Throws only when the coordinates themselves are invalid.
 */
export async function resolveDeliveryDistance(input: {
  routing: Pick<RoutingService, 'getRoute' | 'getStraightLineDistanceKm'>;
  origin: GeoPoint;
  destination: GeoPoint;
  maxRoadDistanceMeters: number;
  logger: Logger;
  /** For logs, e.g. "outlet <id> -> address <id>". */
  label: string;
}): Promise<DeliveryDistance> {
  const { routing, origin, destination, maxRoadDistanceMeters, logger, label } = input;
  const maxDistanceKm = maxRoadDistanceMeters / 1000;

  // Stage 1: Fast Haversine straight-line pruning (mathematical lower bound: D_straight <= D_road)
  const straightLineKm = routing.getStraightLineDistanceKm(origin, destination);
  if (straightLineKm > maxDistanceKm + 1e-6) {
    logger.warn(
      `Not deliverable (Stage 1 straight-line): ${label} is ${straightLineKm.toFixed(2)} km (max allowed: ${maxDistanceKm.toFixed(1)} km)`,
    );
    return { deliverable: false };
  }

  // Stage 2: Authoritative Google Routes Road-Distance Verification
  let route: {
    distanceMeters: number | null;
    durationSeconds: number | null;
    provider: string;
    status: string;
    errorMessage?: string;
  };
  try {
    route = await routing.getRoute({ origin, destination });
  } catch (routeErr: unknown) {
    route = {
      distanceMeters: null,
      durationSeconds: null,
      provider: 'google',
      status: 'ERROR',
      errorMessage: routeErr instanceof Error ? routeErr.message : String(routeErr),
    };
  }

  // No road route exists to this point (e.g. across water): genuinely undeliverable.
  if (route.status === 'ZERO_RESULTS' || route.status === 'OUT_OF_BOUNDS') {
    logger.warn(`Not deliverable: no road route (status=${route.status}) for ${label}`);
    return { deliverable: false };
  }

  // Routing provider outage (bad key, quota, timeout, network). Do not block every checkout:
  // the address already passed the straight-line check above, so estimate the road distance
  // from it (city road-detour factor), capped at the platform limit, and record the fallback.
  if (route.status !== 'OK' || route.distanceMeters === null) {
    const estimatedMeters = Math.min(
      Math.round(straightLineKm * 1000 * ROAD_DETOUR_FACTOR),
      maxRoadDistanceMeters,
    );
    logger.error(
      `Routing unavailable (status=${route.status}, error=${route.errorMessage}); ` +
        `using straight-line estimate ${estimatedMeters}m for ${label}`,
    );
    return {
      deliverable: true,
      distanceMeters: estimatedMeters,
      durationSeconds: null,
      provider: 'straight_line_estimate',
    };
  }

  if (route.distanceMeters > maxRoadDistanceMeters) {
    logger.warn(
      `Not deliverable (Stage 2 road distance): ${label} is ${(route.distanceMeters / 1000).toFixed(2)} km (max allowed: ${maxDistanceKm.toFixed(1)} km)`,
    );
    return { deliverable: false };
  }
  return {
    deliverable: true,
    distanceMeters: route.distanceMeters,
    durationSeconds: route.durationSeconds,
    provider: route.provider,
  };
}
