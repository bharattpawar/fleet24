import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { DispatchMap } from './DispatchMap';
import type { ActiveDeliverySummary } from '@/types/dispatch';

const createdMarkers: any[] = [];
const createdPolylines: any[] = [];
const mockMapInstance = {
  setCenter: vi.fn(),
  setZoom: vi.fn(),
  fitBounds: vi.fn(),
};

vi.mock('@/lib/googleMaps', () => ({
  MAPS_KEY: 'test-browser-maps-key',
  loadMaps: vi.fn(async () => {
    const maps = {
      SymbolPath: { CIRCLE: 'CIRCLE' },
      LatLngBounds: class {
        pts: any[] = [];
        extend(p: any) {
          this.pts.push(p);
        }
        getCenter() {
          return this.pts[0] || { lat: 0, lng: 0 };
        }
      },
      Map: class {
        constructor() {
          return mockMapInstance;
        }
      },
      InfoWindow: class {
        setContent = vi.fn();
        open = vi.fn();
      },
      Marker: class {
        opts: any;
        setMap = vi.fn();
        addListener = vi.fn();
        constructor(opts: any) {
          this.opts = opts;
          createdMarkers.push(opts);
        }
      },
      Polyline: class {
        opts: any;
        setMap = vi.fn();
        constructor(opts: any) {
          this.opts = opts;
          createdPolylines.push(opts);
        }
      },
    };
    (window as any).google = { maps };
    return maps;
  }),
}));

describe('DispatchMap', () => {
  beforeEach(() => {
    createdMarkers.length = 0;
    createdPolylines.length = 0;
    vi.clearAllMocks();
  });

  const makeDelivery = (overrides: Partial<ActiveDeliverySummary> = {}): ActiveDeliverySummary => ({
    id: 'del-1',
    orderId: 'ord-1',
    orderNumber: 'F24-1001',
    orderStatus: 'out_for_delivery',
    deliveryStatus: 'picked_up',
    createdAt: new Date().toISOString(),
    assignedAt: new Date().toISOString(),
    pickedUpAt: new Date().toISOString(),
    restaurant: { name: 'Awadh Kitchen', outletName: 'KP II', address: 'Plot 18' },
    rider: {
      id: 'rider-1',
      fullName: 'Rohit Verma',
      phone: '+919876543210',
      vehicleType: 'motorcycle',
      vehicleNumber: null,
      isOnline: true,
    },
    location: {
      latitude: 28.465,
      longitude: 77.492,
      updatedAt: new Date().toISOString(),
      freshness: 'fresh',
      ageSeconds: 18,
    },
    restaurantLocation: { latitude: 28.4594, longitude: 77.4934 },
    customerLocation: { latitude: 28.4721, longitude: 77.4912, address: 'Hostel B-12' },
    ...overrides,
  });

  it('plots pickup, dropoff, and rider pins and draws a labeled straight-line path for the selected delivery', async () => {
    render(
      <DispatchMap
        deliveries={[makeDelivery()]}
        idleRiders={[]}
        selectedId="del-1"
        onSelect={vi.fn()}
      />,
    );

    await waitFor(() => expect(createdMarkers).toHaveLength(3));
    expect(createdMarkers.map((m) => m.label?.text)).toEqual(['K', 'C', 'R']);
    expect(createdPolylines).toHaveLength(1);
    expect(createdPolylines[0].path).toEqual([
      { lat: 28.4594, lng: 77.4934 },
      { lat: 28.465, lng: 77.492 },
      { lat: 28.4721, lng: 77.4912 },
    ]);
    expect(screen.getByText('Selected straight-line path (not road route)')).toBeInTheDocument();
  });

  it('skips invalid/zero/NaN coordinates, avoids polylines through missing endpoints, and never formats NaN age', async () => {
    render(
      <DispatchMap
        deliveries={[
          makeDelivery({
            id: 'del-invalid',
            restaurantLocation: { latitude: 0, longitude: 0 },
            customerLocation: { latitude: Number.NaN, longitude: 77.5 },
            location: {
              latitude: 28.465,
              longitude: 77.492,
              updatedAt: new Date().toISOString(),
              freshness: 'stale',
              ageSeconds: null,
            },
          }),
        ]}
        idleRiders={[
          {
            id: 'idle-1',
            fullName: 'Idle Rider',
            lastLocation: {
              latitude: 28.47,
              longitude: 77.5,
              ageSeconds: null as any,
              freshness: 'stale',
            },
          } as any,
        ]}
        selectedId="del-invalid"
        onSelect={vi.fn()}
      />,
    );

    await waitFor(() => expect(createdMarkers).toHaveLength(2));
    expect(createdMarkers[0].label?.text).toBe('R');
    expect(createdMarkers[0].title).toContain('GPS age unknown');
    expect(createdMarkers[0].title).not.toContain('NaN');
    expect(createdMarkers[1].title).not.toContain('NaN');
    expect(createdPolylines).toHaveLength(0);
  });
});
