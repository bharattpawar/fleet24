import 'reflect-metadata';
import { GoneException } from '@nestjs/common';
import { RidersController } from './riders.controller';

/**
 * Nearest-eligible-rider dispatch is the only assignment flow. Older rider builds still call the
 * manual-claim routes, so these must stay inert: no assignment, no pool of other riders' orders.
 */
describe('RidersController manual claiming is disabled', () => {
  const riderOffersService = { acknowledgeAssignment: jest.fn() };
  const controller = new RidersController({} as any, riderOffersService as any, {} as any, {} as any);

  beforeEach(() => jest.clearAllMocks());

  it('answers POST /riders/orders/:id/claim with 410 and never assigns the order', () => {
    expect(() => controller.claimOrder()).toThrow(GoneException);
    try {
      controller.claimOrder();
    } catch (err) {
      expect((err as GoneException).getStatus()).toBe(410);
      expect((err as GoneException).message).toMatch(/automatically/i);
    }
  });

  it('returns empty lists for the old pool and offer polls', () => {
    expect(controller.getAvailableOrders()).toEqual([]);
    expect(controller.getPendingOffers()).toEqual([]);
  });

  it('keeps both routes behind the rider role', () => {
    for (const handler of ['claimOrder', 'getAvailableOrders'] as const) {
      const roles = Reflect.getMetadata('roles', RidersController.prototype[handler]);
      expect(roles).toEqual(['rider']);
    }
  });
});
