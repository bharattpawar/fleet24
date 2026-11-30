declare const global: any;

jest.mock('./storage', () => {
  const store: Record<string, string | null> = { access: 'expired-access', refresh: 'session.refresh-1' };
  return {
    __store: store,
    authStorage: {
      getAccessToken: jest.fn(async () => store.access),
      getRefreshToken: jest.fn(async () => store.refresh),
      setTokens: jest.fn(async (access: string, refresh: string) => {
        store.access = access;
        store.refresh = refresh;
      }),
      clearTokens: jest.fn(async () => {
        store.access = null;
        store.refresh = null;
      }),
    },
  };
});

import { apiRequest, onSessionExpired, ApiError } from './client';

const storageModule = jest.requireMock('./storage') as { __store: Record<string, string | null> };
const originalFetch = global.fetch;

function jsonResponse(status: number, body: unknown) {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as unknown as Response;
}

describe('customer apiRequest session refresh', () => {
  beforeEach(() => {
    storageModule.__store.access = 'expired-access';
    storageModule.__store.refresh = 'session.refresh-1';
  });

  afterEach(() => {
    global.fetch = originalFetch;
    jest.clearAllMocks();
  });

  it('refreshes an expired access token once and retries the request', async () => {
    global.fetch = jest.fn(async (url: any, init: any) => {
      if (String(url).endsWith('/auth/refresh')) {
        return jsonResponse(200, { data: { tokens: { accessToken: 'new-access', refreshToken: 'session.refresh-2' } } });
      }
      const auth = init?.headers?.Authorization;
      if (auth === 'Bearer new-access') return jsonResponse(200, { success: true, data: { id: 'u1' } });
      return jsonResponse(401, { message: 'Unauthorized' });
    }) as any;

    await expect(apiRequest('/auth/me')).resolves.toEqual({ id: 'u1' });
    expect(storageModule.__store.access).toBe('new-access');
    expect(storageModule.__store.refresh).toBe('session.refresh-2');
  });

  it('shares one refresh between parallel requests (server rotates refresh tokens)', async () => {
    let refreshCalls = 0;
    global.fetch = jest.fn(async (url: any, init: any) => {
      if (String(url).endsWith('/auth/refresh')) {
        refreshCalls += 1;
        await new Promise((r) => setTimeout(r, 10));
        return jsonResponse(200, { data: { tokens: { accessToken: 'new-access', refreshToken: 'session.refresh-2' } } });
      }
      if (init?.headers?.Authorization === 'Bearer new-access') return jsonResponse(200, { data: 'ok' });
      return jsonResponse(401, { message: 'Unauthorized' });
    }) as any;

    const results = await Promise.all([apiRequest('/orders'), apiRequest('/orders/active'), apiRequest('/auth/me')]);
    expect(results).toEqual(['ok', 'ok', 'ok']);
    expect(refreshCalls).toBe(1);
  });

  it('signs out only when the server rejects the refresh token', async () => {
    const expired = jest.fn();
    const unsubscribe = onSessionExpired(expired);
    global.fetch = jest.fn(async (url: any) => {
      if (String(url).endsWith('/auth/refresh')) return jsonResponse(401, { message: 'Session has been revoked.' });
      return jsonResponse(401, { message: 'Unauthorized' });
    }) as any;

    await expect(apiRequest('/auth/me')).rejects.toMatchObject({ statusCode: 401 });
    expect(expired).toHaveBeenCalledTimes(1);
    expect(storageModule.__store.refresh).toBeNull();
    unsubscribe();
  });

  it('keeps the session when the refresh fails because of the network', async () => {
    const expired = jest.fn();
    const unsubscribe = onSessionExpired(expired);
    global.fetch = jest.fn(async (url: any) => {
      if (String(url).endsWith('/auth/refresh')) throw new Error('Network request failed');
      return jsonResponse(401, { message: 'Unauthorized' });
    }) as any;

    const err = await apiRequest('/auth/me').catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).statusCode).toBe(0);
    expect(expired).not.toHaveBeenCalled();
    expect(storageModule.__store.refresh).toBe('session.refresh-1');
    unsubscribe();
  });

  it('never refreshes on login endpoints', async () => {
    global.fetch = jest.fn(async () => jsonResponse(401, { message: 'Invalid OTP' })) as any;
    await expect(apiRequest('/auth/otp/verify', { method: 'POST' })).rejects.toMatchObject({ statusCode: 401 });
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });
});
