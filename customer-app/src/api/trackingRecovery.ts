/**
 * Keeps the live-tracking room subscription alive across the gaps the server cannot cover:
 *  - The server refuses `subscribe:delivery` with DELIVERY_UNASSIGNED (no delivery row yet) or
 *    DELIVERY_NOT_TRACKABLE (e.g. back to `unassigned` after a rider rejected). Without a retry
 *    the customer never joins the room and silently misses the rider assignment and every
 *    location update until they reopen the screen.
 *  - After any refusal or reconnect, events may have been missed, so the REST snapshot (the
 *    source of truth) is refetched.
 * All timers are owned here and released by dispose(), so leaving the screen leaves nothing behind.
 */

export interface TrackingSnapshotStatus {
  deliveryStatus?: string | null;
  orderStatus?: string | null;
}

/** Subscription refusals that are expected to clear on their own once a rider is assigned. */
export const RETRYABLE_SUBSCRIBE_ERRORS: ReadonlySet<string> = new Set([
  'DELIVERY_UNASSIGNED',
  'DELIVERY_NOT_TRACKABLE',
]);

const TERMINAL_DELIVERY_STATUSES: ReadonlySet<string> = new Set(['completed', 'cancelled', 'failed']);
const TERMINAL_ORDER_STATUSES: ReadonlySet<string> = new Set(['delivered', 'cancelled', 'rejected']);

/** Backoff between subscribe retries; the last value repeats while the screen stays open. */
export const SUBSCRIBE_RETRY_DELAYS_MS: readonly number[] = [3000, 5000, 8000, 12000, 15000];

export function nextSubscribeRetryDelayMs(attempt: number): number {
  const index = Math.min(Math.max(0, attempt), SUBSCRIBE_RETRY_DELAYS_MS.length - 1);
  return SUBSCRIBE_RETRY_DELAYS_MS[index];
}

/** True when nothing more can be tracked, so retrying a subscription would be pointless. */
export function isTerminalTracking(snapshot: TrackingSnapshotStatus | null | undefined): boolean {
  if (!snapshot) return false;
  return (
    (!!snapshot.deliveryStatus && TERMINAL_DELIVERY_STATUSES.has(snapshot.deliveryStatus)) ||
    (!!snapshot.orderStatus && TERMINAL_ORDER_STATUSES.has(snapshot.orderStatus))
  );
}

export interface TrackingRecoveryDeps {
  /** Emits subscribe:delivery if the socket is connected (no-op otherwise). */
  subscribe: () => void;
  /** Refetches the REST snapshot into the UI; resolves its status, or null if the request failed. */
  refreshSnapshot: () => Promise<TrackingSnapshotStatus | null>;
}

export class TrackingSubscriptionRecovery {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private attempt = 0;
  private disposed = false;
  private resyncOnSubscribed = false;

  constructor(private readonly deps: TrackingRecoveryDeps) {}

  /** The server refused the subscription (delivery:error). Retries only refusals that can clear. */
  handleSubscribeError(code: string | undefined): void {
    if (this.disposed || !code || !RETRYABLE_SUBSCRIBE_ERRORS.has(code)) return;
    this.resyncOnSubscribed = true;
    this.scheduleRetry();
  }

  /** The room was joined. Resync once if the join followed a refusal or a reconnect. */
  handleSubscribed(): void {
    if (this.disposed) return;
    this.clearTimer();
    this.attempt = 0;
    if (this.resyncOnSubscribed) {
      this.resyncOnSubscribed = false;
      void this.deps.refreshSnapshot();
    }
  }

  /** The socket reconnected: anything emitted while it was down is gone, so refetch. */
  async handleReconnect(): Promise<void> {
    if (this.disposed) return;
    this.resyncOnSubscribed = true;
    await this.deps.refreshSnapshot();
  }

  /** Stops every pending retry. Safe to call more than once. */
  dispose(): void {
    this.disposed = true;
    this.clearTimer();
  }

  private scheduleRetry(): void {
    if (this.disposed || this.timer) return;
    const delay = nextSubscribeRetryDelayMs(this.attempt);
    this.attempt += 1;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.retry();
    }, delay);
  }

  private async retry(): Promise<void> {
    if (this.disposed) return;
    const snapshot = await this.deps.refreshSnapshot();
    if (this.disposed) return;
    // Delivered/cancelled: stop. A failed refresh (null) is not terminal, so keep trying.
    if (isTerminalTracking(snapshot)) return;
    this.deps.subscribe();
  }

  private clearTimer(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}
