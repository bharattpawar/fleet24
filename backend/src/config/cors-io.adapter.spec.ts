import 'reflect-metadata';
import { ConfigService } from '@nestjs/config';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { CorsIoAdapter } from './cors-io.adapter';

describe('CorsIoAdapter', () => {
  it('enforces CORS_ORIGINS on Socket.IO cors & allowRequest while allowing native clients without Origin', () => {
    const createSpy = jest.spyOn(IoAdapter.prototype, 'createIOServer').mockReturnValue({} as any);
    const configMap: Record<string, string> = {
      CORS_ORIGINS: 'https://kitchen.fleet24.in,https://admin.fleet24.in',
      NODE_ENV: 'production',
    };
    const app = {
      getHttpServer: jest.fn(),
      get: jest.fn((token: unknown) =>
        token === ConfigService ? { get: (k: string) => configMap[k] } : undefined,
      ),
    } as any;

    const adapter = new CorsIoAdapter(app);
    adapter.createIOServer(0);

    const opts = createSpy.mock.calls[0][1] as any;
    expect(opts).toBeDefined();

    // CORS callback checks
    const allowCb = jest.fn();
    opts.cors.origin('https://kitchen.fleet24.in', allowCb);
    expect(allowCb).toHaveBeenCalledWith(null, true);

    const noOriginCb = jest.fn();
    opts.cors.origin(undefined, noOriginCb);
    expect(noOriginCb).toHaveBeenCalledWith(null, true);

    const denyCb = jest.fn();
    opts.cors.origin('https://evil.example.com', denyCb);
    expect(denyCb.mock.calls[0][0]).toBeInstanceOf(Error);

    // allowRequest checks (applied to WebSocket upgrades too)
    const reqAllow = jest.fn();
    opts.allowRequest({ headers: { origin: 'https://admin.fleet24.in' } }, reqAllow);
    expect(reqAllow).toHaveBeenCalledWith(null, true);

    const reqNative = jest.fn();
    opts.allowRequest({ headers: {} }, reqNative);
    expect(reqNative).toHaveBeenCalledWith(null, true);

    const reqDeny = jest.fn();
    opts.allowRequest({ headers: { origin: 'http://localhost:8081' } }, reqDeny);
    expect(reqDeny.mock.calls[0][1]).toBe(false);

    createSpy.mockRestore();
  });
});
