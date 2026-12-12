import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const ts = require('typescript');

function createHarness() {
  const tokenStore = {
    access: 'access-token-1',
    refresh: 'refresh-token-1',
    cleared: 0,
  };
  const authStorage = {
    getAccessToken: async () => tokenStore.access,
    getRefreshToken: async () => tokenStore.refresh,
    setTokens: async (access, refresh) => {
      tokenStore.access = access;
      tokenStore.refresh = refresh;
    },
    clear: async () => {
      tokenStore.access = null;
      tokenStore.refresh = null;
      tokenStore.cleared += 1;
    },
  };

  const fetchCalls = [];
  let fetchHandler = async () => ({
    ok: true,
    status: 200,
    text: async () =>
      JSON.stringify({
        data: { tokens: { accessToken: 'access-token-2', refreshToken: 'refresh-token-2' } },
      }),
  });

  const sockets = [];
  const io = (url, opts) => {
    const listeners = new Map();
    const emitted = [];
    const socket = {
      url,
      opts,
      io: { opts: { reconnection: opts.reconnection } },
      connected: false,
      active: true,
      emitted,
      authHistory: [],
      on(ev, fn) {
        if (!listeners.has(ev)) listeners.set(ev, new Set());
        listeners.get(ev).add(fn);
      },
      off(ev, fn) {
        if (!listeners.has(ev)) return;
        if (fn) listeners.get(ev).delete(fn);
        else listeners.delete(ev);
      },
      removeAllListeners() {
        listeners.clear();
      },
      listenerCount(ev) {
        return listeners.get(ev)?.size ?? 0;
      },
      emit(ev, payload) {
        emitted.push({ ev, payload });
      },
      async connect() {
        this.active = true;
        if (typeof opts.auth === 'function') {
          const authPayload = await new Promise((resolve) => opts.auth(resolve));
          this.authHistory.push(authPayload);
        }
        this.connected = true;
        for (const fn of [...(listeners.get('connect') || [])]) fn();
      },
      disconnect() {
        this.connected = false;
        this.active = false;
      },
      triggerDisconnect(reason) {
        this.connected = false;
        if (reason === 'io server disconnect') this.active = false;
        for (const fn of [...(listeners.get('disconnect') || [])]) fn(reason);
      },
    };
    sockets.push(socket);
    return socket;
  };

  let timerSeq = 1;
  const scheduledTimers = new Map();
  const fakeSetTimeout = (fn, ms) => {
    const id = timerSeq++;
    scheduledTimers.set(id, { fn, ms });
    return id;
  };
  const fakeClearTimeout = (id) => {
    scheduledTimers.delete(id);
  };
  const runNextTimer = async () => {
    const entry = scheduledTimers.entries().next().value;
    if (!entry) return false;
    const [id, { fn }] = entry;
    scheduledTimers.delete(id);
    await fn();
    return true;
  };

  function compileTs(relPath, deps) {
    const source = readFileSync(new URL(relPath, import.meta.url), 'utf8');
    const js = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const mod = { exports: {} };
    vm.runInNewContext(js, {
      module: mod,
      exports: mod.exports,
      __DEV__: false,
      process: { env: {} },
      console: { warn: () => {}, log: () => {}, error: () => {} },
      URL,
      AbortController,
      setTimeout: fakeSetTimeout,
      clearTimeout: fakeClearTimeout,
      fetch: async (...args) => {
        fetchCalls.push(args);
        return fetchHandler(...args);
      },
      require: (name) => {
        if (name in deps) return deps[name];
        throw new Error(`Unexpected require: ${name}`);
      },
    });
    return mod.exports;
  }

  const clientMod = compileTs('../src/api/client.ts', {
    'expo-constants': { default: { expoConfig: { hostUri: 'localhost:8081' } } },
    './apiBaseUrl': { resolveApiBaseUrl: () => 'http://localhost:4000/api/v1' },
    './storage': { authStorage },
  });

  const socketMod = compileTs('../src/api/restaurantSocket.ts', {
    'socket.io-client': { io },
    './storage': { authStorage },
    './client': clientMod,
  });

  return {
    tokenStore,
    authStorage,
    fetchCalls,
    setFetchHandler: (fn) => {
      fetchHandler = fn;
    },
    sockets,
    scheduledTimers,
    runNextTimer,
    clientMod,
    socketMod,
  };
}

