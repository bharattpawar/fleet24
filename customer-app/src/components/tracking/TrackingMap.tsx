import { appStyles } from '../../theme/appStyles';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, TouchableOpacity, View, type StyleProp, type ViewStyle } from 'react-native';
import MapView, { Marker, Polyline } from 'react-native-maps';
import { Ionicons } from '@expo/vector-icons';
import { colors, elevation } from '../../theme/tokens';
import { isAfterPickup, pointsToFit, regionForPoints, type MapPoint } from '../../utils/trackingMap';
import { projectOnRoute, remainingRoute, type Route } from '../../utils/route';
import { mapsUnavailable } from '../../utils/mapsAvailability';
import { usePresence } from '../../hooks/usePresence';
import { motion } from '../../theme/motion';
import { useRiderMotion } from '../../hooks/useRiderMotion';
import { LIGHT_MAP_STYLE, PIN_COLOR, ROUTE_COLOR } from './mapStyle';

export interface TrackingMapProps {
  restaurant: MapPoint | null;
  dropoff: MapPoint | null;
  rider: MapPoint | null;
  /** Road route to the customer; the map works without it. */
  route?: Route | null;
  restaurantName: string;
  /** What the pickup pin is. */
  pickupKind?: 'restaurant' | 'shop';
  deliveryStatus: string;
  isStaleLocation: boolean;
  expanded?: boolean;
  onToggleExpanded?: () => void;
  style?: StyleProp<ViewStyle>;
}

/** While the customer has not moved the map, it closes in on the rest of the trip this often. */
const REFRAME_MS = 15_000;

