import {
  TrackingSubscriptionRecovery,
  isTerminalTracking,
  nextSubscribeRetryDelayMs,
  SUBSCRIBE_RETRY_DELAYS_MS,
} from './trackingRecovery';

/** Lets pending promise continuations run while fake timers are active. */
const flush = async () => {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
};

describe('tracking subscription recovery', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  function make(snapshots: Array<{ deliveryStatus?: string; orderStatus?: string } | null> = []) {
    const queue = [...snapshots];
    const subscribe = jest.fn();
    const refreshSnapshot = jest.fn(async () => (queue.length ? queue.shift()! : { deliveryStatus: 'unassigned', orderStatus: 'confirmed' }));
    const recovery = new TrackingSubscriptionRecovery({ subscribe, refreshSnapshot });
    return { recovery, subscribe, refreshSnapshot };
  }

  describe('DELIVERY_UNASSIGNED', () => {
    it('retries the subscription after the first delay, refetching the REST snapshot first', async () => {
      const { recovery, subscribe, refreshSnapshot } = make();

      recovery.handleSubscribeError('DELIVERY_UNASSIGNED');
      expect(subscribe).not.toHaveBeenCalled();

      jest.advanceTimersByTime(SUBSCRIBE_RETRY_DELAYS_MS[0] - 1);
      await flush();
      expect(refreshSnapshot).not.toHaveBeenCalled();

      jest.advanceTimersByTime(1);
      await flush();
      expect(refreshSnapshot).toHaveBeenCalledTimes(1);
      expect(subscribe).toHaveBeenCalledTimes(1);
    });

    it('keeps retrying with growing backoff while the server keeps refusing', async () => {
      const { recovery, subscribe } = make();

      for (let attempt = 0; attempt < SUBSCRIBE_RETRY_DELAYS_MS.length + 2; attempt += 1) {
        recovery.handleSubscribeError('DELIVERY_UNASSIGNED');
        jest.advanceTimersByTime(nextSubscribeRetryDelayMs(attempt));
        await flush();
        expect(subscribe).toHaveBeenCalledTimes(attempt + 1);
      }
      // Capped at the last delay.
      expect(nextSubscribeRetryDelayMs(99)).toBe(SUBSCRIBE_RETRY_DELAYS_MS[SUBSCRIBE_RETRY_DELAYS_MS.length - 1]);
    });

    it('does not stack timers when the error repeats before the retry fires', async () => {
      const { recovery, subscribe } = make();

      recovery.handleSubscribeError('DELIVERY_UNASSIGNED');
      recovery.handleSubscribeError('DELIVERY_UNASSIGNED');
      recovery.handleSubscribeError('DELIVERY_UNASSIGNED');
      jest.advanceTimersByTime(60_000);
      await flush();

      expect(subscribe).toHaveBeenCalledTimes(1);
    });

    it('also retries DELIVERY_NOT_TRACKABLE (delivery back to unassigned after a rejection)', async () => {
      const { recovery, subscribe } = make([{ deliveryStatus: 'unassigned', orderStatus: 'preparing' }]);

      recovery.handleSubscribeError('DELIVERY_NOT_TRACKABLE');
      jest.advanceTimersByTime(SUBSCRIBE_RETRY_DELAYS_MS[0]);
      await flush();

      expect(subscribe).toHaveBeenCalledTimes(1);
    });
  });

  describe('errors that must not be retried', () => {
    it.each(['FORBIDDEN_ROLE', 'ORDER_NOT_FOUND', 'UNAUTHENTICATED', 'INVALID_PAYLOAD', undefined])(
      'ignores %s',
      async (code) => {
        const { recovery, subscribe, refreshSnapshot } = make();

        recovery.handleSubscribeError(code as string | undefined);
        jest.advanceTimersByTime(60_000);
        await flush();

        expect(subscribe).not.toHaveBeenCalled();
        expect(refreshSnapshot).not.toHaveBeenCalled();
      },
    );

    it.each([
      [{ deliveryStatus: 'completed', orderStatus: 'delivered' }],
      [{ deliveryStatus: 'cancelled', orderStatus: 'cancelled' }],
      [{ deliveryStatus: 'unassigned', orderStatus: 'rejected' }],
    ])('stops retrying once the snapshot is terminal (%j)', async (snapshot) => {
      const { recovery, subscribe, refreshSnapshot } = make([snapshot]);

      recovery.handleSubscribeError('DELIVERY_NOT_TRACKABLE');
      jest.advanceTimersByTime(SUBSCRIBE_RETRY_DELAYS_MS[0]);
      await flush();

      expect(refreshSnapshot).toHaveBeenCalledTimes(1);
      expect(subscribe).not.toHaveBeenCalled();
    });

    it('keeps trying when the snapshot request itself fails (offline), since that is not terminal', async () => {
      const { recovery, subscribe } = make([null]);

      recovery.handleSubscribeError('DELIVERY_UNASSIGNED');
      jest.advanceTimersByTime(SUBSCRIBE_RETRY_DELAYS_MS[0]);
      await flush();

      expect(subscribe).toHaveBeenCalledTimes(1);
    });
  });

  describe('missed-event recovery', () => {
    it('refetches the snapshot once after a retried subscription is finally accepted', async () => {
      const { recovery, refreshSnapshot } = make();

      recovery.handleSubscribeError('DELIVERY_UNASSIGNED');
      jest.advanceTimersByTime(SUBSCRIBE_RETRY_DELAYS_MS[0]);
      await flush();
      expect(refreshSnapshot).toHaveBeenCalledTimes(1); // the pre-retry refresh

      recovery.handleSubscribed();
      await flush();
      expect(refreshSnapshot).toHaveBeenCalledTimes(2); // closes the join window

      recovery.handleSubscribed();
      await flush();
      expect(refreshSnapshot).toHaveBeenCalledTimes(2); // not on every later join
    });

    it('does not refetch on a normal first subscription', async () => {
      const { recovery, refreshSnapshot } = make();

      recovery.handleSubscribed();
      await flush();

      expect(refreshSnapshot).not.toHaveBeenCalled();
    });

    it('refetches immediately when the socket reconnects, and again once re-subscribed', async () => {
      const { recovery, refreshSnapshot } = make();

      await recovery.handleReconnect();
      expect(refreshSnapshot).toHaveBeenCalledTimes(1);

      recovery.handleSubscribed();
      await flush();
      expect(refreshSnapshot).toHaveBeenCalledTimes(2);
    });

    it('a successful subscription cancels a pending retry and resets the backoff', async () => {
      const { recovery, subscribe } = make();

      recovery.handleSubscribeError('DELIVERY_UNASSIGNED');
      recovery.handleSubscribed();
      jest.advanceTimersByTime(60_000);
      await flush();
      expect(subscribe).not.toHaveBeenCalled();

      recovery.handleSubscribeError('DELIVERY_UNASSIGNED');
      jest.advanceTimersByTime(SUBSCRIBE_RETRY_DELAYS_MS[0]);
      await flush();
      expect(subscribe).toHaveBeenCalledTimes(1); // first delay again, not a grown one
    });
  });

  describe('cleanup when leaving the screen', () => {
    it('dispose cancels a pending retry', async () => {
      const { recovery, subscribe, refreshSnapshot } = make();

      recovery.handleSubscribeError('DELIVERY_UNASSIGNED');
      recovery.dispose();
      jest.advanceTimersByTime(60_000);
      await flush();

      expect(subscribe).not.toHaveBeenCalled();
      expect(refreshSnapshot).not.toHaveBeenCalled();
      expect(jest.getTimerCount()).toBe(0);
    });

    it('a retry already awaiting its snapshot does not subscribe after dispose', async () => {
      let release: (value: null) => void = () => undefined;
      const subscribe = jest.fn();
      const refreshSnapshot = jest.fn(() => new Promise<null>((resolve) => { release = resolve; }));
      const recovery = new TrackingSubscriptionRecovery({ subscribe, refreshSnapshot });

      recovery.handleSubscribeError('DELIVERY_UNASSIGNED');
      jest.advanceTimersByTime(SUBSCRIBE_RETRY_DELAYS_MS[0]);
      await flush();
      expect(refreshSnapshot).toHaveBeenCalledTimes(1);

      recovery.dispose();
      release(null);
      await flush();

      expect(subscribe).not.toHaveBeenCalled();
    });

    it('ignores every event after dispose and is safe to dispose twice', async () => {
      const { recovery, subscribe, refreshSnapshot } = make();

      recovery.dispose();
      recovery.dispose();
      recovery.handleSubscribeError('DELIVERY_UNASSIGNED');
      recovery.handleSubscribed();
      await recovery.handleReconnect();
      jest.advanceTimersByTime(60_000);
      await flush();

      expect(subscribe).not.toHaveBeenCalled();
      expect(refreshSnapshot).not.toHaveBeenCalled();
      expect(jest.getTimerCount()).toBe(0);
    });
  });

  describe('isTerminalTracking', () => {
    it('is true for finished deliveries or orders and false otherwise', () => {
      expect(isTerminalTracking({ deliveryStatus: 'completed' })).toBe(true);
      expect(isTerminalTracking({ deliveryStatus: 'failed' })).toBe(true);
      expect(isTerminalTracking({ orderStatus: 'delivered' })).toBe(true);
      expect(isTerminalTracking({ deliveryStatus: 'picked_up', orderStatus: 'out_for_delivery' })).toBe(false);
      expect(isTerminalTracking({ deliveryStatus: 'unassigned', orderStatus: 'confirmed' })).toBe(false);
      expect(isTerminalTracking(null)).toBe(false);
    });
  });
});
