import { appStyles } from '../../theme/appStyles';
import React, { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, View, ViewStyle } from 'react-native';
import MapView, { Region } from 'react-native-maps';
import { MovingPin, movePin } from './MovingPin';
import { colors } from '../../theme/tokens';
import { mapsUnavailable } from '../../utils/mapsAvailability';

export interface MapPinViewProps {
  latitude: number;
  longitude: number;
  /** Bumped by the parent whenever it wants the map to jump to latitude/longitude (search result, GPS). */
  recenterKey: number;
  onMoveStart: () => void;
  onMoveEnd: (latitude: number, longitude: number) => void;
  style?: ViewStyle;
}

const DELTA = 0.004; // ~400 m across: street level

/** Native map (Apple Maps on iOS, Google Maps on Android) with a fixed centre pin. */
export function MapPinView({ latitude, longitude, recenterKey, onMoveStart, onMoveEnd, style }: MapPinViewProps) {
  const mapRef = useRef<MapView>(null);
  const [lift] = useState(() => new Animated.Value(0));
  const programmatic = useRef(false);

  useEffect(() => {
    programmatic.current = true;
    mapRef.current?.animateToRegion(
      { latitude, longitude, latitudeDelta: DELTA, longitudeDelta: DELTA },
      350,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recenterKey]);

  return (
    <View style={[styles.wrap, style]}>
      {mapsUnavailable ? <Text style={styles.unavailable}>Map not available in this build. Search for your address above.</Text> : <MapView
        ref={mapRef}
        style={StyleSheet.absoluteFill}
        initialRegion={{ latitude, longitude, latitudeDelta: DELTA, longitudeDelta: DELTA }}
        showsUserLocation
        showsMyLocationButton={false}
        toolbarEnabled={false}
        rotateEnabled={false}
        pitchEnabled={false}
        onPanDrag={() => {
          if (!programmatic.current) {
            movePin(lift, true);
            onMoveStart();
          }
        }}
        onRegionChangeComplete={(region: Region) => {
          programmatic.current = false;
          movePin(lift, false);
          onMoveEnd(region.latitude, region.longitude);
        }}
        accessibilityLabel="Map. Drag to place the pin on your exact delivery spot."
      />}
      {!mapsUnavailable && <MovingPin lift={lift} />}
    </View>
  );
}

const styles = appStyles({
  wrap: { overflow: 'hidden', backgroundColor: colors.skeleton },
  unavailable: { padding: 24, textAlign: 'center', color: colors.primary, fontSize: 14, lineHeight: 20 },
});
