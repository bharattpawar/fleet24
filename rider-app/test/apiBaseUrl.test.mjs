import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveApiBaseUrl } from '../src/api/apiBaseUrl.ts';

test('prefers the configured API URL, then Metro, then localhost in development and rejects missing/local URLs in production', () => {
  assert.equal(resolveApiBaseUrl('https://api.fleet24.in/api/v1/', '192.168.1.2:8081', false), 'https://api.fleet24.in/api/v1');
  assert.equal(resolveApiBaseUrl(undefined, '192.168.1.2:8081', true), 'http://192.168.1.2:4000/api/v1');
  assert.equal(resolveApiBaseUrl(undefined, undefined, true), 'http://localhost:4000/api/v1');
  assert.throws(() => resolveApiBaseUrl(undefined, undefined, false), /EXPO_PUBLIC_API_URL must be configured/);
  assert.throws(() => resolveApiBaseUrl('http://localhost:4000/api/v1', undefined, false), /valid HTTPS production origin/);
});
