import Constants from 'expo-constants';
import { Platform } from 'react-native';

/**
 * Android's map view crashes the app when the build has no Google Maps key, so screens show a
 * placeholder instead. app.config.js records whether this build was given one.
 */
export const mapsUnavailable =
  Platform?.OS === 'android' && Constants.expoConfig?.extra?.hasAndroidMapsKey === false;
