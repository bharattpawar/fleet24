import { ArgumentsHost, ConflictException, Logger, NotFoundException } from '@nestjs/common';
import { AllExceptionsFilter } from './http-exception.filter';

describe('AllExceptionsFilter', () => {
  beforeAll(() => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    jest.spyOn(Logger.prototype, 'error').mockImplementation();
  });
  afterAll(() => jest.restoreAllMocks());

  const bodyOf = (exception: unknown) => {
    const json = jest.fn();
    const host = {
      switchToHttp: () => ({
        getResponse: () => ({ status: () => ({ json }) }),
        getRequest: () => ({ method: 'POST', url: '/api/v1/cart/items' }),
      }),
    } as unknown as ArgumentsHost;
    new AllExceptionsFilter().catch(exception, host);
    return json.mock.calls[0][0];
  };

  it('sends the error code to the client, and nothing else from the exception', () => {
    const body = bodyOf(new ConflictException({ code: 'CART_OUTLET_CONFLICT', message: 'Other shop', currentOutletId: 'x' }));
    expect(body).toMatchObject({ statusCode: 409, code: 'CART_OUTLET_CONFLICT', message: 'Other shop' });
    expect(body).not.toHaveProperty('currentOutletId');
  });

  it('has no code when the exception has none, and never exposes a database error code', () => {
    expect(bodyOf(new NotFoundException('Missing'))).not.toHaveProperty('code');
    expect(bodyOf(Object.assign(new Error('boom'), { code: '23505' }))).not.toHaveProperty('code');
  });
});
