import { useEffect, useRef, useState } from 'react';
import { MAPS_KEY, loadMaps } from '@/lib/googleMaps';
import type { ActiveDeliverySummary } from '@/types/dispatch';
import type { RiderSummary } from '@/types/riders';

interface Props {
  deliveries: ActiveDeliverySummary[];
  /** Online riders waiting for work (shown in grey). */
  idleRiders: RiderSummary[];
  selectedId: string | null;
  onSelect: (delivery: ActiveDeliverySummary) => void;
}

type LatLng = { lat: number; lng: number };

const COLORS = {
  kitchen: '#24533F',
  customer: '#2563EB',
  rider: '#D97706',
  staleRider: '#9CA3AF',
  idleRider: '#6B7280',
};

const valid = (lat?: number | null, lng?: number | null): LatLng | null =>
  typeof lat === 'number' &&
  typeof lng === 'number' &&
  Number.isFinite(lat) &&
  Number.isFinite(lng) &&
  lat >= -90 &&
  lat <= 90 &&
  lng >= -180 &&
  lng <= 180 &&
  (lat !== 0 || lng !== 0)
    ? { lat, lng }
    : null;

const deliveryKey = (d: ActiveDeliverySummary): string => d.id || d.deliveryId || d.orderId;

const isLocationFresh = (loc: ActiveDeliverySummary['location']): boolean =>
  Boolean(loc && (loc.freshness === 'fresh' || loc.isFresh === true));

const formatGpsAge = (ageSeconds?: number | null): string => {
  if (typeof ageSeconds !== 'number' || !Number.isFinite(ageSeconds) || ageSeconds < 0) {
    return 'GPS age unknown';
  }
  const mins = Math.round(ageSeconds / 60);
  return mins === 0 ? 'GPS <1 min ago' : `GPS ${mins} min ago`;
};

/**
 * Live dispatch map: kitchens (green K), customer drop-offs (blue C) and riders (orange R for
 * fresh GPS, grey when stale). The selected delivery gets a line from kitchen to customer.
 * Idle online riders are small grey dots, so the admin can see who is near an unassigned order.
 */
