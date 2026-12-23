/** Quiet light map, so the route, the pins and the rider stand out. */
export const LIGHT_MAP_STYLE = [
  { elementType: 'geometry', stylers: [{ color: '#EBEDEF' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#7C868C' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#F7F8F9' }] },
  { featureType: 'poi', stylers: [{ visibility: 'off' }] },
  { featureType: 'poi.park', elementType: 'geometry', stylers: [{ visibility: 'on' }, { color: '#DDE9DC' }] },
  { featureType: 'transit', elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#FFFFFF' }] },
  { featureType: 'road', elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#C6DFEE' }] },
];

export const ROUTE_COLOR = '#2368E8';
export const PIN_COLOR = '#17211B';
