import 'reflect-metadata';
import { readFileSync } from 'fs';
import { join } from 'path';
import { ConflictException } from '@nestjs/common';
import { UsersService } from './users.service';

/**
 * Default-address changes must be atomic and serialized per customer.
 *
 * The fake database models what matters: rows in memory, every operation yields (so overlapping
 * requests really interleave), `SELECT ... FOR UPDATE` on the customer is a mutex held until the
 * transaction ends, a failed transaction is rolled back, and the partial unique index from
 * migration 0031 (one default per customer) raises 23505. It models Postgres locking; it is not
 * Postgres, so the migration and the index still need a run on an isolated database.
 */
describe('UsersService default address (atomic)', () => {
  const USER = 'user-1';
  const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

  type Row = { id: string; userId: string; isDefault: boolean; label: string; latitude: string; longitude: string; city: string; postalCode: string; addressLine1: string };

  class Mutex {
    private tail: Promise<void> = Promise.resolve();
    async acquire(): Promise<() => void> {
      let release!: () => void;
      const previous = this.tail;
      this.tail = new Promise<void>((resolve) => (release = resolve));
      await previous;
      return release;
    }
  }

  const row = (id: string, isDefault = false): Row => ({
    id, userId: USER, isDefault, label: 'Home', latitude: '28.4712000', longitude: '77.4901000', city: 'Greater Noida', postalCode: '201310', addressLine1: id,
  });
  const dto = (isDefault: boolean) => ({
    addressLine1: 'Flat 1', city: 'Greater Noida', postalCode: '201310', latitude: '28.4712000', longitude: '77.4901000', isDefault,
  });

  function setup(initial: Row[], options: { failInsertAfterUnset?: boolean; insertError?: Error } = {}) {
    let rows: Row[] = initial.map((r) => ({ ...r }));
    const log: string[] = [];
    const mutex = new Mutex();
    let nextId = 1;
    const uniqueViolation = () => Object.assign(new Error('duplicate key value violates unique constraint'), { code: '23505' });
    const assertOneDefault = () => {
      if (rows.filter((r) => r.userId === USER && r.isDefault).length > 1) throw uniqueViolation();
    };

    const db: any = {
      transaction: async (callback: (tx: any) => Promise<unknown>) => {
        const snapshot = rows.map((r) => ({ ...r }));
        let release: (() => void) | null = null;
        let lastFound: Row | undefined;
        const tx: any = {
          select: () => ({
            from: () => ({
              where: () => ({
                for: async () => {
                  await tick();
                  log.push('lock');
                  release = await mutex.acquire();
                  return [{ id: USER }];
                },
              }),
            }),
          }),
          query: {
            customerAddresses: {
              findFirst: async () => {
                await tick();
                lastFound = rows[0];
                return lastFound;
              },
            },
          },
          update: () => ({
            set: (values: any) => ({
              where: () => {
                const run = async () => {
                  await tick();
                  if (Object.keys(values).sort().join() === 'isDefault,updatedAt' && values.isDefault === false) {
                    rows.forEach((r) => (r.isDefault = false)); // clear the old default(s)
                    log.push('unset-default');
                    return [];
                  }
                  const target = lastFound ?? rows[0];
                  Object.assign(target, values);
                  assertOneDefault();
                  log.push('patch');
                  return [{ ...target }];
                };
                const thenable: any = { returning: run, then: (res: any, rej: any) => run().then(res, rej) };
                return thenable;
              },
            }),
          }),
          insert: () => ({
            values: (values: any) => ({
              returning: async () => {
                await tick();
                if (options.insertError) throw options.insertError;
                if (options.failInsertAfterUnset) throw new Error('simulated insert failure');
                const created: Row = { ...values, id: `new-${nextId++}`, userId: USER };
                rows.push(created);
                assertOneDefault();
                log.push('insert');
                return [{ ...created }];
              },
            }),
          }),
        };
        try {
          return await callback(tx);
        } catch (error) {
          rows = snapshot; // ROLLBACK
          throw error;
        } finally {
          (release as (() => void) | null)?.();
        }
      },
    };

    const zones = { locate: jest.fn().mockResolvedValue({ enforced: true, zone: { name: 'Knowledge Park III' } }) };
    const service = new UsersService(db, zones as any);
    return { service, getRows: () => rows, log };
  }

  const defaults = (rows: Row[]) => rows.filter((r) => r.isDefault);

  it('leaves exactly one default when several new default addresses are saved at once', async () => {
    const { service, getRows } = setup([row('old', true)]);

    const results = await Promise.allSettled(Array.from({ length: 6 }, () => service.createAddress(USER, dto(true) as any)));

    expect(results.filter((r) => r.status === 'rejected').map((r) => (r as PromiseRejectedResult).reason?.message)).toEqual([]);
    expect(getRows()).toHaveLength(7);
    expect(defaults(getRows())).toHaveLength(1);
    expect(defaults(getRows())[0].id).not.toBe('old');
  });

  it('leaves exactly one default when existing addresses are made default at once', async () => {
    const { service, getRows } = setup([row('a', true), row('b'), row('c')]);

    await Promise.all([
      service.updateAddress(USER, 'b', { isDefault: true } as any),
      service.updateAddress(USER, 'c', { isDefault: true } as any),
      service.updateAddress(USER, 'a', { isDefault: true } as any),
    ]);

    expect(defaults(getRows())).toHaveLength(1);
  });

  it('rolls back the cleared default when saving the new one fails, so the customer keeps their default', async () => {
    const { service, getRows } = setup([row('home', true)], { failInsertAfterUnset: true });

    await expect(service.createAddress(USER, dto(true) as any)).rejects.toThrow('simulated insert failure');

    expect(defaults(getRows()).map((r) => r.id)).toEqual(['home']);
  });

  it('takes the customer lock before clearing or writing any address', async () => {
    const { service, log } = setup([row('home', true)]);

    await service.createAddress(USER, dto(true) as any);

    expect(log).toEqual(['lock', 'unset-default', 'insert']);
  });

  it('does not clear the existing default when the new address is not a default', async () => {
    const { service, getRows, log } = setup([row('home', true)]);

    await service.createAddress(USER, dto(false) as any);

    expect(log).toEqual(['lock', 'insert']);
    expect(defaults(getRows()).map((r) => r.id)).toEqual(['home']);
  });

  it('turns a unique-index violation into a retryable 409, never a raw error', async () => {
    const violation = Object.assign(new Error('duplicate key value violates unique constraint'), { code: '23505' });
    const { service, getRows } = setup([row('home', true)], { insertError: violation });

    await expect(service.createAddress(USER, dto(true) as any)).rejects.toBeInstanceOf(ConflictException);
    expect(defaults(getRows()).map((r) => r.id)).toEqual(['home']); // and nothing was half-applied
  });

  it('ships migration 0031: repairs existing duplicates first, then adds the partial unique index', () => {
    const migration = readFileSync(join(__dirname, '../../drizzle/0031_customer_default_address.sql'), 'utf8');
    const repair = migration.indexOf('UPDATE "customer_addresses"');
    const index = migration.indexOf('CREATE UNIQUE INDEX IF NOT EXISTS "customer_addresses_one_default_idx"');
    expect(repair).toBeGreaterThanOrEqual(0);
    expect(index).toBeGreaterThan(repair);
    expect(migration).toMatch(/ON "customer_addresses" \("user_id"\)\s+WHERE "is_default"/);

    const journal = JSON.parse(readFileSync(join(__dirname, '../../drizzle/meta/_journal.json'), 'utf8'));
    const entries = journal.entries as Array<{ idx: number; when: number; tag: string }>;
    const at = entries.findIndex((e) => e.tag === '0031_customer_default_address');
    expect(at).toBeGreaterThan(0);
    expect(entries[at].when).toBeGreaterThan(entries[at - 1].when); // newer than its predecessor, so it is applied
  });
});
