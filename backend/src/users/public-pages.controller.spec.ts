import 'reflect-metadata';
import { PublicPagesController } from './public-pages.controller';

describe('Public store pages', () => {
  const auth = { verifyOtp: jest.fn() };
  const config = { get: (key: string, fallback?: string) => ({
    SUPPORT_EMAIL: 'help@example.com', BUSINESS_NAME: '<Fleet24 & Co>',
  } as Record<string, string>)[key] ?? fallback };
  const controller = new PublicPagesController(config as any, auth as any);
  function response() {
    const res: any = { setHeader: jest.fn(), type: jest.fn().mockReturnThis(), send: jest.fn() };
    return res;
  }

  it.each(['privacy', 'terms', 'support', 'deletion'] as const)('renders %s with a contact and escaped identity', (method) => {
    const res = response();
    controller[method](res);
    const html = res.send.mock.calls[0][0];
    expect(html).toContain('help@example.com');
    expect(html).toContain('&lt;Fleet24 &amp; Co&gt;');
    expect(html).not.toContain('<Fleet24 & Co>');
    expect(res.setHeader).toHaveBeenCalledWith('Content-Security-Policy', expect.stringContaining("default-src 'none'"));
  });

  it('provides a web deletion flow with explicit confirmation and OTP, without browser token storage', () => {
    const res = response();
    controller.deletion(res);
    const html = res.send.mock.calls[0][0];
    expect(html).toContain('one-time-code');
    expect(html).toContain('type="checkbox" required');
    expect(html).toContain("'DELETE'");
    expect(html).not.toMatch(/localStorage|sessionStorage/);
  });

  it('verifies only existing accounts for web deletion', () => {
    controller.verifyForDeletion({ phone: '+919876543210', otp: '123456' }, {
      headers: { 'user-agent': 'review-browser' }, ip: '127.0.0.1',
    } as any);
    expect(auth.verifyOtp).toHaveBeenCalledWith('+919876543210', '123456', 'review-browser', '127.0.0.1', true);
  });
});
