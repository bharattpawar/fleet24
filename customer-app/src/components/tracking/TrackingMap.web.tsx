import { appStyles } from '../../theme/appStyles';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../../theme/tokens';
import { GOOGLE_MAPS_BROWSER_KEY, loadGoogleMaps } from '../../utils/googleMapsWeb';
import { isAfterPickup, pointsToFit, trackingStatusLabel, type MapPoint } from '../../utils/trackingMap';
import { remainingRoute } from '../../utils/route';
import { useRiderMotion } from '../../hooks/useRiderMotion';
import { LIGHT_MAP_STYLE, PIN_COLOR, ROUTE_COLOR } from './mapStyle';
import type { TrackingMapProps } from './TrackingMap';

const toLatLng = (p: MapPoint) => ({ lat: p.latitude, lng: p.longitude });

const pinIcon = (maps: any) => ({
  path: maps.SymbolPath.CIRCLE,
  scale: 16,
  fillColor: PIN_COLOR,
  fillOpacity: 1,
  strokeColor: '#FFFFFF',
  strokeWeight: 2,
});

/** Web tracking map (Google Maps JavaScript API). Shows a plain card when the browser key is missing. */
export function TrackingMap({
  restaurant,
  dropoff,
  rider,
  route = null,
  restaurantName,
  pickupKind = 'restaurant',
  deliveryStatus,
  isStaleLocation,
  expanded = false,
  onToggleExpanded,
  style,
}: TrackingMapProps) {
  const hostRef = useRef<any>(null);
  const mapRef = useRef<any>(null);
  const markers = useRef<{ restaurant?: any; dropoff?: any; rider?: any }>({});
  const lineRef = useRef<any>(null);
  const phase = isAfterPickup(deliveryStatus);
  const position = useRiderMotion(rider, phase ? route : null);
  const [failed, setFailed] = useState(!GOOGLE_MAPS_BROWSER_KEY);
  const [ready, setReady] = useState(false);
  const fitPoints = useMemo(
    () => [...pointsToFit({ restaurant, dropoff, rider }, deliveryStatus), ...(route?.points ?? [])],
    [restaurant, dropoff, rider, route, deliveryStatus],
  );

  const fit = () => {
    const maps = window.google?.maps;
    if (!maps || !mapRef.current || fitPoints.length === 0) return;
    if (fitPoints.length === 1) {
      mapRef.current.setCenter(toLatLng(fitPoints[0]));
      mapRef.current.setZoom(15);
      return;
    }
    const bounds = new maps.LatLngBounds();
    fitPoints.forEach((p) => bounds.extend(toLatLng(p)));
    mapRef.current.fitBounds(bounds, 50);
  };

  useEffect(() => {
    if (!GOOGLE_MAPS_BROWSER_KEY || fitPoints.length === 0) return;
    let cancelled = false;
    loadGoogleMaps(GOOGLE_MAPS_BROWSER_KEY)
      .then((maps) => {
        if (cancelled || !hostRef.current) return;
        mapRef.current = new maps.Map(hostRef.current as unknown as HTMLElement, {
          center: toLatLng(fitPoints[0]),
          zoom: 14,
          disableDefaultUI: true,
          zoomControl: true,
          gestureHandling: 'cooperative',
          clickableIcons: false,
          styles: LIGHT_MAP_STYLE,
        });
        setReady(true);
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitPoints.length > 0]);

  // Keep the three markers in sync with the latest points.
  useEffect(() => {
    const maps = window.google?.maps;
    if (!ready || !maps || !mapRef.current) return;
    const sync = (key: 'restaurant' | 'dropoff' | 'rider', point: MapPoint | null, options: Record<string, unknown>) => {
      const existing = markers.current[key];
      if (!point) {
        existing?.setMap(null);
        markers.current[key] = undefined;
        return;
      }
      if (existing) {
        existing.setPosition(toLatLng(point));
        existing.setOptions(options);
      } else {
        markers.current[key] = new maps.Marker({ map: mapRef.current, position: toLatLng(point), ...options });
      }
    };
    sync('restaurant', restaurant, { title: restaurantName, icon: pinIcon(maps), label: { text: pickupKind === 'shop' ? 'S' : 'R', color: '#FFFFFF', fontWeight: '700' } });
    sync('dropoff', dropoff, { title: 'Your delivery location', icon: pinIcon(maps), label: { text: 'You', color: '#FFFFFF', fontWeight: '700', fontSize: '10px' } });
    sync('rider', position?.point ?? null, {
      title: 'Your rider',
      zIndex: 10,
      icon: {
        path: maps.SymbolPath.CIRCLE,
        scale: 9,
        fillColor: isStaleLocation ? colors.accent : colors.primary,
        fillOpacity: 1,
        strokeColor: '#FFFFFF',
        strokeWeight: 3,
      },
    });
  }, [ready, restaurant, dropoff, position, restaurantName, pickupKind, isStaleLocation]);

  useEffect(() => {
    const maps = window.google?.maps;
    if (!ready || !maps || !mapRef.current) return;
    lineRef.current ??= new maps.Polyline({ map: mapRef.current, strokeColor: ROUTE_COLOR, strokeWeight: 5 });
    const points = !route ? [] : phase && position?.along != null ? remainingRoute(route, position.along) : route.points;
    lineRef.current.setPath(points.map(toLatLng));
  }, [ready, route, phase, position?.along]);

  // Re-frame on pickup or when the rider first appears, not on every GPS tick.
  const hasRider = !!rider;
  const hasRoute = !!route;
  useEffect(() => {
    if (ready) fit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, phase, hasRider, hasRoute, expanded]);

  if (fitPoints.length === 0 || failed) {
    return (
      <View style={[styles.wrap, style, styles.empty]}>
        <Ionicons name="map-outline" size={28} color={colors.textMuted} />
        <Text style={styles.emptyText}>
          {fitPoints.length === 0
            ? 'Map will appear once the order has a location.'
            : `Map unavailable here. ${trackingStatusLabel(!!rider, isStaleLocation)}.`}
        </Text>
      </View>
    );
  }

  return (
    <View style={[styles.wrap, style]}>
      <View ref={hostRef} style={StyleSheet.absoluteFill} accessibilityLabel={`Map showing the ${pickupKind}, your delivery location and the rider`} />

      {onToggleExpanded && (
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={expanded ? 'Make map smaller' : 'Make map bigger'}
          style={[styles.mapButton, styles.expandBtn]}
          onPress={onToggleExpanded}
          activeOpacity={0.85}
        >
          <Ionicons name={expanded ? 'contract' : 'expand'} size={20} color={colors.textPrimary} />
        </TouchableOpacity>
      )}
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel="Recenter map"
        style={[styles.mapButton, styles.recenterBtn]}
        onPress={fit}
        activeOpacity={0.85}
      >
        <Ionicons name="locate" size={22} color={colors.primary} />
      </TouchableOpacity>
    </View>
  );
}

const styles = appStyles({
  wrap: {
    overflow: 'hidden',
    backgroundColor: '#EBEDEF',
  },
  empty: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    padding: 20,
  },
  emptyText: {
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  mapButton: {
    position: 'absolute',
    right: 14,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  expandBtn: { top: 14 },
  recenterBtn: { bottom: 14 },
});
