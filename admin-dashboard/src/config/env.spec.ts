import { describe, expect, it } from 'vitest';
import { assertAdminProductionEnv, resolveAdminRuntimeEnv } from './env';

describe('admin-dashboard env configuration', () => {
  it('never falls back to a hardcoded Google client ID or localhost API in production', () => {
    const env = resolveAdminRuntimeEnv({ DEV: false });
    expect(env.apiBaseUrl).toBe('');
    expect(env.googleClientId).toBe('');
    expect(env.isGoogleSignInEnabled).toBe(false);
  });

  it('enables Google Sign-In only when a valid *.apps.googleusercontent.com client ID is provided', () => {
    const valid = resolveAdminRuntimeEnv({
      DEV: false,
      VITE_API_BASE_URL: 'https://api.fleet24.in/api/v1',
      VITE_GOOGLE_CLIENT_ID: '123456-abc.apps.googleusercontent.com',
    });
    expect(valid.apiBaseUrl).toBe('https://api.fleet24.in/api/v1');
    expect(valid.wsUrl).toBe('https://api.fleet24.in');
    expect(valid.isGoogleSignInEnabled).toBe(true);
  });

  it('rejects localhost URLs, dev admin tokens, and missing client IDs in strict production validation', () => {
    expect(() =>
      assertAdminProductionEnv({
        VITE_API_BASE_URL: 'http://localhost:4000/api/v1',
        VITE_GOOGLE_CLIENT_ID: '123-abc.apps.googleusercontent.com',
        VITE_GOOGLE_MAPS_API_KEY: 'maps-key',
      }),
    ).toThrow(/VITE_API_BASE_URL/);

    expect(() =>
      assertAdminProductionEnv({
        VITE_API_BASE_URL: 'https://api.fleet24.in/api/v1',
        VITE_GOOGLE_CLIENT_ID: 'invalid-id',
        VITE_GOOGLE_MAPS_API_KEY: 'maps-key',
      }),
    ).toThrow(/VITE_GOOGLE_CLIENT_ID/);

    expect(() =>
      assertAdminProductionEnv({
        VITE_API_BASE_URL: 'https://api.fleet24.in/api/v1',
        VITE_GOOGLE_CLIENT_ID: '123-abc.apps.googleusercontent.com',
        VITE_GOOGLE_MAPS_API_KEY: 'maps-key',
        VITE_DEV_ADMIN_TOKEN: 'dev-secret',
      }),
    ).toThrow(/VITE_DEV_ADMIN_TOKEN/);
  });
});
