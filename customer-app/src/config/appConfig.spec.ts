describe('customer-app app.config Google Maps key separation', () => {
  const loadAppConfig = require('../../app.config.js');
  const origEnv = { ...process.env };
  const baseExpoConfig = {
    name: 'Fleet24',
    slug: 'fleet24',
    plugins: ['expo-font'],
    extra: {},
    android: { package: 'com.fleet24.customer' },
  };

  afterEach(() => {
    process.env = { ...origEnv };
  });

  it('requires GOOGLE_MAPS_ANDROID_API_KEY in production and never accepts the web browser key as a substitute', () => {
    process.env.EAS_BUILD_PROFILE = 'production';
    process.env.EXPO_PUBLIC_API_URL = 'https://api.fleet24.in/api/v1';
    process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = 'web-client.apps.googleusercontent.com';
    process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY = 'browser-key-only';
    delete process.env.GOOGLE_MAPS_ANDROID_API_KEY;

    expect(() => loadAppConfig({ config: baseExpoConfig })).toThrow(
      /GOOGLE_MAPS_ANDROID_API_KEY is required/,
    );
  });

  it('allows iOS phone-login builds without Android Maps or Google login keys', () => {
    process.env.EAS_BUILD_PROFILE = 'production';
    process.env.EAS_BUILD_PLATFORM = 'ios';
    process.env.EXPO_PUBLIC_API_URL = 'https://api.example.com/api/v1';
    delete process.env.GOOGLE_MAPS_ANDROID_API_KEY;
    delete process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
    expect(() => loadAppConfig({ config: baseExpoConfig })).not.toThrow();
  });

  it('injects only GOOGLE_MAPS_ANDROID_API_KEY into android.config.googleMaps and excludes server keys', () => {
    process.env.EAS_BUILD_PROFILE = 'production';
    process.env.EXPO_PUBLIC_API_URL = 'https://api.fleet24.in/api/v1';
    process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = 'web-client.apps.googleusercontent.com';
    process.env.GOOGLE_MAPS_ANDROID_API_KEY = 'android-native-key-123';
    process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY = 'web-browser-key-456';
    process.env.GOOGLE_ROUTES_API_KEY = 'server-routes-secret';

    const result = loadAppConfig({ config: baseExpoConfig });

    expect(result.android.config.googleMaps).toEqual({ apiKey: 'android-native-key-123' });
    expect(JSON.stringify(result)).not.toContain('server-routes-secret');
  });

  it('requires valid Google Web Client ID and rejects dev auth bypass or non-HTTPS socket URL in production', () => {
    process.env.EAS_BUILD_PROFILE = 'production';
    process.env.EXPO_PUBLIC_API_URL = 'https://api.fleet24.in/api/v1';
    process.env.GOOGLE_MAPS_ANDROID_API_KEY = 'android-native-key-123';
    delete process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;

    expect(() => loadAppConfig({ config: baseExpoConfig })).toThrow(/EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID/);

    process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = 'web-client.apps.googleusercontent.com';
    process.env.EXPO_PUBLIC_DEV_AUTH_BYPASS = 'true';
    expect(() => loadAppConfig({ config: baseExpoConfig })).toThrow(/EXPO_PUBLIC_DEV_AUTH_BYPASS/);

    delete process.env.EXPO_PUBLIC_DEV_AUTH_BYPASS;
    process.env.EXPO_PUBLIC_SOCKET_URL = 'http://localhost:4000';
    expect(() => loadAppConfig({ config: baseExpoConfig })).toThrow(/EXPO_PUBLIC_SOCKET_URL/);
  });
});
