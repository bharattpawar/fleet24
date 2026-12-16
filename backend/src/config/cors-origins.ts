import { isIPv4 } from 'node:net';

function parseHttpOrigin(value: string): URL | null {
  if (!/^https?:\/\/[^/?#\s]+\/?$/i.test(value)) return null;
  try {
    const url = new URL(value);
    return url.username || url.password ? null : url;
  } catch {
    return null;
  }
}

export function parseCorsOrigins(value?: string): string[] {
  if (!value?.trim()) return [];
  return value.split(',').map((entry) => {
    const url = parseHttpOrigin(entry.trim());
    if (!url) throw new Error('CORS_ORIGINS must be a comma-separated list of HTTP(S) origins without paths.');
    return url.origin;
  });
}

export function isPrivateDevelopmentOrigin(origin: string): boolean {
  const host = parseHttpOrigin(origin)?.hostname;
  if (!host) return false;
  if (host === 'localhost' || host === '[::1]') return true;
  if (!isIPv4(host)) return false;
  const [first, second] = host.split('.').map(Number);
  return first === 10 || first === 127 ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168);
}

/**
 * Shared origin check for HTTP and WebSocket connections.
 * Requests with no Origin header (native React Native / Expo clients) are preserved.
 */
export function isAllowedOrigin(
  origin: string | undefined,
  allowedOrigins: string[],
  isDevelopment: boolean,
): boolean {
  if (!origin) return true;
  const parsed = parseHttpOrigin(origin.trim());
  if (!parsed) return false;
  return (
    allowedOrigins.includes(parsed.origin) ||
    (isDevelopment && isPrivateDevelopmentOrigin(parsed.origin))
  );
}

/**
 * Socket origins: the CORS list plus this server's own public origin. React Native on Android sends
 * the WebSocket URL's origin, so without it every mobile app is refused.
 */
export function socketOrigins(corsOrigins?: string, publicApiUrl?: string): string[] {
  const allowed = parseCorsOrigins(corsOrigins);
  // A missing or malformed public URL must not drop the configured list.
  let own: URL | null = null;
  try {
    own = publicApiUrl ? parseHttpOrigin(new URL(publicApiUrl.trim()).origin) : null;
  } catch {
    own = null;
  }
  return own ? [...allowed, own.origin] : allowed;
}
