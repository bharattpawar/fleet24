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

export type AuthFailureListener = (reason: 'session_expired' | 'unauthorized') => void;

export type RefreshSessionResult =
  | { kind: 'ok'; accessToken: string }
  | { kind: 'rejected' }
  | { kind: 'network' };

let authFailureListener: AuthFailureListener | null = null;
let isLoggingOut = false;
let refreshPromise: Promise<RefreshSessionResult> | null = null;

export function setAuthFailureListener(listener: AuthFailureListener | null) {
  authFailureListener = listener;
}

export function resetAuthFailureState() {
  isLoggingOut = false;
  refreshPromise = null;
}

/**
 * Single-flight session expiry notification across HTTP and WebSocket auth failures.
 */
export async function notifySessionExpired(source = 'session'): Promise<void> {
  if (isLoggingOut) return;
  isLoggingOut = true;
  console.warn(`[Restaurant API Client] Session expired (${source}). Initiating automatic logout.`);
  await authStorage.clear();
  authFailureListener?.('session_expired');
}

/**
 * Single-flight refresh token rotation handler returning whether refresh succeeded,
 * was definitively rejected by auth, or hit a transient network/server error.
 */
export async function refreshAuthSession(): Promise<RefreshSessionResult> {
  if (refreshPromise) {
    return refreshPromise;
  }

  refreshPromise = (async (): Promise<RefreshSessionResult> => {
    try {
      const refreshToken = await authStorage.getRefreshToken();
      if (!refreshToken) {
        return { kind: 'rejected' };
      }

      const response = await fetch(`${API_BASE_URL}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });

      if (response.status === 400 || response.status === 401 || response.status === 403) {
        return { kind: 'rejected' };
      }

      if (!response.ok) {
        return { kind: 'network' };
      }

      const resText = await response.text();
      let resData: any = null;
      try {
        resData = JSON.parse(resText);
      } catch {
        return { kind: 'network' };
      }

      // Login nests the pair under `tokens`; /auth/refresh returns it directly in `data`.
      const tokens = resData?.data?.tokens || resData?.tokens || resData?.data || resData;
      if (tokens?.accessToken) {
        await authStorage.setTokens(tokens.accessToken, tokens.refreshToken);
        return { kind: 'ok', accessToken: tokens.accessToken };
      }
      return { kind: 'rejected' };
    } catch (e) {
      console.warn('[Restaurant API Client] Token refresh network error:', e);
      return { kind: 'network' };
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

/**
 * Single-flight refresh token rotation handler.
 * Concurrently queued requests await the same refresh operation.
 */
export async function attemptTokenRefresh(): Promise<string | null> {
  const result = await refreshAuthSession();
  return result.kind === 'ok' ? result.accessToken : null;
}

/**
 * Centralized API request runner with timeout, token refresh, and single-flight 401 handling.
 */
export async function apiRequest<T>(
  endpoint: string,
  options: RequestInit = {},
  isRetry = false,
): Promise<T> {
  const url = `${API_BASE_URL}${endpoint}`;
  const accessToken = await authStorage.getAccessToken();

  const isPublicAuthEndpoint =
    endpoint.includes('/auth/otp/request') ||
    endpoint.includes('/auth/otp/verify') ||
    endpoint.includes('/auth/refresh');

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };

  if (accessToken && !headers['Authorization']) {
    headers['Authorization'] = `Bearer ${accessToken}`;
  }

  // Long enough for a sleeping staging server (free hosting takes about a minute to wake).
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 70000);

  try {
    const response = await fetch(url, {
      ...options,
      headers,
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    const text = await response.text();
    let json: any = null;
    if (text) {
      try {
        json = JSON.parse(text);
      } catch {
        throw new Error(`Non-JSON response received from ${endpoint} (HTTP ${response.status})`);
      }
    }

    // Handle 401 Unauthorized
    if (response.status === 401) {
      // Exclude public endpoints (e.g. wrong OTP code on login)
      if (isPublicAuthEndpoint) {
        const errorMsg = Array.isArray(json?.message)
          ? json.message.join(', ')
          : json?.message || 'Authentication failed';
        throw new Error(errorMsg);
      }

      // If this request hasn't been retried yet, attempt refresh token rotation
      if (!isRetry) {
        const refreshed = await refreshAuthSession();
        if (refreshed.kind === 'ok') {
          return apiRequest<T>(endpoint, options, true);
        }
        // No internet or a server problem says nothing about the login: keep it.
        if (refreshed.kind === 'network') {
          throw new Error('Could not reach Fleet24. Check your internet and try again.');
        }
      }

      // Refresh failed or no refresh token -> Trigger single-flight automatic logout
      await notifySessionExpired(endpoint);

      throw new Error('Your session has expired. Please log in again.');
    }

    if (!response.ok) {
      const errorMsg = Array.isArray(json?.message)
        ? json.message.join(', ')
        : json?.message || `HTTP ${response.status}: Request failed`;
      throw new Error(errorMsg);
    }

    // Handle standard Fleet24 envelope { success: true, statusCode: 200, data: T }
    if (json && typeof json === 'object' && 'data' in json) {
      return json.data as T;
    }

    return json as T;
  } catch (err: any) {
    clearTimeout(timeoutId);
    if (controller.signal.aborted || err.name === 'AbortError') {
      throw new Error(`Request to ${endpoint} timed out. The server may be waking up; please try again.`);
    }
    throw err;
  }
}
