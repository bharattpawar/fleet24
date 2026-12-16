import Constants from 'expo-constants';
import { resolveApiBaseUrl } from './apiBaseUrl';
import { authStorage } from './storage';

const IS_DEV_RUNTIME =
  process.env.NODE_ENV === 'test'
    ? true
    : typeof __DEV__ === 'boolean'
      ? __DEV__
      : process.env.NODE_ENV !== 'production';

export const API_BASE_URL = resolveApiBaseUrl(
  process.env.EXPO_PUBLIC_API_URL,
  IS_DEV_RUNTIME ? Constants.expoConfig?.hostUri : undefined,
  IS_DEV_RUNTIME,
);

export const SOCKET_URL = process.env.EXPO_PUBLIC_SOCKET_URL?.trim() || new URL(API_BASE_URL).origin;

export interface ApiResponse<T> {
  success: boolean;
  statusCode: number;
  data: T;
  timestamp: string;
  message?: string;
}

export interface ApiErrorResponse {
  statusCode: number;
  message: string;
  error?: string;
  code?: string;
  activeOrder?: {
    id: string;
    orderNumber: string;
    status: string;
    placedAt?: string;
    totalPayable?: string;
  };
}

export class ApiError extends Error {
  statusCode: number;
  code?: string;
  activeOrder?: ApiErrorResponse['activeOrder'];
  raw: any;

  constructor(message: string, statusCode: number, code?: string, activeOrder?: any, raw?: any) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.code = code;
    this.activeOrder = activeOrder;
    this.raw = raw;
  }
}

/** Endpoints that issue or exchange tokens: a 401 from them must never trigger a refresh. */
const NO_REFRESH_ENDPOINTS = ['/auth/refresh', '/auth/otp/', '/auth/google', '/auth/logout'];

type RefreshResult = { kind: 'ok'; accessToken: string } | { kind: 'rejected' } | { kind: 'network' };

let refreshInFlight: Promise<RefreshResult> | null = null;
const sessionExpiredListeners = new Set<() => void>();

/** Called when the server rejects the refresh token, i.e. the user really has to log in again. */
export function onSessionExpired(listener: () => void): () => void {
  sessionExpiredListeners.add(listener);
  return () => {
    sessionExpiredListeners.delete(listener);
  };
}

/**
 * Exchanges the refresh token for a new access token.
 * Single-flight: the server rotates refresh tokens and revokes the old one, so parallel
 * refreshes with the same token would make all but the first fail and log the user out.
 */
export function refreshAccessToken(): Promise<RefreshResult> {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async (): Promise<RefreshResult> => {
    const refreshToken = await authStorage.getRefreshToken();
    if (!refreshToken) return { kind: 'rejected' };
    let res: Response;
    try {
      res = await fetch(`${API_BASE_URL}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
    } catch {
      return { kind: 'network' };
    }
    if (res.status === 400 || res.status === 401 || res.status === 403) {
      await authStorage.clearTokens();
      sessionExpiredListeners.forEach((listener) => {
        try {
          listener();
        } catch {
          // listener errors must not break the request flow
        }
      });
      return { kind: 'rejected' };
    }
    if (!res.ok) return { kind: 'network' };
    try {
      const body = await res.json();
      // Login nests the pair under `tokens`; /auth/refresh returns it directly in `data`.
      const tokens = body?.data?.tokens || body?.tokens || body?.data || body;
      if (!tokens?.accessToken) return { kind: 'network' };
      await authStorage.setTokens(tokens.accessToken, tokens.refreshToken || refreshToken);
      return { kind: 'ok', accessToken: tokens.accessToken };
    } catch {
      return { kind: 'network' };
    }
  })().finally(() => {
    refreshInFlight = null;
  });
  return refreshInFlight;
}

async function readJson(response: Response): Promise<any> {
  try {
    return (await response.json()) ?? {};
  } catch {
    // Empty body or non-JSON (e.g. an HTML error page from a proxy).
    return { message: `Unexpected response from server (HTTP ${response.status})` };
  }
}

export async function apiRequest<T>(
  endpoint: string,
  options: RequestInit = {},
): Promise<T> {
  const url = `${API_BASE_URL}${endpoint}`;

  const send = async (accessToken: string | null) => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(options.headers as Record<string, string>),
    };
    if (accessToken) {
      headers['Authorization'] = `Bearer ${accessToken}`;
    }
    return fetch(url, { ...options, headers });
  };

  try {
    const accessToken = await authStorage.getAccessToken();
    let response = await send(accessToken);

    // Access tokens live 15 minutes: refresh once and retry instead of failing the request.
    if (
      response.status === 401 &&
      accessToken &&
      !NO_REFRESH_ENDPOINTS.some((path) => endpoint.startsWith(path))
    ) {
      const refreshed = await refreshAccessToken();
      if (refreshed.kind === 'ok') {
        response = await send(refreshed.accessToken);
      } else if (refreshed.kind === 'network') {
        throw new ApiError('Network error. Please check your connection and try again.', 0);
      }
    }

    const data = await readJson(response);

    if (!response.ok) {
      const msg = typeof data.message === 'string'
        ? data.message
        : (typeof data.error?.message === 'string'
          ? data.error.message
          : (typeof data.error === 'string' ? data.error : `Request failed with status ${response.status}`));
      const code = data.code || data.error?.code;
      const activeOrder = data.activeOrder || data.error?.activeOrder;
      throw new ApiError(msg, response.status, code, activeOrder, data);
    }

    // Backend wraps response in { success: true, statusCode: 200, data: T }
    return data.data !== undefined ? data.data : data;
  } catch (err: unknown) {
    if (err instanceof ApiError) {
      throw err;
    }
    const errorMsg = err instanceof Error ? err.message : 'Network error';
    throw new ApiError(errorMsg, 0);
  }
}
