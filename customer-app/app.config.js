// Extends app.json with values that must come from the environment at build time.
// Android Google Maps (react-native-maps) needs a Maps SDK key baked into the native build.
// Production builds must call the real backend. Without EXPO_PUBLIC_API_URL the app falls back to
// http://localhost:4000, which does not exist on a customer's phone, so fail the build instead.
function assertProductionApiUrl() {
  if (process.env.EAS_BUILD_PROFILE !== 'production') return;
  const url = (process.env.EXPO_PUBLIC_API_URL || '').trim();
  if (!/^https:\/\//i.test(url) || /localhost|127\.0\.0\.1|10\.0\.2\.2/i.test(url)) {
    throw new Error(
      'EXPO_PUBLIC_API_URL must be the https production API (e.g. https://api.yourdomain.com/api/v1) ' +
        'for production builds. Set it in eas.json build.production.env or as an EAS environment variable.',
    );
  }
}

module.exports = ({ config }) => {
  assertProductionApiUrl();
  const androidMapsKey =
    process.env.GOOGLE_MAPS_ANDROID_API_KEY || process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY;
  return {
    ...config,
    plugins: [
      ...(config.plugins || []),
      ...(process.env.FLEET24_PREVIEW_LAN === '1'
        ? [['expo-build-properties', { android: {
            usesCleartextTraffic: true,
            // Keep the preview diagnostic build unminified while validating native startup.
            enableMinifyInReleaseBuilds: false,
            enableShrinkResourcesInReleaseBuilds: false,
          } }]]
        : []),
      ...(process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID ? [
        ['@react-native-google-signin/google-signin', {
          iosUrlScheme: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID.split('.').reverse().join('.'),
        }],
      ] : []),
    ],
    extra: {
      ...config.extra,
      googleWebClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID,
      googleIosClientId: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID,
      googleAndroidClientId: process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID,
    },
    android: {
      ...config.android,
      config: {
        ...(config.android && config.android.config),
        ...(androidMapsKey ? { googleMaps: { apiKey: androidMapsKey } } : {}),
      },
    },
  };
};
