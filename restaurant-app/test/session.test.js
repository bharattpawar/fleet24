const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

/** Loads the real src/api/client.ts with a stored login and the given server answers. */
function loadClient(answer) {
  const saved = { access: 'old', refresh: 'r1', cleared: false };
  const authStorage = {
    getAccessToken: async () => saved.access,
    getRefreshToken: async () => saved.refresh,
    setTokens: async (access, refresh) => Object.assign(saved, { access, refresh }),
    clear: async () => Object.assign(saved, { access: null, refresh: null, cleared: true }),
  };
  const source = fs.readFileSync(path.join(__dirname, '../src/api/client.ts'), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true } });
  const mod = { exports: {} };
  const mocks = {
    './storage': { authStorage },
    './apiBaseUrl': { resolveApiBaseUrl: () => 'http://api.test' },
    'expo-constants': { default: { expoConfig: {} }, __esModule: true },
    'react-native': { Platform: { OS: 'android' } },
  };
  const reply = async (url, init) => {
    const { status, body } = await answer(String(url), init?.headers?.Authorization);
    return { ok: status < 300, status, text: async () => JSON.stringify(body), json: async () => body };
  };
  const quiet = { ...console, warn() {}, log() {} };
  new Function('require', 'module', 'exports', 'fetch', 'console', '__DEV__', outputText)((id) => mocks[id] ?? {}, mod, mod.exports, reply, quiet, false);
  return { client: mod.exports, saved };
}

const expired = { status: 401, body: { message: 'jwt expired' } };

test('losing the internet while the login is renewed keeps the login', async () => {
  const { client, saved } = loadClient(async (url) => {
    if (url.endsWith('/auth/refresh')) throw new Error('Network request failed');
    return expired;
  });
  await assert.rejects(client.apiRequest('/me'), (error) => /Could not reach Fleet24/.test(error.message) && error.status === undefined);
  assert.equal(saved.cleared, false);
  assert.equal(saved.refresh, 'r1');
});

test('a server problem while the login is renewed keeps the login', async () => {
  const { client, saved } = loadClient(async (url) => (url.endsWith('/auth/refresh') ? { status: 502, body: {} } : expired));
  await assert.rejects(client.apiRequest('/me'), /Could not reach Fleet24/);
  assert.equal(saved.cleared, false);
});

test('a renewed login repeats the request', async () => {
  const { client, saved } = loadClient(async (url, auth) => {
    if (url.endsWith('/auth/refresh')) return { status: 200, body: { data: { accessToken: 'new', refreshToken: 'r2' } } };
    return auth === 'Bearer new' ? { status: 200, body: { statusCode: 200, data: { id: 1 } } } : expired;
  });
  assert.deepEqual(await client.apiRequest('/me'), { id: 1 });
  assert.equal(saved.refresh, 'r2');
});

test('a login the server refuses is reported as refused', async () => {
  const { client, saved } = loadClient(async (url) => (url.endsWith('/auth/refresh') ? { status: 401, body: {} } : expired));
  let reasons = 0;
  client.setAuthFailureListener(() => { reasons += 1; });
  await assert.rejects(client.apiRequest('/me'), /expired/);
  assert.equal(reasons, 1);
  assert.equal(saved.cleared, true);
});