export function DispatchMap({ deliveries, idleRiders, selectedId, onSelect }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<any>(null);
  const overlays = useRef<any[]>([]);
  const info = useRef<any>(null);
  const fitted = useRef(false);
  const select = useRef(onSelect);
  select.current = onSelect;
  const [failed, setFailed] = useState(!MAPS_KEY);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!MAPS_KEY || map.current) return;
    let cancelled = false;
    loadMaps(MAPS_KEY)
      .then((maps) => {
        if (cancelled || !host.current) return;
        map.current = new maps.Map(host.current, {
          center: { lat: 28.6139, lng: 77.209 },
          zoom: 12,
          mapTypeControl: false,
          streetViewControl: false,
          fullscreenControl: true,
        });
        info.current = new maps.InfoWindow();
        setReady(true);
      })
      .catch(() => setFailed(true));
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const maps = window.google?.maps;
    if (!ready || !maps || !map.current) return;
    overlays.current.forEach((o) => o.setMap(null));
    overlays.current = [];
    const bounds = new maps.LatLngBounds();
    let points = 0;

    const marker = (position: LatLng, color: string, label: string, title: string, scale = 11, onClick?: () => void) => {
      const m = new maps.Marker({
        map: map.current,
        position,
        title,
        label: label ? { text: label, color: '#FFFFFF', fontSize: '11px', fontWeight: '700' } : undefined,
        icon: { path: maps.SymbolPath.CIRCLE, scale, fillColor: color, fillOpacity: 1, strokeColor: '#FFFFFF', strokeWeight: 2 },
      });
      m.addListener('click', () => {
        info.current?.setContent(`<div style="font:13px system-ui;max-width:220px">${title.replace(/</g, '&lt;')}</div>`);
        info.current?.open({ map: map.current, anchor: m });
        onClick?.();
      });
      overlays.current.push(m);
      bounds.extend(position);
      points += 1;
    };

    for (const d of deliveries) {
      const id = deliveryKey(d);
      const selected = Boolean(selectedId) && id === selectedId;
      const pick = () => select.current(d);
      const kitchen = valid(d.restaurantLocation?.latitude, d.restaurantLocation?.longitude);
      const customer = valid(d.customerLocation?.latitude, d.customerLocation?.longitude);
      const rider = valid(d.location?.latitude, d.location?.longitude);
      const scale = selected ? 14 : 10;
      if (kitchen) marker(kitchen, COLORS.kitchen, 'K', `#${d.orderNumber} · Pickup: ${d.restaurant?.outletName || d.restaurant?.name || ''}`, scale, pick);
      if (customer) marker(customer, COLORS.customer, 'C', `#${d.orderNumber} · Dropoff${d.customerLocation?.address ? `: ${d.customerLocation.address}` : ''}`, scale, pick);
      if (rider) {
        const fresh = isLocationFresh(d.location);
        const ageSecs = d.location?.ageSeconds ?? d.location?.locationAgeSeconds ?? null;
        const riderDisplay = d.rider?.fullName || d.rider?.name || 'Rider';
        marker(rider, fresh ? COLORS.rider : COLORS.staleRider, 'R',
          `#${d.orderNumber} · Rider ${riderDisplay}${fresh ? '' : ` · last ${formatGpsAge(ageSecs)}`}`, scale, pick);
      }
      if (selected && kitchen && customer) {
        const path = rider && d.pickedUpAt ? [kitchen, rider, customer] : [kitchen, customer];
        overlays.current.push(new maps.Polyline({
          map: map.current,
          path,
          strokeColor: COLORS.kitchen,
          strokeOpacity: 0,
          strokeWeight: 3,
          icons: [{
            icon: {
              path: 'M 0,-1 0,1',
              strokeOpacity: 0.85,
              strokeColor: COLORS.kitchen,
              scale: 3,
            },
            offset: '0',
            repeat: '12px',
          }],
        }));
      }
    }

    for (const r of idleRiders) {
      const loc = valid(r.lastLocation?.latitude, r.lastLocation?.longitude);
      if (!loc) continue;
      marker(loc, COLORS.idleRider, '', `Available rider: ${r.fullName ?? r.user?.phone ?? r.id} · ${formatGpsAge(r.lastLocation?.ageSeconds)}`, 6);
    }

    // Fit to everything once; afterwards keep the admin's zoom/pan while data refreshes.
    if (points > 0 && !fitted.current) {
      fitted.current = true;
      if (points === 1) {
        map.current.setCenter(bounds.getCenter());
        map.current.setZoom(14);
      } else {
        map.current.fitBounds(bounds, 48);
      }
    }
  }, [ready, deliveries, idleRiders, selectedId]);

  // Zoom to the delivery picked from the list.
  useEffect(() => {
    const maps = window.google?.maps;
    if (!ready || !maps || !map.current || !selectedId) return;
    const d = deliveries.find((x) => deliveryKey(x) === selectedId);
    if (!d) return;
    const pts = [
      valid(d.restaurantLocation?.latitude, d.restaurantLocation?.longitude),
      valid(d.customerLocation?.latitude, d.customerLocation?.longitude),
      valid(d.location?.latitude, d.location?.longitude),
    ].filter(Boolean) as LatLng[];
    if (pts.length === 0) return;
    const b = new maps.LatLngBounds();
    pts.forEach((p) => b.extend(p));
    if (pts.length === 1) {
      map.current.setCenter(pts[0]);
      map.current.setZoom(15);
    } else {
      map.current.fitBounds(b, 64);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, selectedId]);

  if (failed) {
    return (
      <div className="admin-panel p-6 text-sm text-[#5F6E66]">
        {MAPS_KEY ? 'The map did not load. The delivery list still works; ask the developer to check the Google Maps key.' : 'The live map is off because no Google Maps key is set. The delivery list still works.'}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div ref={host} className="h-[380px] w-full overflow-hidden rounded-2xl border border-[#E0E9E2] bg-[#F5F8F5]" aria-label="Live dispatch map" role="region" />
      <div className="flex flex-wrap gap-4 text-xs text-slate-600">
        <Legend color={COLORS.kitchen} label="K · Kitchen" />
        <Legend color={COLORS.customer} label="C · Customer" />
        <Legend color={COLORS.rider} label="R · Rider (live GPS)" />
        <Legend color={COLORS.staleRider} label="R · Rider (GPS stale)" />
        <Legend color={COLORS.idleRider} label="Available rider" />
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block w-4 border-t-2 border-dashed border-[#24533F]" />
          Selected straight-line path (not road route)
        </span>
      </div>
    </div>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="inline-block h-3 w-3 rounded-full" style={{ backgroundColor: color }} />
      {label}
    </span>
  );
}
