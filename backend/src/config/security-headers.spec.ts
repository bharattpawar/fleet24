import { buildHelmetOptions } from './security-headers';

describe('buildHelmetOptions', () => {
  it('enables HSTS only in production and keeps media/checkout compatibility', () => {
    const prod = buildHelmetOptions(true);
    expect(prod.contentSecurityPolicy).toBe(false);
    expect(prod.crossOriginEmbedderPolicy).toBe(false);
    expect(prod.crossOriginResourcePolicy).toEqual({ policy: 'cross-origin' });
    expect(prod.frameguard).toEqual({ action: 'deny' });
    expect(prod.hsts).toEqual({ maxAge: 15552000, includeSubDomains: true });

    const dev = buildHelmetOptions(false);
    expect(dev.hsts).toBe(false);
  });
});
