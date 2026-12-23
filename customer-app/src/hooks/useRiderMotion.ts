import { useEffect, useRef, useState } from 'react';
import type { MapPoint } from '../utils/trackingMap';
import { bearing, distanceMeters, ON_ROUTE_METERS, pointAt, projectOnRoute, type Route } from '../utils/route';

export interface RiderPosition {
  point: MapPoint;
  heading: number;
  /** Metres along the route; null when the rider is not on it. */
  along: number | null;
}

/** Rider GPS arrives about every 5 seconds, so each move is spread over most of that. */
export const MOVE_MS = 4500;
const FRAME_MS = 66;
/** A longer move means updates were missed: show the new place at once. */
const MAX_GLIDE_METERS = 1500;

/** Glides the rider between GPS points, along the road when the rider is on the route. */
export function useRiderMotion(rider: MapPoint | null, route: Route | null): RiderPosition | null {
  const [position, setPosition] = useState<RiderPosition | null>(null);
  const shown = useRef<RiderPosition | null>(null);

  useEffect(() => {
    const show = (next: RiderPosition | null) => {
      shown.current = next;
      setPosition(next);
    };
    if (!rider) {
      show(null);
      return;
    }

    const from = shown.current;
    const end = route ? projectOnRoute(route, rider) : null;
    const endAlong = end && end.offRoute <= ON_ROUTE_METERS ? end.along : null;
    const target: RiderPosition =
      route && endAlong !== null
        ? { ...pointAt(route, endAlong), along: endAlong }
        : { point: rider, heading: from && distanceMeters(from.point, rider) > 3 ? bearing(from.point, rider) : from?.heading ?? 0, along: null };

    const gap = from ? distanceMeters(from.point, target.point) : 0;
    if (!from || gap > MAX_GLIDE_METERS || gap < 1) {
      show(target);
      return;
    }

    // Re-read the start from the current route: a new route has its own distances.
    const start = route && endAlong !== null ? projectOnRoute(route, from.point) : null;
    const startAlong = start && start.offRoute <= ON_ROUTE_METERS && endAlong !== null && start.along <= endAlong ? start.along : null;
    const startedAt = Date.now();
    const timer = setInterval(() => {
      const t = Math.min(1, (Date.now() - startedAt) / MOVE_MS);
      if (t >= 1) {
        clearInterval(timer);
        show(target);
      } else if (route && startAlong !== null && endAlong !== null) {
        const along = startAlong + t * (endAlong - startAlong);
        show({ ...pointAt(route, along), along });
      } else {
        show({
          point: {
            latitude: from.point.latitude + t * (target.point.latitude - from.point.latitude),
            longitude: from.point.longitude + t * (target.point.longitude - from.point.longitude),
          },
          heading: target.heading,
          along: target.along,
        });
      }
    }, FRAME_MS);
    return () => clearInterval(timer);
  }, [rider, route]);

  return position;
}
