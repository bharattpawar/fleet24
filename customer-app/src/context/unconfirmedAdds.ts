/**
 * Adds whose outcome is not known yet, saved per account so their mutation ids survive an app
 * restart. A record is written before the request is sent and removed only when the server either
 * confirms the add or definitely refuses it. Retrying with the same id can never add twice.
 */
export interface UnconfirmedAdd {
  mutationId: string;
  outletId: string;
  menuItemId: string;
  quantity: number;
  name: string;
  createdAt: number;
}

export interface KeyValueStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

export class UnconfirmedAddStore {
  /** Writes run one after another so two changes cannot overwrite each other. */
  private tail: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly store: KeyValueStore,
    /** Keeps the grocery cart's adds apart from the food cart's. */
    private readonly suffix = '',
  ) {}

  private key(accountId: string) {
    return `fleet24_unconfirmed_adds_${accountId}${this.suffix}`;
  }

  async list(accountId: string): Promise<UnconfirmedAdd[]> {
    await this.tail.catch(() => undefined);
    return this.read(accountId);
  }

  put(accountId: string, add: UnconfirmedAdd): Promise<void> {
    return this.write(accountId, (all) => [...all.filter((a) => a.mutationId !== add.mutationId), add]);
  }

  remove(accountId: string, mutationId: string): Promise<void> {
    return this.write(accountId, (all) => all.filter((a) => a.mutationId !== mutationId));
  }

  private async read(accountId: string): Promise<UnconfirmedAdd[]> {
    const raw = await this.store.get(this.key(accountId));
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private write(accountId: string, change: (all: UnconfirmedAdd[]) => UnconfirmedAdd[]): Promise<void> {
    const next = this.tail
      .catch(() => undefined)
      .then(async () => {
        const all = change(await this.read(accountId));
        if (all.length === 0) await this.store.remove(this.key(accountId));
        else await this.store.set(this.key(accountId), JSON.stringify(all));
      });
    this.tail = next;
    return next;
  }
}

/** A plain add was attempted for a dish that still has an unconfirmed one. */
export class UnconfirmedAddError extends Error {
  constructor(public readonly unconfirmed: UnconfirmedAdd) {
    super(`We have not confirmed an earlier add of ${unconfirmed.name} yet.`);
    this.name = 'UnconfirmedAddError';
  }
}

/** Only these answers prove the server did not apply an add. Anything else leaves it unknown. */
export function isDefiniteAddRefusal(statusCode: number): boolean {
  return statusCode === 400 || statusCode === 404 || statusCode === 409 || statusCode === 422;
}
