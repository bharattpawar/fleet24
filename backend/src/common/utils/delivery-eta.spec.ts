import { estimateDeliveryEta, estimateGroceryEta } from './delivery-eta';

describe('estimateDeliveryEta', () => {
  it('is at least the 15 minute platform target for nearby orders', () => {
    expect(estimateDeliveryEta({ travelSeconds: 180 })).toEqual({ minMinutes: 15, maxMinutes: 20, source: 'route' });
  });

  it('grows with road travel time for farther orders', () => {
    // 10 min handling + 8 min ride
    expect(estimateDeliveryEta({ travelSeconds: 455 })).toEqual({ minMinutes: 18, maxMinutes: 23, source: 'route' });
  });

  it('uses admin settings when present', () => {
    expect(estimateDeliveryEta({ travelSeconds: 300, settings: { minDeliveryMinutes: 20, handlingMinutes: 12 } }))
      .toEqual({ minMinutes: 20, maxMinutes: 25, source: 'route' });
    expect(estimateDeliveryEta({ travelSeconds: 900, settings: { minDeliveryMinutes: 20, handlingMinutes: 12 } }))
      .toEqual({ minMinutes: 27, maxMinutes: 32, source: 'route' });
  });

  it('falls back to straight-line distance at 20 km/h when no route is available', () => {
    // 2.5 km straight line -> 3.25 km road -> 10 min ride
    expect(estimateDeliveryEta({ travelSeconds: null, straightLineMeters: 2500 }))
      .toEqual({ minMinutes: 20, maxMinutes: 25, source: 'estimate' });
  });

  it('returns nothing rather than inventing a time', () => {
    expect(estimateDeliveryEta({})).toBeNull();
    expect(estimateDeliveryEta({ travelSeconds: Number.NaN })).toBeNull();
  });
});

describe('estimateGroceryEta', () => {
  const leg = (travelSeconds: number) => ({ travelSeconds });

  it('adds rider travel, 10 shopping minutes and customer travel, rounding once', () => {
    // 4.5 + 10 + 6.5 = 21
    expect(estimateGroceryEta({ riderToShop: leg(270), shopToCustomer: leg(390) })).toEqual({
      minMinutes: 21,
      maxMinutes: 26,
      source: 'route',
    });
  });

  it('uses the configured shopping time, including 0', () => {
    const eta = (shoppingMinutes: number) =>
      estimateGroceryEta({ riderToShop: leg(300), shopToCustomer: leg(300), shoppingMinutes });
    expect(eta(25)?.minMinutes).toBe(35);
    expect(eta(0)?.minMinutes).toBe(10);
  });

  it('is marked as an estimate when either trip has no road route', () => {
    // 1 km straight line = 1.3 km by road = 3.9 min at 20 km/h
    expect(
      estimateGroceryEta({ riderToShop: { straightLineMeters: 1000 }, shopToCustomer: leg(300) }),
    ).toEqual({ minMinutes: 19, maxMinutes: 24, source: 'estimate' });
  });

  it('is null when either trip is unknown', () => {
    expect(estimateGroceryEta({ riderToShop: null, shopToCustomer: leg(300) })).toBeNull();
    expect(estimateGroceryEta({ riderToShop: leg(300), shopToCustomer: null })).toBeNull();
    expect(estimateGroceryEta({ riderToShop: {}, shopToCustomer: leg(300) })).toBeNull();
  });
});
