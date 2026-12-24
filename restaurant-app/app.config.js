const fs = require('node:fs');
const path = require('node:path');

// Push notifications need the Firebase file. It stays out of git: on this computer it lies next to
// this file, and EAS builds get it from the GOOGLE_SERVICES_JSON file variable.
function googleServices() {
  const file = process.env.GOOGLE_SERVICES_JSON || path.join(__dirname, 'google-services.json');
  return fs.existsSync(file) ? { googleServicesFile: file } : {};
}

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
  const socketUrl = (process.env.EXPO_PUBLIC_SOCKET_URL || '').trim();
  if (socketUrl && (!/^https:\/\//i.test(socketUrl) || /localhost|127\.0\.0\.1|10\.0\.2\.2/i.test(socketUrl))) {
    throw new Error('EXPO_PUBLIC_SOCKET_URL must be an https production origin when set.');
  }
  if (process.env.EXPO_PUBLIC_DEV_AUTH_BYPASS === 'true') {
    throw new Error('EXPO_PUBLIC_DEV_AUTH_BYPASS must not be enabled in production builds.');
  }
}

module.exports = ({ config }) => {
  assertProductionApiUrl();
  return { ...config, android: { ...config.android, ...googleServices() } };
};
