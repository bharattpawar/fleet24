import { DeliveryRouteService } from './delivery-route.service';

const shop = { latitude: 28.4611, longitude: 77.4971 };
const home = { latitude: 28.4679, longitude: 77.4944 };
const rider = { latitude: 28.464, longitude: 77.493 };

function setup(over: Record<string, unknown> = {}, result: Record<string, unknown> = {}) {
  const tracking = {
    orderStatus: 'out_for_delivery',
    deliveryStatus: 'picked_up',
    restaurant: shop,
    deliveryAddress: home,
    rider: { location: rider },
    ...over,
  };
  const getDeliveryForCustomer = jest.fn().mockResolvedValue(tracking);
  const getRoute = jest.fn().mockResolvedValue({ status: 'OK', polyline: 'abc', distanceMeters: 1200, durationSeconds: 240, ...result });
  const service = new DeliveryRouteService({ getDeliveryForCustomer } as any, { getRoute } as any);
  return { service, getRoute, getDeliveryForCustomer };
}

describe('DeliveryRouteService', () => {
  afterEach(() => jest.useRealTimers());

  it('routes from the rider to the customer after pickup', async () => {
    const { service, getRoute, getDeliveryForCustomer } = setup();
    await expect(service.getForCustomer('c1', 'o1')).resolves.toEqual({
      polyline: 'abc', distanceMeters: 1200, durationSeconds: 240, fromRider: true,
    });
    expect(getDeliveryForCustomer).toHaveBeenCalledWith('c1', 'o1');
    expect(getRoute).toHaveBeenCalledWith(expect.objectContaining({ origin: rider, destination: home, includePolyline: true, isMovingEntity: true }));
  });

  it('routes from the pickup point before pickup', async () => {
    const { service, getRoute } = setup({ deliveryStatus: 'assigned' });
    expect((await service.getForCustomer('c1', 'o1')).fromRider).toBe(false);
    expect(getRoute).toHaveBeenCalledWith(expect.objectContaining({ origin: shop, isMovingEntity: false }));
  });

  it('reuses a live route briefly instead of paying for a new one, then refreshes it', async () => {
    jest.useFakeTimers();
    const { service, getRoute } = setup();
    await service.getForCustomer('c1', 'o1');
    await service.getForCustomer('c1', 'o1');
    expect(getRoute).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(DeliveryRouteService.REUSE_MS + 1);
    await service.getForCustomer('c1', 'o1');
    expect(getRoute).toHaveBeenCalledTimes(2);
  });

  it.each([
    [{ deliveryStatus: 'arrived_customer' }],
    [{ deliveryStatus: 'completed', orderStatus: 'delivered' }],
    [{ deliveryStatus: 'assigned', orderStatus: 'cancelled' }],
    [{ deliveryAddress: {} }],
  ])('asks for no route when there is nothing to show: %j', async (over) => {
    const { service, getRoute } = setup(over);
    expect((await service.getForCustomer('c1', 'o1')).polyline).toBeNull();
    expect(getRoute).not.toHaveBeenCalled();
  });

  it('returns no route when routing fails, and passes on an ownership error', async () => {
    const failed = setup({}, { status: 'TIMEOUT', polyline: undefined });
    expect((await failed.service.getForCustomer('c1', 'o1')).polyline).toBeNull();
    const other = setup();
    other.getDeliveryForCustomer.mockRejectedValue(new Error('not found'));
    await expect(other.service.getForCustomer('c2', 'o1')).rejects.toThrow('not found');
    expect(other.getRoute).not.toHaveBeenCalled();
  });
});
