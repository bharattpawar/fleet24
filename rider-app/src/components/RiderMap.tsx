import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing } from '../theme/tokens';
import { RiderLocationUpdate } from '../api/riderApi';
import { GpsStatus } from '../services/locationService';
import { appStyles } from '../theme/appStyles';
import { Coordinate, toCoordinate } from '../utils/address';
import { GOOGLE_MAPS_BROWSER_KEY, loadGoogleMaps } from '../utils/googleMapsWeb';

export interface RiderMapProps {
  riderLocation?: RiderLocationUpdate | null;
  outletLocation?: { latitude: number; longitude: number; name?: string } | null;
  customerLocation?: {
    latitude?: number;
    longitude?: number;
    address?: string;
    addressLine1?: string;
    street?: string;
  } | null;
  deliveryStatus?: string;
  isOnline: boolean;
  isMockMode?: boolean;
  gpsStatus?: GpsStatus;
  onRequestPermission?: () => void;
  onRecenter?: () => void;
  onExpand?: () => void;
  isExpanded?: boolean;
  onCloseExpanded?: () => void;
  height?: number;
  /** Room taken by something drawn over the lower edge; the map's own buttons move above it. */
  bottomInset?: number;
}

const toLatLng = (p: Coordinate) => ({ lat: p.latitude, lng: p.longitude });

/**
 * Web Rider Map (Google Maps JavaScript API).
 * Native platforms use RiderMap.native.tsx via Metro resolution.
 */
