(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

jest.mock('react-native', () => ({
  ...jest.requireActual('../../../test/animated-mock.js'),
  View: 'View',
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  StyleSheet: { create: (s: any) => s, absoluteFill: {} },
}));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('react-native-maps', () => {
  const React = require('react');
  const MapView = React.forwardRef(function MockMapView(props: any, ref: any) {
    React.useImperativeHandle(ref, () => ({ fitToCoordinates: jest.fn(), animateToRegion: jest.fn() }));
    return React.createElement('MapView', props, props.children);
  });
  return { __esModule: true, default: MapView, Marker: 'Marker', Polyline: 'Polyline' };
});

jest.mock('../../../assets/tracking/rider-top.png', () => 1);

import { TrackingMap } from './TrackingMap';
import { MOVE_MS } from '../../hooks/useRiderMotion';

const restaurant = { latitude: 28.4744, longitude: 77.504 };
const dropoff = { latitude: 28.4855, longitude: 77.5135 };
const rider = { latitude: 28.48, longitude: 77.509 };

const markerIds = (r: TestRenderer.ReactTestRenderer) =>
  r.root.findAllByType('Marker' as any).map((m) => m.props.identifier);
const textOf = (r: TestRenderer.ReactTestRenderer) =>
  r.root.findAllByType('Text' as any).map((t) => [].concat(t.props.children).join('')).join(' | ');

describe('TrackingMap', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('shows the restaurant, drop-off and the rider at their real GPS position', async () => {
    let r!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      r = TestRenderer.create(
        <TrackingMap restaurant={restaurant} dropoff={dropoff} rider={rider} restaurantName="Tasty Bites" deliveryStatus="picked_up" isStaleLocation={false} />,
      );
    });
    expect(markerIds(r)).toEqual(['restaurant', 'dropoff', 'rider']);
    const riderMarker = r.root.findByProps({ identifier: 'rider' });
    expect(riderMarker.props.coordinate).toEqual(rider);
    expect(r.root.findAllByType('Polyline' as any)).toHaveLength(0);
  });

  it('glides the rider marker when a new GPS point arrives', async () => {
    let r!: TestRenderer.ReactTestRenderer;
    const props = { restaurant, dropoff, restaurantName: 'Tasty Bites', deliveryStatus: 'picked_up', isStaleLocation: false };
    await act(async () => {
      r = TestRenderer.create(<TrackingMap {...props} rider={rider} />);
    });
    const moved = { latitude: 28.483, longitude: 77.511 };
    await act(async () => {
      r.update(<TrackingMap {...props} rider={moved} />);
    });
    const shown = () => r.root.findByProps({ identifier: 'rider' }).props.coordinate;
    await act(async () => { jest.advanceTimersByTime(MOVE_MS / 2); });
    expect(shown().latitude).toBeGreaterThan(rider.latitude);
    expect(shown().latitude).toBeLessThan(moved.latitude);
    await act(async () => { jest.advanceTimersByTime(MOVE_MS); });
    expect(shown()).toEqual(moved);
  });

  it('keeps the rider on the road, turns it, and shortens the line behind it', async () => {
    const route = {
      points: [{ latitude: 28.46, longitude: 77.49 }, { latitude: 28.47, longitude: 77.49 }, { latitude: 28.47, longitude: 77.5 }],
      cumulative: [0, 1113.2, 2091.7],
      durationSeconds: 600,
    };
    const props = { restaurant: route.points[0], dropoff: route.points[2], route, restaurantName: 'Tasty Bites', deliveryStatus: 'picked_up', isStaleLocation: false };
    let r!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      r = TestRenderer.create(<TrackingMap {...props} rider={{ latitude: 28.465, longitude: 77.4901 }} />);
    });
    const marker = () => r.root.findByProps({ identifier: 'rider' }).props;
    expect(marker().coordinate.longitude).toBeCloseTo(77.49, 6);
    expect(marker().rotation).toBeCloseTo(0);
    expect(r.root.findByType('Polyline' as any).props.coordinates).toHaveLength(3);
    await act(async () => {
      r.update(<TrackingMap {...props} rider={{ latitude: 28.4699, longitude: 77.495 }} />);
    });
    await act(async () => { jest.advanceTimersByTime(MOVE_MS + 100); });
    expect(marker().rotation).toBeCloseTo(90);
    expect(r.root.findByType('Polyline' as any).props.coordinates).toHaveLength(2);
  });

  it('waits for the rider without a rider marker', async () => {
    let r!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      r = TestRenderer.create(
        <TrackingMap restaurant={restaurant} dropoff={dropoff} rider={null} restaurantName="Tasty Bites" deliveryStatus="assigned" isStaleLocation={false} />,
      );
    });
    expect(markerIds(r)).toEqual(['restaurant', 'dropoff']);
  });

  it('shows a message instead of a map when there are no coordinates at all', async () => {
    let r!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      r = TestRenderer.create(
        <TrackingMap restaurant={null} dropoff={null} rider={null} restaurantName="Tasty Bites" deliveryStatus="assigned" isStaleLocation={false} />,
      );
    });
    expect(r.root.findAllByType('MapView' as any)).toHaveLength(0);
    expect(textOf(r)).toContain('Map will appear once the order has a location.');
  });
});
