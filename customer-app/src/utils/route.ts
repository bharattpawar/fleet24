import type { MapPoint } from './trackingMap';

/** Pure helpers for the road route on the live tracking map (no React Native imports). */

export interface Route {
  points: MapPoint[];
  /** Metres from the start of the route to each point. */
  cumulative: number[];
  /** Travel time over the whole route, when the server knows it. */
  durationSeconds: number | null;
}

const METERS_PER_DEGREE = 111320;
/** A rider further from the line than this is on another road, not on the route. */
export const ON_ROUTE_METERS = 60;

const eastScale = (latitude: number) => METERS_PER_DEGREE * Math.cos((latitude * Math.PI) / 180);

/** Distance in metres; flat-earth approximation, accurate at city scale. */
export function distanceMeters(a: MapPoint, b: MapPoint): number {
  return Math.hypot((b.latitude - a.latitude) * METERS_PER_DEGREE, (b.longitude - a.longitude) * eastScale(a.latitude));
}

/** Compass bearing from a to b, 0 to 360, 0 = north. */
export function bearing(a: MapPoint, b: MapPoint): number {
  const east = (b.longitude - a.longitude) * eastScale(a.latitude);
  const north = (b.latitude - a.latitude) * METERS_PER_DEGREE;
  return ((Math.atan2(east, north) * 180) / Math.PI + 360) % 360;
}

/** Decodes a Google encoded polyline (precision 5). Returns [] for malformed input. */
export function decodePolyline(encoded: string): MapPoint[] {
  const points: MapPoint[] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  const next = (): number | null => {
    let shift = 0;
    let value = 0;
    for (;;) {
      if (index >= encoded.length) return null;
      const chunk = encoded.charCodeAt(index++) - 63;
      if (chunk < 0 || chunk > 63) return null;
      value |= (chunk & 31) << shift;
      shift += 5;
      if (chunk < 32) return value & 1 ? ~(value >> 1) : value >> 1;
    }
  };
  while (index < encoded.length) {
    const dLat = next();
    const dLng = dLat === null ? null : next();
    if (dLat === null || dLng === null) return [];
    lat += dLat;
    lng += dLng;
    points.push({ latitude: lat / 1e5, longitude: lng / 1e5 });
  }
  return points;
}

/** Null when the polyline does not describe a line. */
export function buildRoute(polyline: string | null | undefined, durationSeconds: number | null = null): Route | null {
  const points = polyline ? decodePolyline(polyline) : [];
  if (points.length < 2) return null;
  const cumulative = [0];
  for (let i = 1; i < points.length; i++) cumulative.push(cumulative[i - 1] + distanceMeters(points[i - 1], points[i]));
  return routeLength({ cumulative }) > 0 ? { points, cumulative, durationSeconds } : null;
}

export function routeLength(route: Pick<Route, 'cumulative'>): number {
  return route.cumulative[route.cumulative.length - 1];
}

/** The nearest place on the route: how far along it is, and how far the point is from the line. */
export function projectOnRoute(route: Route, point: MapPoint): { along: number; offRoute: number } {
  let best = { along: 0, offRoute: Infinity };
  const kx = eastScale(point.latitude);
  for (let i = 1; i < route.points.length; i++) {
    const a = route.points[i - 1];
    const b = route.points[i];
    const dx = (b.longitude - a.longitude) * kx;
    const dy = (b.latitude - a.latitude) * METERS_PER_DEGREE;
    const px = (point.longitude - a.longitude) * kx;
    const py = (point.latitude - a.latitude) * METERS_PER_DEGREE;
    const lengthSquared = dx * dx + dy * dy;
    const t = lengthSquared ? Math.min(1, Math.max(0, (px * dx + py * dy) / lengthSquared)) : 0;
    const offRoute = Math.hypot(px - t * dx, py - t * dy);
    if (offRoute < best.offRoute) {
      best = { along: route.cumulative[i - 1] + t * (route.cumulative[i] - route.cumulative[i - 1]), offRoute };
    }
  }
  return best;
}

function segmentAt(route: Route, along: number): number {
  let i = 1;
  while (i < route.points.length - 1 && route.cumulative[i] <= along) i++;
  return i;
}

/** The point this many metres along the route, and the direction of travel there. */
export function pointAt(route: Route, along: number): { point: MapPoint; heading: number } {
  const i = segmentAt(route, along);
  const a = route.points[i - 1];
  const b = route.points[i];
  const span = route.cumulative[i] - route.cumulative[i - 1];
  const t = span ? Math.min(1, Math.max(0, (along - route.cumulative[i - 1]) / span)) : 0;
  return {
    point: { latitude: a.latitude + t * (b.latitude - a.latitude), longitude: a.longitude + t * (b.longitude - a.longitude) },
    heading: bearing(a, b),
  };
}

/** The part of the route still ahead. */
export function remainingRoute(route: Route, along: number): MapPoint[] {
  return [pointAt(route, along).point, ...route.points.slice(segmentAt(route, along))];
}

/** Whole minutes left, at least 1. Null when the travel time is unknown or the rider left the route. */
export function etaMinutes(route: Route | null, rider: MapPoint | null): number | null {
  if (!route || !rider || route.durationSeconds === null) return null;
  const { along, offRoute } = projectOnRoute(route, rider);
  if (offRoute > ON_ROUTE_METERS) return null;
  return Math.max(1, Math.ceil((route.durationSeconds * (1 - along / routeLength(route))) / 60));
}