export const RiderMap: React.FC<RiderMapProps> = ({
  riderLocation,
  outletLocation,
  customerLocation,
  deliveryStatus,
  isOnline,
  isMockMode = false,
  gpsStatus = 'initializing',
  onRequestPermission,
  onRecenter,
  onExpand,
  isExpanded = false,
  onCloseExpanded,
  height = 300,
  bottomInset = 0,
}) => {
  const hostRef = useRef<any>(null);
  const mapRef = useRef<any>(null);
  const overlays = useRef<{ rider?: any; pickup?: any; dropoff?: any; route?: any }>({});
  const [failed, setFailed] = useState(!GOOGLE_MAPS_BROWSER_KEY);
  const [ready, setReady] = useState(false);

  const rider = useMemo(
    () => toCoordinate(riderLocation?.latitude, riderLocation?.longitude),
    [riderLocation?.latitude, riderLocation?.longitude],
  );
  const pickup = useMemo(
    () => toCoordinate(outletLocation?.latitude, outletLocation?.longitude),
    [outletLocation?.latitude, outletLocation?.longitude],
  );
  const dropoff = useMemo(
    () => toCoordinate(customerLocation?.latitude, customerLocation?.longitude),
    [customerLocation?.latitude, customerLocation?.longitude],
  );
  const points = useMemo(
    () => [rider, pickup, dropoff].filter((p): p is Coordinate => p !== null),
    [rider, pickup, dropoff],
  );

  const hasCoordinates = rider !== null;
  const gpsActive = !isMockMode && hasCoordinates && gpsStatus === 'active';
  const permissionRequired = gpsStatus === 'permission_denied' || gpsStatus === 'services_disabled';
  const gpsLabels: Record<GpsStatus, string> = {
    initializing: 'Finding location',
    requesting_permission: 'Checking permission',
    permission_denied: 'Location permission required',
    services_disabled: 'Location services off',
    acquiring: 'Finding location',
    active: hasCoordinates ? 'GPS active' : 'Finding location',
    stale: 'GPS signal stale',
    error: 'GPS unavailable',
  };
  const gpsBadgeLabel = isMockMode ? 'Simulated location' : gpsLabels[gpsStatus];
  const gpsDotColor = gpsActive
    ? colors.online
    : permissionRequired || gpsStatus === 'error'
      ? colors.error
      : colors.warning;

  const fit = () => {
    const maps = window.google?.maps;
    if (!maps || !mapRef.current || points.length === 0) return;
    if (points.length === 1) {
      mapRef.current.setCenter(toLatLng(points[0]));
      mapRef.current.setZoom(15);
      return;
    }
    const bounds = new maps.LatLngBounds();
    points.forEach((p) => bounds.extend(toLatLng(p)));
    mapRef.current.fitBounds(bounds, 52);
  };

  useEffect(() => {
    if (!GOOGLE_MAPS_BROWSER_KEY || points.length === 0 || mapRef.current) return;
    let cancelled = false;
    loadGoogleMaps(GOOGLE_MAPS_BROWSER_KEY)
      .then((maps) => {
        if (cancelled || !hostRef.current) return;
        mapRef.current = new maps.Map(hostRef.current as unknown as HTMLElement, {
          center: toLatLng(points[0]),
          zoom: 14,
          disableDefaultUI: true,
          zoomControl: true,
          gestureHandling: 'cooperative',
          clickableIcons: false,
        });
        setReady(true);
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [points.length > 0]);

  useEffect(() => {
    const maps = window.google?.maps;
    if (!ready || !maps || !mapRef.current) return;

    const syncMarker = (
      key: 'rider' | 'pickup' | 'dropoff',
      point: Coordinate | null,
      options: Record<string, unknown>,
    ) => {
      const existing = overlays.current[key];
      if (!point) {
        existing?.setMap(null);
        overlays.current[key] = undefined;
        return;
      }
      if (existing) {
        existing.setPosition(toLatLng(point));
        existing.setOptions(options);
      } else {
        overlays.current[key] = new maps.Marker({
          map: mapRef.current,
          position: toLatLng(point),
          ...options,
        });
      }
    };

    syncMarker('rider', rider, {
      title: isMockMode ? 'Simulated rider' : 'Your location',
      zIndex: 10,
      icon: {
        path: maps.SymbolPath.CIRCLE,
        scale: 9,
        fillColor: gpsActive ? '#24533F' : isOnline ? '#D97706' : '#8A928C',
        fillOpacity: 1,
        strokeColor: '#FFFFFF',
        strokeWeight: 3,
      },
    });
    syncMarker('pickup', pickup, {
      title: outletLocation?.name || 'Restaurant pickup',
      label: { text: 'P', color: '#FFFFFF', fontWeight: '700', fontSize: '11px' },
    });
    syncMarker('dropoff', dropoff, {
      title: customerLocation?.address || customerLocation?.addressLine1 || 'Customer dropoff',
      label: { text: 'D', color: '#FFFFFF', fontWeight: '700', fontSize: '11px' },
    });

    overlays.current.route?.setMap(null);
    overlays.current.route = undefined;
    if (pickup && dropoff) {
      overlays.current.route = new maps.Polyline({
        map: mapRef.current,
        path: [toLatLng(pickup), toLatLng(dropoff)],
        strokeColor: '#24533F',
        strokeOpacity: 0,
        strokeWeight: 3,
        icons: [
          {
            icon: {
              path: 'M 0,-1 0,1',
              strokeOpacity: 0.8,
              strokeColor: '#24533F',
              scale: 3,
            },
            offset: '0',
            repeat: '12px',
          },
        ],
      });
    }
  }, [
    ready,
    rider,
    pickup,
    dropoff,
    gpsActive,
    isOnline,
    isMockMode,
    outletLocation?.name,
    customerLocation?.address,
    customerLocation?.addressLine1,
  ]);

  const pointKey = `${!!rider}:${pickup?.latitude}:${pickup?.longitude}:${dropoff?.latitude}:${dropoff?.longitude}`;
  useEffect(() => {
    if (ready) fit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, pointKey, deliveryStatus]);

  return (
    <View style={[styles.container, isExpanded ? styles.containerExpanded : { height }]}>
      {points.length > 0 && !failed ? (
        <View
          ref={hostRef}
          style={StyleSheet.absoluteFill}
          accessibilityLabel="Live rider, restaurant pickup and customer dropoff map"
        />
      ) : (
        <View style={styles.emptyState}>
          <Ionicons name="map-outline" size={30} color={colors.primary} />
          <Text style={styles.emptyTitle}>
            {points.length === 0 ? 'Waiting for a GPS location' : 'Web map unavailable'}
          </Text>
          {points.length > 0 && (
            <Text style={styles.emptySubtitle}>
              {GOOGLE_MAPS_BROWSER_KEY
                ? 'Could not load Google Maps. Check the browser key restrictions.'
                : 'Set EXPO_PUBLIC_GOOGLE_MAPS_API_KEY to preview Google Maps on web, or use Navigate for directions.'}
            </Text>
          )}
        </View>
      )}

      <View pointerEvents="none" style={styles.gpsBadge}>
        <View style={[styles.gpsDot, { backgroundColor: gpsDotColor }]} />
        <Text style={styles.gpsText} numberOfLines={1}>
          {gpsBadgeLabel}
        </Text>
      </View>

      {isExpanded ? (
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Close map"
          style={styles.topRightBtn}
          activeOpacity={0.8}
          onPress={onCloseExpanded}
        >
          <Ionicons name="close" size={22} color={colors.textPrimary} />
        </TouchableOpacity>
      ) : onExpand ? (
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Expand map"
          style={styles.topRightBtn}
          activeOpacity={0.8}
          onPress={onExpand}
        >
          <Ionicons name="expand-outline" size={18} color={colors.primaryDark} />
        </TouchableOpacity>
      ) : null}

      {pickup && dropoff && !failed && (
        <View pointerEvents="none" style={[styles.routeNoteBadge, { bottom: 12 + bottomInset }]}>
          <Ionicons name="navigate-circle" size={14} color={colors.primary} />
          <Text style={styles.routeNoteText}>Straight-line path · use Navigate for road route</Text>
        </View>
      )}

      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel="Recenter map"
        style={[styles.recenterButton, { bottom: 12 + bottomInset }]}
        activeOpacity={0.8}
        onPress={() => {
          fit();
          onRecenter?.();
        }}
      >
        <Ionicons name={hasCoordinates ? 'locate' : 'refresh'} size={22} color={colors.primaryDark} />
      </TouchableOpacity>

      {permissionRequired && onRequestPermission && (
        <TouchableOpacity
          accessibilityRole="button"
          style={[styles.permissionBadge, { bottom: 12 + bottomInset }]}
          onPress={onRequestPermission}
        >
          <Text style={styles.gpsText}>Location settings</Text>
        </TouchableOpacity>
      )}
    </View>
  );
};

const styles = appStyles({
  container: {
    width: '100%',
    backgroundColor: '#EDF2E7',
    borderRadius: 20,
    position: 'relative',
    overflow: 'hidden',
  },
  containerExpanded: {
    flex: 1,
    width: '100%',
    height: '100%',
  },
  emptyState: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    gap: 8,
  },
  emptyTitle: {
    color: '#24533F',
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
  },
  emptySubtitle: {
    color: colors.textSecondary,
    fontSize: 11,
    textAlign: 'center',
    maxWidth: 300,
    lineHeight: 16,
  },
  gpsBadge: {
    position: 'absolute',
    top: 12,
    left: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  gpsDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  gpsText: {
    color: '#24533F',
    fontSize: 12,
    fontWeight: '600',
  },
  topRightBtn: {
    position: 'absolute',
    top: 12,
    right: 12,
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    padding: 10,
  },
  routeNoteBadge: {
    position: 'absolute',
    bottom: 12,
    left: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  routeNoteText: {
    color: '#24533F',
    fontSize: 11,
    fontWeight: '600',
  },
  permissionBadge: {
    position: 'absolute',
    bottom: 12,
    left: 12,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  recenterButton: {
    position: 'absolute',
    bottom: 12,
    right: 12,
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    padding: 11,
  },
});
