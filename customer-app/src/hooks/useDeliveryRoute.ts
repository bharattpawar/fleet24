import { useCallback, useEffect, useRef, useState } from 'react';
import { apiRequest } from '../api/client';
import { buildRoute, projectOnRoute, type Route } from '../utils/route';
import type { MapPoint } from '../utils/trackingMap';

interface DeliveryRouteResponse {
  polyline: string | null;
  distanceMeters: number | null;
  durationSeconds: number | null;
  fromRider: boolean;
}

const REROUTE_METERS = 120;
/** Matches the server, which computes a live route at most this often. */
const MIN_REFRESH_MS = 30_000;
const BEFORE_PICKUP = ['unassigned', 'assigned', 'accepted', 'at_restaurant'];

/**
 * The road route to show for this order. Fetched once for each part of the trip, then again only
 * when the rider takes another road, because every new route is a paid request.
 */
export function useDeliveryRoute(orderId: string, deliveryStatus: string | undefined, rider: MapPoint | null) {
  const leg = !deliveryStatus ? null : BEFORE_PICKUP.includes(deliveryStatus) ? 'pickup' : deliveryStatus === 'picked_up' ? 'delivery' : null;
  const [loaded, setLoaded] = useState<{ leg: string; route: Route | null } | null>(null);
  const requestedAt = useRef(0);
  const latest = useRef(0);

  const load = useCallback(async () => {
    if (!leg) return;
    const request = ++latest.current;
    requestedAt.current = Date.now();
    try {
      const res = await apiRequest<DeliveryRouteResponse>(`/orders/${orderId}/delivery/route`);
      if (request !== latest.current) return;
      const route = buildRoute(res.polyline, res.durationSeconds);
      // Keep the last good line when a refresh finds nothing.
      setLoaded((prev) => (route || prev?.leg !== leg ? { leg, route } : prev));
    } catch {
      // The map works without a line; the next rider update tries again.
    }
  }, [leg, orderId]);

  useEffect(() => {
    const requests = latest;
    // State changes only after the request finishes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    return () => {
      requests.current++; // ignore an answer for the previous part of the trip
    };
  }, [load]);

  const route = loaded && loaded.leg === leg ? loaded.route : null;

  useEffect(() => {
    if (leg !== 'delivery' || !rider || Date.now() - requestedAt.current < MIN_REFRESH_MS) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!route || projectOnRoute(route, rider).offRoute > REROUTE_METERS) void load();
  }, [leg, rider, route, load]);

  return { route, refreshRoute: load };
}
