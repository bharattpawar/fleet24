import { resolveApiBaseUrl } from './apiBaseUrl';

describe('customer-app resolveApiBaseUrl', () => {
  it('allows Metro/localhost fallback only in development and rejects missing or local URLs in production', () => {
    expect(resolveApiBaseUrl(undefined, 'exp://192.168.1.5:8081', true)).toBe(
      'http://192.168.1.5:4000/api/v1',
    );
    expect(() => resolveApiBaseUrl(undefined, undefined, false)).toThrow(
      /EXPO_PUBLIC_API_URL must be configured/,
    );
    expect(() => resolveApiBaseUrl('http://localhost:4000/api/v1', undefined, false)).toThrow(
      /valid HTTPS production origin/,
    );
    expect(resolveApiBaseUrl('https://api.fleet24.in/api/v1/', undefined, false)).toBe(
      'https://api.fleet24.in/api/v1',
    );
  });
});
