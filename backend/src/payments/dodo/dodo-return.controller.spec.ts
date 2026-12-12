import { PaymentsController } from '../payments.controller';

/** The public page Dodo returns customers to: it only redirects to allowlisted app URLs. */
describe('PaymentsController Dodo return page', () => {
  const orderId = 'a1234567-0000-4000-8000-000000000001';
  const dodo = {
    resolveAppReturnUrl: jest.fn((url: unknown) =>
      typeof url === 'string' && url.startsWith('fleet24://') ? url : 'fleet24://payment-callback',
    ),
    syncFromReturnPage: jest.fn(),
  };
  const controller = new PaymentsController({} as any, {} as any, dodo as any);
  const response = () => {
    const res: any = { headers: {} as Record<string, string> };
    res.setHeader = (k: string, v: string) => { res.headers[k] = v; };
    res.redirect = jest.fn();
    return res;
  };

  beforeEach(() => jest.clearAllMocks());

  it('redirects to the app with the status Dodo confirmed server-side', async () => {
    dodo.syncFromReturnPage.mockResolvedValue({ outcome: 'placed' });
    const res = response();
    await controller.dodoReturn(orderId, 'fleet24://payment-callback', res);
    expect(dodo.syncFromReturnPage).toHaveBeenCalledWith(orderId);
    expect(res.redirect).toHaveBeenCalledWith(303, `fleet24://payment-callback?status=placed&orderId=${orderId}`);
    expect(res.headers['Cache-Control']).toBe('no-store');
  });

  it('never redirects to a non-allowlisted URL and ignores malformed order ids', async () => {
    const res = response();
    await controller.dodoReturn('../../etc', 'https://evil.example/steal', res);
    expect(dodo.syncFromReturnPage).not.toHaveBeenCalled();
    expect(res.redirect).toHaveBeenCalledWith(303, 'fleet24://payment-callback?status=pending');
  });

  it('reports pending when the status check fails', async () => {
    dodo.syncFromReturnPage.mockRejectedValue(new Error('Dodo down'));
    const res = response();
    await controller.dodoReturn(orderId, undefined, res);
    expect(res.redirect).toHaveBeenCalledWith(303, `fleet24://payment-callback?status=pending&orderId=${orderId}`);
  });
});
