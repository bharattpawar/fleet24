import { assertOnlinePaymentsEnabled, onlinePaymentsEnabled } from './online-payments';

describe('online payments switch', () => {
  it('is off in production unless explicitly enabled', () => {
    expect(onlinePaymentsEnabled(undefined, 'production')).toBe(false);
    expect(onlinePaymentsEnabled('false', 'production')).toBe(false);
    expect(onlinePaymentsEnabled('true', 'production')).toBe(true);
  });

  it('stays on in local development unless switched off', () => {
    expect(onlinePaymentsEnabled(undefined, 'development')).toBe(true);
    expect(() => assertOnlinePaymentsEnabled('false', 'development')).toThrow('Payments temporarily unavailable');
  });
});
