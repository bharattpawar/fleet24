export interface AdminRuntimeEnv {
  apiBaseUrl: string;
  wsUrl: string;
  googleClientId: string;
  googleMapsApiKey: string;
  isGoogleSignInEnabled: boolean;
}

export function resolveAdminRuntimeEnv(raw: {
  DEV?: boolean;
  VITE_API_BASE_URL?: string;
  VITE_WS_URL?: string;
  VITE_GOOGLE_CLIENT_ID?: string;
  VITE_GOOGLE_MAPS_API_KEY?: string;
}): AdminRuntimeEnv {
  const isDev = Boolean(raw.DEV);
  const rawApi = raw.VITE_API_BASE_URL?.trim() || '';
  const apiBaseUrl = rawApi || (isDev ? 'http://localhost:4000/api/v1' : '');

  const rawWs = raw.VITE_WS_URL?.trim() || '';
  let wsUrl = rawWs;
  if (!wsUrl) {
    try {
      wsUrl = apiBaseUrl ? new URL(apiBaseUrl).origin : '';
    } catch {
      wsUrl = '';
    }
  }

  const googleClientId = raw.VITE_GOOGLE_CLIENT_ID?.trim() || '';
  const googleMapsApiKey = raw.VITE_GOOGLE_MAPS_API_KEY?.trim() || '';
  const isGoogleSignInEnabled =
    googleClientId.length > 0 && googleClientId.endsWith('.apps.googleusercontent.com');

  return {
    apiBaseUrl,
    wsUrl,
    googleClientId,
    googleMapsApiKey,
    isGoogleSignInEnabled,
  };
}

export function assertAdminProductionEnv(raw: {
  VITE_API_BASE_URL?: string;
  VITE_WS_URL?: string;
  VITE_GOOGLE_CLIENT_ID?: string;
  VITE_GOOGLE_MAPS_API_KEY?: string;
  VITE_DEV_ADMIN_TOKEN?: string;
}): void {
  const api = (raw.VITE_API_BASE_URL || '').trim();
  if (!/^https:\/\//i.test(api) || /localhost|127\.0\.0\.1/i.test(api)) {
    throw new Error(
      'VITE_API_BASE_URL must be the https production API URL in production builds.',
    );
  }
  const ws = (raw.VITE_WS_URL || '').trim();
  if (ws && (!/^https?:\/\//i.test(ws) || /localhost|127\.0\.0\.1/i.test(ws))) {
    throw new Error('VITE_WS_URL must be a valid non-localhost URL in production builds.');
  }
  const googleId = (raw.VITE_GOOGLE_CLIENT_ID || '').trim();
  if (!googleId || !googleId.endsWith('.apps.googleusercontent.com')) {
    throw new Error(
      'VITE_GOOGLE_CLIENT_ID must be a valid *.apps.googleusercontent.com client ID in production builds.',
    );
  }
  if (!raw.VITE_GOOGLE_MAPS_API_KEY?.trim()) {
    throw new Error('VITE_GOOGLE_MAPS_API_KEY is required in production builds.');
  }
  if (raw.VITE_DEV_ADMIN_TOKEN?.trim()) {
    throw new Error('VITE_DEV_ADMIN_TOKEN must never be set in production builds.');
  }
}

export const ADMIN_ENV = resolveAdminRuntimeEnv({
  DEV: import.meta.env?.DEV,
  VITE_API_BASE_URL: import.meta.env?.VITE_API_BASE_URL,
  VITE_WS_URL: import.meta.env?.VITE_WS_URL,
  VITE_GOOGLE_CLIENT_ID: import.meta.env?.VITE_GOOGLE_CLIENT_ID,
  VITE_GOOGLE_MAPS_API_KEY: import.meta.env?.VITE_GOOGLE_MAPS_API_KEY,
});