test('deduplicates concurrent socket creation, refreshes expired tokens once, and restores outlet subscriptions', async () => {
  const h = createHarness();
  const failureEvents = [];
  h.clientMod.setAuthFailureListener((reason) => failureEvents.push(reason));

  // Concurrent callers must share a single Socket.IO instance
  const [s1, s2] = await Promise.all([
    h.socketMod.getRestaurantSocket(),
    h.socketMod.getRestaurantSocket(),
  ]);
  assert.equal(h.sockets.length, 1);
  assert.equal(s1, s2);

  h.socketMod.subscribeOutlet('outlet-1');
  await s1.connect();

  assert.equal(s1.authHistory[0]?.token, 'access-token-1');
  assert.deepEqual(JSON.parse(JSON.stringify(s1.emitted)), [
    { ev: 'subscribe:outlet', payload: { outletId: 'outlet-1' } },
  ]);

  // Simulate 15m JWT expiration kicking the client, while an HTTP poll also hits 401
  s1.emitted.length = 0;
  h.tokenStore.access = 'expired-token-1';
  s1.triggerDisconnect('io server disconnect');
  // Second concurrent server disconnect or single-flight HTTP refresh shares the exact same refresh call
  await Promise.all([h.clientMod.attemptTokenRefresh()]);
  await new Promise((r) => setTimeout(r, 0));

  assert.equal(h.fetchCalls.length, 1, 'HTTP and WS recovery must share single-flight /auth/refresh');
  assert.equal(h.tokenStore.access, 'access-token-2');
  assert.equal(failureEvents.length, 0);

  // Fire scheduled reconnect timer -> reads new access token and restores outlet subscription
  const ran = await h.runNextTimer();
  assert.equal(ran, true);
  assert.equal(s1.authHistory[1]?.token, 'access-token-2');
  assert.deepEqual(JSON.parse(JSON.stringify(s1.emitted)), [
    { ev: 'subscribe:outlet', payload: { outletId: 'outlet-1' } },
  ]);
});

test('handles refresh rejection cleanly with single session-expired alert, clears subscriptions, and stops reconnecting', async () => {
  const h = createHarness();
  const failureEvents = [];
  h.clientMod.setAuthFailureListener((reason) => failureEvents.push(reason));
  h.setFetchHandler(async () => ({
    ok: false,
    status: 401,
    text: async () => JSON.stringify({ message: 'Refresh token revoked' }),
  }));

  const s = await h.socketMod.getRestaurantSocket();
  h.socketMod.subscribeOutlet('outlet-1');
  await s.connect();

  s.triggerDisconnect('io server disconnect');
  await new Promise((r) => setTimeout(r, 10));

  // Subsequent 401 notice must not fire duplicate session_expired alerts
  await h.clientMod.notifySessionExpired('late-poll');

  assert.deepEqual(failureEvents, ['session_expired']);
  assert.equal(h.tokenStore.cleared, 1);
  assert.equal(s.io.opts.reconnection, false);
  assert.equal(h.scheduledTimers.size, 0);

  // A new connection attempt after signing back in must not carry old outlet-1 subscription
  h.clientMod.resetAuthFailureState();
  h.tokenStore.access = 'new-login-access';
  h.tokenStore.refresh = 'new-login-refresh';
  const sNext = await h.socketMod.getRestaurantSocket();
  await sNext.connect();
  assert.equal(sNext.emitted.length, 0);
});

test('bounds recovery attempts on transient network errors to avoid infinite refresh loops', async () => {
  const h = createHarness();
  const failureEvents = [];
  h.clientMod.setAuthFailureListener((reason) => failureEvents.push(reason));
  h.setFetchHandler(async () => {
    throw new Error('ECONNREFUSED');
  });

  const s = await h.socketMod.getRestaurantSocket();
  await s.connect();

  for (let i = 0; i < 6; i += 1) {
    s.triggerDisconnect('io server disconnect');
    await new Promise((r) => setTimeout(r, 5));
    await h.runNextTimer();
  }

  assert.equal(
    h.fetchCalls.length,
    h.socketMod.MAX_AUTH_RECOVERIES,
    'Recovery must stop at MAX_AUTH_RECOVERIES instead of looping forever',
  );
  assert.equal(failureEvents.length, 0, 'Transient network outage must not log user out');
});

test('disconnectRestaurantSocket on logout clears tracked subscriptions and cancels pending reconnects', async () => {
  const h = createHarness();
  const s = await h.socketMod.getRestaurantSocket();
  h.socketMod.subscribeOutlet('outlet-1');
  await s.connect();

  s.triggerDisconnect('io server disconnect');
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(h.scheduledTimers.size, 1);

  h.socketMod.disconnectRestaurantSocket();
  assert.equal(h.scheduledTimers.size, 0);
  assert.equal(s.io.opts.reconnection, false);
  assert.equal(s.listenerCount('connect'), 0);

  // Running anything later should leave zero sockets reconnected with stale outlets
  const sAfterLogout = await h.socketMod.getRestaurantSocket();
  await sAfterLogout.connect();
  assert.equal(sAfterLogout.emitted.length, 0, 'Old outlet subscriptions must be cleared after logout');
});

test('RestaurantOrdersScreen unregisters named handlers without stripping shared socket lifecycle listeners', () => {
  const screenSrc = readFileSync(new URL('../src/screens/RestaurantOrdersScreen.tsx', import.meta.url), 'utf8');
  assert.match(screenSrc, /subscribeOutlet\(currentOutletId\)/);
  assert.match(screenSrc, /unsubscribeOutlet\(currentOutletId\)/);
  assert.doesNotMatch(screenSrc, /\.off\('connect'\)/);
  assert.doesNotMatch(screenSrc, /\.off\('disconnect'\)/);
  assert.match(screenSrc, /\.off\('connect', handleConnect\)/);
  assert.match(screenSrc, /\.off\('disconnect', handleDisconnect\)/);
});
