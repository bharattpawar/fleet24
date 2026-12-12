export function resolveApiBaseUrl(
  configuredUrl?: string,
  metroHostUri?: string,
  isDev = true,
): string {
  const trimmed = configuredUrl?.trim();
  if (trimmed) {
    const normalized = trimmed.replace(/\/+$/, '');
    if (
      !isDev &&
      (!/^https:\/\//i.test(normalized) ||
        /localhost|127\.0\.0\.1|10\.0\.2\.2/i.test(normalized))
    ) {
      throw new Error(
        'EXPO_PUBLIC_API_URL must be a valid HTTPS production origin outside development.',
      );
    }
    return normalized;
  }

  if (!isDev) {
    throw new Error(
      'EXPO_PUBLIC_API_URL must be configured with the production HTTPS API origin outside development.',
    );
  }

  let host = 'localhost';
  if (metroHostUri) {
    try {
      host =
        new URL(metroHostUri.includes('://') ? metroHostUri : `http://${metroHostUri}`)
          .hostname || host;
    } catch {
      // Metro's URI is optional, including when running without a development server.
    }
  }
  return `http://${host}:4000/api/v1`;
}
