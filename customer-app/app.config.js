const fs = require('node:fs');
const path = require('node:path');

// Push notifications need the Firebase file. It stays out of git: on this computer it lies next to
// this file, and EAS builds get it from the GOOGLE_SERVICES_JSON file variable.
function googleServices() {
  const file = process.env.GOOGLE_SERVICES_JSON || path.join(__dirname, 'google-services.json');
  return fs.existsSync(file) ? { googleServicesFile: file } : {};
}

// Extends app.json with values that must come from the environment at build time.
// Android Google Maps (react-native-maps) needs an Android-restricted Maps SDK key baked into
// the native binary (GOOGLE_MAPS_ANDROID_API_KEY), kept strictly separate from the web browser
// key (EXPO_PUBLIC_GOOGLE_MAPS_API_KEY) and backend server keys.
// Production builds must call the real backend and fail fast if required build-time keys are missing.
function readBuildEnv(key) {
  return (process.env[key] || '').trim();
}

function assertProductionHttpsUrl(value, varName) {
  const url = (value || '').trim();
  if (!/^https:\/\//i.test(url) || /localhost|127\.0\.0\.1|10\.0\.2\.2/i.test(url)) {
    throw new Error(
      `${varName} must be the https production URL (e.g. https://api.yourdomain.com) ` +
        'for production builds. Set it in eas.json build.production.env or as an EAS environment variable.',
    );
  }
}

function assertProductionBuildConfig() {
  if (readBuildEnv('EAS_BUILD_PROFILE') !== 'production') return;
  const usesGoogleLogin = readBuildEnv('EAS_BUILD_PLATFORM') !== 'ios';
  assertProductionHttpsUrl(readBuildEnv('EXPO_PUBLIC_API_URL'), 'EXPO_PUBLIC_API_URL');
  const socketUrl = readBuildEnv('EXPO_PUBLIC_SOCKET_URL');
  if (socketUrl) {
    assertProductionHttpsUrl(socketUrl, 'EXPO_PUBLIC_SOCKET_URL');
  }
  if (usesGoogleLogin && !readBuildEnv('GOOGLE_MAPS_ANDROID_API_KEY')) {
    throw new Error(
      'GOOGLE_MAPS_ANDROID_API_KEY is required for production Android customer maps. ' +
        'Set an Android-restricted Maps SDK key (package com.fleet24.customer + signing SHA-1) in the EAS environment.',
    );
  }
  const webClientId = readBuildEnv('EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID');
  if (usesGoogleLogin && (!webClientId || !webClientId.endsWith('.apps.googleusercontent.com'))) {
    throw new Error(
      'EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID must be a valid *.apps.googleusercontent.com client ID for production builds.',
    );
  }
  for (const optionalClientVar of [
    'EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID',
    'EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID',
  ]) {
    const val = readBuildEnv(optionalClientVar);
    if (val && !val.endsWith('.apps.googleusercontent.com')) {
      throw new Error(`${optionalClientVar} must end with .apps.googleusercontent.com when configured.`);
    }
  }
  if (readBuildEnv('EXPO_PUBLIC_DEV_AUTH_BYPASS') === 'true') {
    throw new Error('EXPO_PUBLIC_DEV_AUTH_BYPASS must not be enabled in production builds.');
  }
}

module.exports = ({ config }) => {
  assertProductionBuildConfig();
  const androidMapsKey = readBuildEnv('GOOGLE_MAPS_ANDROID_API_KEY') || undefined;
  const iosClientId = readBuildEnv('EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID') || undefined;
  const webClientId = readBuildEnv('EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID') || undefined;
  const androidClientId = readBuildEnv('EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID') || undefined;
  return {
    ...config,
    plugins: [
      ...(config.plugins || []),
      ...(readBuildEnv('FLEET24_PREVIEW_LAN') === '1'
        ? [['expo-build-properties', { android: {
            usesCleartextTraffic: true,
            // Keep the preview diagnostic build unminified while validating native startup.
            enableMinifyInReleaseBuilds: false,
            enableShrinkResourcesInReleaseBuilds: false,
          } }]]
        : []),
      ...(iosClientId ? [
        ['@react-native-google-signin/google-signin', {
          iosUrlScheme: iosClientId.split('.').reverse().join('.'),
        }],
      ] : []),
    ],
    extra: {
      ...config.extra,
      googleWebClientId: webClientId,
      googleIosClientId: iosClientId,
      googleAndroidClientId: androidClientId,
      hasAndroidMapsKey: Boolean(androidMapsKey),
    },
    android: {
      ...config.android,
      ...googleServices(),
      config: {
        ...(config.android && config.android.config),
        ...(androidMapsKey ? { googleMaps: { apiKey: androidMapsKey } } : {}),
      },
    },
  };
};
