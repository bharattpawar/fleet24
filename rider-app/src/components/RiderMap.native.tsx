import React, { useEffect, useRef } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Platform } from 'react-native';
import MapView, { Marker, PROVIDER_GOOGLE } from 'react-native-maps';
import { Ionicons } from '@expo/vector-icons';
import type { RiderMapProps } from './RiderMap';
import { toCoordinate } from '../utils/address';
import { appStyles } from '../theme/appStyles';
import { mapsUnavailable } from '../utils/mapsAvailability';

/** Native map markers always use actual delivery/device coordinates, never schematic positions. */
export function RiderMap({ riderLocation, outletLocation, customerLocation, deliveryStatus,
  isMockMode = false, gpsStatus = 'initializing', onRecenter, onRequestPermission,
  onExpand, isExpanded, onCloseExpanded, height = 300, bottomInset = 0 }: RiderMapProps) {
  const map = useRef<MapView>(null);
  const ready = useRef(false);
  const rider = toCoordinate(riderLocation?.latitude, riderLocation?.longitude);
  const pickup = toCoordinate(outletLocation?.latitude, outletLocation?.longitude);
  const dropoff = toCoordinate(customerLocation?.latitude, customerLocation?.longitude);
  const points = [rider, pickup, dropoff].filter(point => point !== null);
  const fit = () => {
    if (!ready.current || !points.length) return;
    if (points.length === 1) map.current?.animateToRegion({ ...points[0], latitudeDelta: 0.012, longitudeDelta: 0.012 }, 350);
    else map.current?.fitToCoordinates(points, { edgePadding: { top: 65, bottom: 60, left: 45, right: 45 }, animated: true });
  };
  // Reframe on delivery/marker availability changes; GPS ticks do not override a rider's map gestures.
  const pointKeys = `${!!rider}:${pickup?.latitude}:${pickup?.longitude}:${dropoff?.latitude}:${dropoff?.longitude}`;
  useEffect(() => { fit(); }, [pointKeys, deliveryStatus]);
  const labels = { initializing: 'Finding location', requesting_permission: 'Checking permission',
    permission_denied: 'Location permission required', services_disabled: 'Location services off',
    acquiring: 'Finding location', active: rider ? 'GPS active' : 'Finding location',
    stale: 'GPS signal stale', error: 'GPS unavailable' };
  const permissionRequired = gpsStatus === 'permission_denied' || gpsStatus === 'services_disabled';
  return <View style={[styles.wrap, isExpanded ? { flex: 1 } : { height }]}>
    {points.length && !mapsUnavailable ? <MapView ref={map} style={StyleSheet.absoluteFill}
      provider={Platform.OS === 'android' ? PROVIDER_GOOGLE : undefined}
      initialRegion={{ ...points[0], latitudeDelta: 0.02, longitudeDelta: 0.02 }}
      onMapReady={() => { ready.current = true; fit(); }} toolbarEnabled={false}
      accessibilityLabel="Live rider, restaurant pickup and customer dropoff map">
      {rider && <Marker identifier="rider" coordinate={rider} title={isMockMode ? 'Simulated rider' : 'Your location'} pinColor={gpsStatus === 'active' ? '#24533F' : '#9A6C26'} />}
      {pickup && <Marker identifier="pickup" coordinate={pickup} title={outletLocation?.name || 'Restaurant pickup'} pinColor="orange" />}
      {dropoff && <Marker identifier="dropoff" coordinate={dropoff} title="Customer dropoff" pinColor="blue" />}
    </MapView> : <View style={styles.empty}><Ionicons name="map-outline" size={32} color="#24533F" /><Text style={styles.text}>{mapsUnavailable ? 'Map not available in this build' : 'Waiting for a GPS location'}</Text></View>}
    <View pointerEvents="none" style={[styles.badge, { top: 12, left: 12 }]}><Text style={styles.text}>{isMockMode ? 'Simulated location' : labels[gpsStatus]}</Text></View>
    <TouchableOpacity accessibilityRole="button" accessibilityLabel="Recenter map" style={[styles.button, { bottom: 12 + bottomInset, right: 12 }]}
      onPress={() => { fit(); onRecenter?.(); }}><Ionicons name="locate" size={23} color="#24533F" /></TouchableOpacity>
    {(onExpand || isExpanded) && <TouchableOpacity accessibilityRole="button" accessibilityLabel={isExpanded ? 'Close map' : 'Expand map'}
      style={[styles.button, { top: 12, right: 12 }]} onPress={isExpanded ? onCloseExpanded : onExpand}>
      <Ionicons name={isExpanded ? 'close' : 'expand-outline'} size={23} color="#24533F" /></TouchableOpacity>}
    {permissionRequired && onRequestPermission && <TouchableOpacity accessibilityRole="button" style={[styles.badge, { bottom: 12 + bottomInset, left: 12 }]} onPress={onRequestPermission}><Text style={styles.text}>Location settings</Text></TouchableOpacity>}
  </View>;
}

const styles = appStyles({
  wrap: { overflow: 'hidden', backgroundColor: '#EDF2E7', borderRadius: 20, position: 'relative' },
  empty: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 8 },
  badge: { position: 'absolute', backgroundColor: '#FFFFFF', borderRadius: 20, paddingHorizontal: 12, paddingVertical: 9 },
  text: { color: '#24533F', fontSize: 12, fontWeight: '600' },
  button: { position: 'absolute', backgroundColor: '#FFFFFF', borderRadius: 24, padding: 11 },
});