/**
 * Live tracking map: pickup pin, home pin, the road between them and the rider's real GPS position.
 * Google Maps on Android (needs the Maps SDK key in the build), Apple Maps on iOS.
 */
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
  const mapRef = useRef<MapView>(null);
  const isReady = useRef(false);
  const movedByCustomer = useRef(false);
  const framedAt = useRef(0);
  /** Which framing of the trip the customer moved away from; a new framing makes it out of date. */
  const [movedFrom, setMovedFrom] = useState<string | null>(null);
  const phase = isAfterPickup(deliveryStatus);
  // Before pickup the rider is on the way to the pickup point, not on the route to the customer.
  const position = useRiderMotion(rider, phase ? route : null);

  const fitPoints = useMemo(() => {
    const points = pointsToFit({ restaurant, dropoff, rider }, deliveryStatus);
    if (!route) return points;
    return [...points, ...(phase && rider ? remainingRoute(route, projectOnRoute(route, rider).along) : route.points)];
  }, [restaurant, dropoff, rider, route, deliveryStatus, phase]);
  // MapView only reads initialRegion on mount; later framing goes through fit().
  const initialRegion = useMemo(() => regionForPoints(fitPoints), [fitPoints]);

  const fit = (animated: boolean) => {
    if (!mapRef.current || !initialRegion) return;
    framedAt.current = Date.now();
    mapRef.current.animateToRegion(initialRegion, animated ? 500 : 0);
  };

  // Always re-frame when the trip changes: pickup, first rider position, route found, map resized.
  const hasRider = !!rider;
  const hasRoute = !!route;
  const framing = [phase, hasRider, hasRoute, expanded].join();
  useEffect(() => {
    movedByCustomer.current = false;
    if (isReady.current) fit(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, hasRider, hasRoute, expanded]);

  // Follow the rider slowly, but never pull the map away from a customer who moved it.
  useEffect(() => {
    if (isReady.current && !movedByCustomer.current && Date.now() - framedAt.current > REFRAME_MS) fit(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rider]);

  const along = position?.along ?? null;
  const line = useMemo(() => {
    if (!route) return null;
    if (!phase) return route.points;
    return along !== null ? remainingRoute(route, along) : route.points;
  }, [route, phase, along]);

  if (!initialRegion || mapsUnavailable) {
    return (
      <View style={[styles.wrap, style, styles.empty]}>
        <Ionicons name="map-outline" size={28} color={colors.textMuted} />
        <Text style={styles.emptyText}>{mapsUnavailable ? 'Map not available in this build.' : 'Map will appear once the order has a location.'}</Text>
      </View>
    );
  }

  return (
    <View style={[styles.wrap, style]}>
      <MapView
        ref={mapRef}
        style={StyleSheet.absoluteFill}
        initialRegion={initialRegion}
        onMapReady={() => {
          isReady.current = true;
          fit(false);
        }}
        onPanDrag={() => {
          movedByCustomer.current = true;
          setMovedFrom(framing);
        }}
        userInterfaceStyle="light"
        customMapStyle={LIGHT_MAP_STYLE}
        toolbarEnabled={false}
        rotateEnabled={false}
        pitchEnabled={false}
        accessibilityLabel={`Map showing the ${pickupKind}, your delivery location and the rider`}
      >
        {line && (
          <Polyline coordinates={line} strokeColor={ROUTE_COLOR} strokeWidth={5} lineCap="round" lineJoin="round" zIndex={1} />
        )}
        {restaurant && (
          <PinMarker
            identifier="restaurant"
            coordinate={restaurant}
            title={restaurantName}
            description="Pickup"
            icon={pickupKind === 'shop' ? 'basket' : 'restaurant'}
          />
        )}
        {dropoff && <PinMarker identifier="dropoff" coordinate={dropoff} title="Your delivery location" icon="home" />}
        {position && (
          <Marker
            identifier="rider"
            coordinate={position.point}
            title="Your rider"
            image={require('../../../assets/tracking/rider-top.png')}
            anchor={{ x: 0.5, y: 0.5 }}
            rotation={position.heading}
            flat
            opacity={isStaleLocation ? 0.55 : 1}
            zIndex={3}
          />
        )}
      </MapView>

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
      <RecenterButton
        visible={movedFrom === framing}
        onPress={() => {
          movedByCustomer.current = false;
          setMovedFrom(null);
          fit(true);
        }}
      />
    </View>
  );
}

/** Only offered once the customer has moved the map away from the trip. */
function RecenterButton({ visible, onPress }: { visible: boolean; onPress: () => void }) {
  const { mounted, progress } = usePresence(visible, { enter: motion.duration.micro, exit: motion.duration.micro });
  if (!mounted) return null;
  return (
    <Animated.View style={[styles.recenterBtn, { opacity: progress }]} pointerEvents={visible ? 'auto' : 'none'}>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel="Recenter map" style={[styles.mapButton, styles.recenterFace]} onPress={onPress} activeOpacity={0.85}>
        <Ionicons name="locate" size={20} color={colors.primary} />
        <Text style={styles.recenterText}>Recentre</Text>
      </TouchableOpacity>
    </Animated.View>
  );
}

interface PinMarkerProps {
  identifier: string;
  coordinate: MapPoint;
  title: string;
  description?: string;
  icon: keyof typeof Ionicons.glyphMap;
}

/**
 * Android draws custom markers as a snapshot: track view changes briefly so the icon renders,
 * then stop so the map stays smooth.
 */
function PinMarker({ icon, ...marker }: PinMarkerProps) {
  const [tracksViewChanges, setTracksViewChanges] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setTracksViewChanges(false), 800);
    return () => clearTimeout(timer);
  }, []);

  return (
    <Marker {...marker} anchor={{ x: 0.5, y: 1 }} tracksViewChanges={tracksViewChanges} zIndex={2}>
      <View style={styles.pin}>
        <View style={styles.pinHead}>
          <Ionicons name={icon} size={17} color="#FFFFFF" />
        </View>
        <View style={styles.pinTip} />
      </View>
    </Marker>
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
  pin: {
    width: 38,
    height: 46,
    alignItems: 'center',
  },
  pinHead: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: PIN_COLOR,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinTip: {
    width: 0,
    height: 0,
    marginTop: -2,
    borderLeftWidth: 6,
    borderRightWidth: 6,
    borderTopWidth: 10,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    borderTopColor: PIN_COLOR,
  },
  mapButton: {
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: elevation.floating,
  },
  expandBtn: { position: 'absolute', top: 14, right: 14, width: 44 },
  recenterBtn: { position: 'absolute', bottom: 14, right: 14 },
  recenterFace: { flexDirection: 'row', gap: 6, paddingHorizontal: 14 },
  recenterText: { fontSize: 14, lineHeight: 20, fontWeight: '700', color: colors.primary },
});
