const NAMED_PROXY_SUBNETS = new Set(['loopback', 'linklocal', 'uniquelocal']);

/**
 * Parses Express `trust proxy` explicitly for the deployed reverse-proxy topology.
 * Rejects blanket `true` so untrusted clients cannot spoof `X-Forwarded-For` headers.
 */
export function parseTrustProxySetting(raw?: string): number | string | false {
  const value = raw?.trim();
  if (!value || value.toLowerCase() === 'false' || value === '0') {
    return false;
  }

  if (value.toLowerCase() === 'true') {
    throw new Error(
      "TRUST_PROXY='true' is rejected because it trusts arbitrary client-supplied X-Forwarded-For headers. " +
        "Set a hop count (e.g. '1' behind one reverse proxy) or trusted proxy subnet/IPs (e.g. 'loopback').",
    );
  }

  if (/^\d+$/.test(value)) {
    const hops = Number(value);
    if (hops < 1 || hops > 5) {
      throw new Error('TRUST_PROXY hop count must be between 1 and 5.');
    }
    return hops;
  }

  const parts = value
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);

  if (parts.length === 0) {
    return false;
  }

  for (const part of parts) {
    const lower = part.toLowerCase();
    if (NAMED_PROXY_SUBNETS.has(lower)) continue;
    const isIpv4OrCidr = /^\d{1,3}(?:\.\d{1,3}){3}(?:\/\d{1,2})?$/.test(part);
    const isIpv6OrCidr = /^[0-9a-fA-F:]+(?:\/\d{1,3})?$/.test(part) && part.includes(':');
    if (!isIpv4OrCidr && !isIpv6OrCidr) {
      throw new Error(
        `TRUST_PROXY entry '${part}' must be 'loopback', 'linklocal', 'uniquelocal', or an explicit IP/CIDR.`,
      );
    }
  }

  return parts.join(',');
}
