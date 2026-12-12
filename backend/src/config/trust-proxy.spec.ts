import { parseTrustProxySetting } from './trust-proxy';

describe('parseTrustProxySetting', () => {
  it('defaults to false and allows explicit hop counts or trusted subnets', () => {
    expect(parseTrustProxySetting(undefined)).toBe(false);
    expect(parseTrustProxySetting('false')).toBe(false);
    expect(parseTrustProxySetting('0')).toBe(false);
    expect(parseTrustProxySetting('1')).toBe(1);
    expect(parseTrustProxySetting('loopback, uniquelocal')).toBe('loopback,uniquelocal');
    expect(parseTrustProxySetting('10.0.0.0/8, 172.16.0.1')).toBe('10.0.0.0/8,172.16.0.1');
  });

  it('rejects blanket trust proxy = true and malformed values', () => {
    expect(() => parseTrustProxySetting('true')).toThrow(/X-Forwarded-For/);
    expect(() => parseTrustProxySetting('99')).toThrow(/between 1 and 5/);
    expect(() => parseTrustProxySetting('invalid-token')).toThrow(/explicit IP\/CIDR/);
  });
});
