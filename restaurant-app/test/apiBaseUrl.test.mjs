import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveApiBaseUrl } from '../src/api/apiBaseUrl.ts';

test('prefers configured HTTPS API URL in production and refuses localhost fallback outside development', () => {
  assert.equal(resolveApiBaseUrl('https://api.fleet24.in/api/v1/', undefined, false), 'https://api.fleet24.in/api/v1');
  assert.equal(resolveApiBaseUrl(undefined, '192.168.1.9:8081', true), 'http://192.168.1.9:4000/api/v1');
  assert.throws(() => resolveApiBaseUrl(undefined, undefined, false), /EXPO_PUBLIC_API_URL must be configured/);
  assert.throws(() => resolveApiBaseUrl('http://127.0.0.1:4000/api/v1', undefined, false), /valid HTTPS production origin/);
});
