import { OfferExpirationWorker } from './offer-expiration.worker';
import { RiderAssignmentService } from './rider-assignment.service';

/**
 * The dispatch worker no longer expires offers (there are none). It re-dispatches leftovers from
 * the old offer model, recovers deliveries from riders who became unreachable BEFORE pickup, and
 * retries unassigned orders.
 */
describe('OfferExpirationWorker (direct assignment)', () => {
  const now = new Date('2026-12-14T12:00:00Z');
  const minutesAgo = (minutes: number) => new Date(now.getTime() - minutes * 60_000);

  /** A chainable select(): every builder step returns the chain; awaiting or .limit() yields the rows. */
  const selectChain = (rows: any[]) => {
    const chain: any = {};
    for (const step of ['from', 'innerJoin', 'leftJoin', 'where']) chain[step] = jest.fn(() => chain);
    chain.limit = jest.fn(async () => rows);
    chain.then = (resolve: any, reject: any) => Promise.resolve(rows).then(resolve, reject);
    return chain;
  };

  function setup(rows: any[], releaseImpl?: jest.Mock) {
    const db: any = { select: jest.fn(() => selectChain(rows)) };
    const assignment = {
      assignOrder: jest.fn().mockResolvedValue({ assigned: true }),
      releaseDelivery: releaseImpl ?? jest.fn().mockResolvedValue({ released: true, orderId: 'x', message: 'ok' }),
    };
    const worker = new OfferExpirationWorker(db, assignment as any, {} as any);
    return { worker, assignment, db };
  }

  const row = (overrides: Record<string, unknown> = {}) => ({
    orderId: 'order-1',
    riderId: 'rider-1',
    verificationStatus: 'approved',
    suspensionReason: null,
    availabilityStatus: 'busy',
    locationUpdatedAt: minutesAgo(1),
    ...overrides,
  });

  const withProductionLocationChecks = async (fn: () => Promise<void>) => {
    const previous = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      await fn();
    } finally {
      process.env.NODE_ENV = previous;
    }
  };

  describe('processLegacyOffers', () => {
    it('re-dispatches every delivery still in the old offered state, directly', async () => {
      const { worker, assignment } = setup([{ orderId: 'o-1' }, { orderId: 'o-2' }]);

      await expect(worker.processLegacyOffers()).resolves.toBe(2);

      expect(assignment.assignOrder).toHaveBeenCalledTimes(2);
      expect(assignment.assignOrder).toHaveBeenCalledWith('o-1');
    });

    it('keeps going when one re-dispatch fails', async () => {
      const { worker, assignment } = setup([{ orderId: 'o-1' }, { orderId: 'o-2' }]);
      assignment.assignOrder.mockRejectedValueOnce(new Error('boom'));

      await worker.processLegacyOffers();

      expect(assignment.assignOrder).toHaveBeenCalledTimes(2);
    });
  });

  describe('processUnresponsiveRiders (before pickup only)', () => {
    it('releases a delivery whose rider has sent no location for longer than the limit', async () => {
      await withProductionLocationChecks(async () => {
        const { worker, assignment } = setup([row({ locationUpdatedAt: minutesAgo(15) })]);

        await expect(worker.processUnresponsiveRiders(now)).resolves.toBe(1);

        expect(assignment.releaseDelivery).toHaveBeenCalledWith(
          expect.objectContaining({ orderId: 'order-1', reason: expect.stringContaining('unreachable') }),
        );
      });
    });

    it('treats a rider with no location row at all as unreachable', async () => {
      await withProductionLocationChecks(async () => {
        const { worker, assignment } = setup([row({ locationUpdatedAt: null })]);
        await worker.processUnresponsiveRiders(now);
        expect(assignment.releaseDelivery).toHaveBeenCalledTimes(1);
      });
    });

    it('leaves a rider who reported recently alone', async () => {
      await withProductionLocationChecks(async () => {
        const { worker, assignment } = setup([row({ locationUpdatedAt: minutesAgo(2) })]);
        await expect(worker.processUnresponsiveRiders(now)).resolves.toBe(0);
        expect(assignment.releaseDelivery).not.toHaveBeenCalled();
      });
    });

    it.each([
      ['no longer approved', { verificationStatus: 'rejected' }, /no longer approved/],
      ['suspended', { suspensionReason: 'Fraud review' }, /suspended/],
      ['offline', { availabilityStatus: 'offline' }, /offline/],
    ])('releases when the rider is %s, regardless of location', async (_label, overrides, reason) => {
      const { worker, assignment } = setup([row(overrides)]);

      await worker.processUnresponsiveRiders(now);

      expect(assignment.releaseDelivery).toHaveBeenCalledWith(expect.objectContaining({ reason: expect.stringMatching(reason) }));
    });

    it.each([
      ['with the explicit local flag', 'true', 0],
      ['in development WITHOUT the flag', undefined, 1],
    ])('judges a stale location %s', async (_label, flag, released) => {
      const previous = process.env.NODE_ENV;
      process.env.NODE_ENV = 'development';
      if (flag) process.env.DEV_RELAXED_DISPATCH = flag;
      try {
        const { worker, assignment } = setup([row({ locationUpdatedAt: minutesAgo(60) })]);
        await expect(worker.processUnresponsiveRiders(now)).resolves.toBe(released);
        expect(assignment.releaseDelivery).toHaveBeenCalledTimes(released);
      } finally {
        process.env.NODE_ENV = previous;
        delete process.env.DEV_RELAXED_DISPATCH;
      }
    });

    it('carries on and does not count a delivery that could not be released (e.g. picked up meanwhile)', async () => {
      const release = jest
        .fn()
        .mockRejectedValueOnce(new Error('already picked up'))
        .mockResolvedValueOnce({ released: true, orderId: 'o-2', message: 'ok' });
      const { worker } = setup(
        [row({ orderId: 'o-1', verificationStatus: 'rejected' }), row({ orderId: 'o-2', verificationStatus: 'rejected' })],
        release,
      );

      await expect(worker.processUnresponsiveRiders(now)).resolves.toBe(1);
      expect(release).toHaveBeenCalledTimes(2);
    });

    it('releases at most 10 deliveries per pass', async () => {
      const rows = Array.from({ length: 25 }, (_, i) => row({ orderId: `o-${i}`, verificationStatus: 'rejected' }));
      const { worker, assignment } = setup(rows);

      await expect(worker.processUnresponsiveRiders(now)).resolves.toBe(10);
      expect(assignment.releaseDelivery).toHaveBeenCalledTimes(10);
    });

    it('uses the assignment service constants for the thresholds', () => {
      expect(RiderAssignmentService.UNRESPONSIVE_RIDER_SECONDS).toBeGreaterThan(RiderAssignmentService.MAX_LOCATION_AGE_SECONDS);
      expect(RiderAssignmentService.ASSIGNMENT_GRACE_SECONDS).toBeGreaterThan(0);
    });
  });
});
