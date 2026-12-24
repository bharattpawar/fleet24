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

/** An error from the API that keeps the HTTP status (e.g. 403/404 = no rider profile yet). */
export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'ApiError';
  }
}

let refreshInFlight: Promise<string | null> | null = null;
/** Whether the last failed refresh was the server saying no, rather than not being reachable. */
let wasRefreshRejected = false;

/**
 * Exchanges the refresh token for a new access token and returns it (null on failure).
 * Single-flight: the server rotates refresh tokens and revokes the old one, so two parallel
 * refreshes with the same token would fail the second one. Every caller shares one request.
 */
export function refreshAccessToken(): Promise<string | null> {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    const refreshToken = await authStorage.getRefreshToken();
    wasRefreshRejected = !refreshToken;
    if (!refreshToken) return null;
    try {
      const res = await fetch(`${API_BASE_URL}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
      if (!res.ok) {
        wasRefreshRejected = [400, 401, 403].includes(res.status);
        return null;
      }
      const body = await res.json();
      // Login nests the pair under `tokens`; /auth/refresh returns it directly in `data`.
      const tokens = body?.data?.tokens || body?.tokens || body?.data || body;
      if (!tokens?.accessToken) return null;
      await authStorage.setTokens(tokens.accessToken, tokens.refreshToken || refreshToken);
      return tokens.accessToken as string;
    } catch {
      return null;
    }
  })().finally(() => {
    refreshInFlight = null;
  });
  return refreshInFlight;
}

/**
 * Exchanges the refresh token for a new session. Needed right after registering, because the
 * rider role is added on the server and the current access token was issued without it.
 */
export async function refreshSession(): Promise<boolean> {
  return (await refreshAccessToken()) !== null;
}

export async function apiRequest<T>(
  endpoint: string,
  options: RequestInit = {},
): Promise<T> {
  const url = `${API_BASE_URL}${endpoint}`;
  const accessToken = await authStorage.getAccessToken();

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };

  if (accessToken) {
    headers['Authorization'] = `Bearer ${accessToken}`;
  }

  try {
    const response = await fetch(url, {
      ...options,
      headers,
    });

    const text = await response.text();
    let data: any = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        throw new Error(`Non-JSON response received from ${endpoint} (HTTP ${response.status})`);
      }
    }

    if (!response.ok) {
      // Automatic token refresh retry on 401 Unauthorized
      let refusal: ApiError | null = null;
      if (response.status === 401 && !endpoint.includes('/auth/')) {
        // Set when the login itself was refused; anything else must not sign the rider out.
        let isRefused = false;
        try {
          const newAccessToken = await refreshAccessToken();
          isRefused = !newAccessToken && wasRefreshRejected;
          if (newAccessToken) {
            const retryHeaders = {
              ...headers,
              Authorization: `Bearer ${newAccessToken}`,
            };
            const retryRes = await fetch(url, { ...options, headers: retryHeaders });
            const retryText = await retryRes.text();
            const retryData = retryText ? JSON.parse(retryText) : null;
            if (retryRes.ok) {
              if (retryData && typeof retryData === 'object' && 'data' in retryData && 'statusCode' in retryData) {
                return retryData.data as T;
              }
              return retryData as T;
            }
            if (retryRes.status !== 401 && retryRes.status < 500 && retryRes.status !== 429) {
              refusal = new ApiError([retryData?.message].flat().join(', ') || `Request failed with status ${retryRes.status}`, retryRes.status);
            }
            isRefused = retryRes.status === 401;
          }
        } catch (refreshErr) {
          console.warn('[Auth] Token refresh retry failed:', refreshErr);
        }
        if (refusal) throw refusal;
        if (!isRefused) throw new Error('Could not reach Fleet24. Check your internet and try again.');
      }

      const errorMsg = Array.isArray(data?.message)
        ? data.message.join(', ')
        : data?.message || `Request failed with status ${response.status}`;
      throw new ApiError(errorMsg, response.status);
    }

    // Unpack NestJS response wrapper if present
    if (data && typeof data === 'object' && 'data' in data && 'statusCode' in data) {
      return data.data as T;
    }

    return data as T;
  } catch (error: any) {
    if (error.message === 'Network request failed') {
      console.warn(`[Network Error] Could not reach backend at ${url}`);
    }
    throw error;
  }
}

