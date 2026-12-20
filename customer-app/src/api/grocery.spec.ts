import { groceryHttpApi } from './grocery';
import { apiRequest } from './client';

jest.mock('./client', () => ({ apiRequest: jest.fn(async () => ({})) }));
jest.mock('./storage', () => ({ preferenceStorage: {} }));
const request = apiRequest as jest.Mock;
beforeEach(() => request.mockClear());

describe('grocery HTTP API', () => {
  it('encodes product filters and leaves out empty ones', async () => {
    await groceryHttpApi.getProducts({ category: 'fruit & veg', q: '  ' });
    await groceryHttpApi.getProducts({ q: 'milk' });
    await groceryHttpApi.getProducts({});
    expect(request.mock.calls.map(call => call[0])).toEqual([
      '/grocery/products?category=fruit%20%26%20veg', '/grocery/products?q=milk', '/grocery/products',
    ]);
  });

  it('sets an exact quantity on the grocery cart endpoint', async () => {
    await groceryHttpApi.setCartItem('p1', 2);
    expect(request).toHaveBeenCalledWith('/grocery/cart/items/p1', { method: 'PUT', body: '{"quantity":2}' });
  });

  it('sends the delivery address with the cart, and nothing without one', async () => {
    await groceryHttpApi.getCart('a1');
    await groceryHttpApi.getCart();
    await groceryHttpApi.setCartItem('p1', 2, 'a1');
    expect(request.mock.calls.map(call => call[0])).toEqual(['/grocery/cart?addressId=a1', '/grocery/cart', '/grocery/cart/items/p1?addressId=a1']);
  });
});
