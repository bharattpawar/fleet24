import { bearing, buildRoute, decodePolyline, etaMinutes, pointAt, projectOnRoute, remainingRoute, routeLength } from './route';

// Google's documented example polyline.
const SAMPLE = '_p~iF~ps|U_ulLnnqC_mqNvxq`@';

const route = {
  points: [
    { latitude: 28.46, longitude: 77.49 },
    { latitude: 28.47, longitude: 77.49 },
    { latitude: 28.47, longitude: 77.5 },
  ],
  cumulative: [0, 1113.2, 2091.8],
  durationSeconds: 600,
};

describe('route helpers', () => {
  it('decodes a Google polyline', () => {
    expect(decodePolyline(SAMPLE)).toEqual([
      { latitude: 38.5, longitude: -120.2 },
      { latitude: 40.7, longitude: -120.95 },
      { latitude: 43.252, longitude: -126.453 },
    ]);
  });

  it('rejects missing, broken and single-point polylines', () => {
    expect(buildRoute(null)).toBeNull();
    expect(buildRoute('_p~iF')).toBeNull();
    expect(buildRoute('_p~iF~ps|U')).toBeNull();
    expect(buildRoute(SAMPLE, 60)?.points).toHaveLength(3);
  });

  it('finds where a rider is on the route and how far off it', () => {
    const on = projectOnRoute(route, { latitude: 28.465, longitude: 77.4901 });
    expect(on.along).toBeCloseTo(556.6, 0);
    expect(on.offRoute).toBeCloseTo(9.8, 0);
    expect(projectOnRoute(route, { latitude: 28.46, longitude: 77.5 }).offRoute).toBeGreaterThan(900);
  });

  it('follows the corner of the road', () => {
    expect(pointAt(route, 556.6).heading).toBeCloseTo(0);
    expect(pointAt(route, 1500).heading).toBeCloseTo(90);
    expect(pointAt(route, 99999).point).toEqual(route.points[2]);
  });

  it('keeps only the part still ahead', () => {
    expect(remainingRoute(route, 556.6)).toHaveLength(3);
    expect(remainingRoute(route, 1500)).toHaveLength(2);
    expect(remainingRoute(route, routeLength(route)).at(-1)).toEqual(route.points[2]);
  });

  it('counts the minutes down and never shows zero', () => {
    expect(etaMinutes(route, route.points[0])).toBe(10);
    expect(etaMinutes(route, route.points[1])).toBe(5);
    expect(etaMinutes(route, route.points[2])).toBe(1);
    expect(etaMinutes(route, { latitude: 28.46, longitude: 77.5 })).toBeNull();
    expect(etaMinutes({ ...route, durationSeconds: null }, route.points[0])).toBeNull();
  });

  it('gives compass bearings', () => {
    expect(bearing(route.points[1], route.points[0])).toBeCloseTo(180);
    expect(bearing(route.points[2], route.points[1])).toBeCloseTo(270);
  });
});
