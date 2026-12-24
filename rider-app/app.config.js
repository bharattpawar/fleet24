const fs = require('node:fs');
const path = require('node:path');

// Push notifications need the Firebase file. It stays out of git: on this computer it lies next to
// this file, and EAS builds get it from the GOOGLE_SERVICES_JSON file variable.
function googleServices() {
  const file = process.env.GOOGLE_SERVICES_JSON || path.join(__dirname, 'google-services.json');
  return fs.existsSync(file) ? { googleServicesFile: file } : {};
}

// A production binary must never point at a laptop or emulator backend.
module.exports = ({ config }) => {
  if (process.env.EAS_BUILD_PROFILE === 'production') {
    const url = (process.env.EXPO_PUBLIC_API_URL || '').trim();
    if (!/^https:\/\//i.test(url) || /localhost|127\.0\.0\.1|10\.0\.2\.2/i.test(url)) {
      throw new Error('EXPO_PUBLIC_API_URL must be the https production API. Set it in the EAS environment.');
    }
    const socketUrl = (process.env.EXPO_PUBLIC_SOCKET_URL || '').trim();
    if (socketUrl && (!/^https:\/\//i.test(socketUrl) || /localhost|127\.0\.0\.1|10\.0\.2\.2/i.test(socketUrl))) {
      throw new Error('EXPO_PUBLIC_SOCKET_URL must be an https production origin when set.');
    }
    if (!process.env.GOOGLE_MAPS_ANDROID_API_KEY?.trim()) {
      throw new Error('GOOGLE_MAPS_ANDROID_API_KEY is required for the production rider map.');
    }
  }
  const extra = { ...config.extra, hasAndroidMapsKey: Boolean(process.env.GOOGLE_MAPS_ANDROID_API_KEY?.trim()) };
  return { ...config, android: { ...config.android, ...googleServices() }, extra, plugins: [
    ...(config.plugins || []),
    ['react-native-maps', { androidGoogleMapsApiKey: process.env.GOOGLE_MAPS_ANDROID_API_KEY }],
    // R8 otherwise strips the Room database that WorkManager (used by background tasks) creates by
    // reflection, and the release app crashes before it can start.
    ['expo-build-properties', { android: { extraProguardRules: '-keep class * extends androidx.room.RoomDatabase { <init>(); }' } }],
  ] };
};
