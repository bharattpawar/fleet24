import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { eq } from 'drizzle-orm';
import { readFileSync } from 'fs';
import { join } from 'path';
import * as schema from '../database/schema';
import { UsersService } from './users.service';

/**
 * Default-address atomicity and migration 0031 against a REAL Postgres.
 * Writes data and drops/recreates an index, so it refuses to run against anything but localhost.
 */
describe('Default address (database)', () => {
  let pool: Pool;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  let service: UsersService;
  let userId: string;
  const dto = (isDefault: boolean) => ({
    addressLine1: 'Flat 1',
    city: 'Greater Noida',
    postalCode: '201310',
    latitude: '28.4712000',
    longitude: '77.4901000',
    isDefault,
  });

  beforeAll(async () => {
    const url = process.env.DATABASE_URL;
    if (!url || !['localhost', '127.0.0.1'].includes(new URL(url).hostname)) {
      throw new Error('DATABASE_URL must point to an isolated, migrated database on localhost.');
    }
    pool = new Pool({ connectionString: url, max: 20 });
    db = drizzle(pool, { schema });
    service = new UsersService(db as any, { locate: async () => ({ enforced: false, zone: null }) } as any);
    const [user] = await db
      .insert(schema.users)
      .values({ fullName: 'Address Concurrency', phone: `+9197${Math.floor(10000000 + Math.random() * 89999999)}` })
      .returning();
    userId = user.id;
  });

  afterAll(async () => {
    if (!pool) return;
    await db.delete(schema.users).where(eq(schema.users.id, userId)); // addresses cascade
    await pool.end();
  });

  beforeEach(() => db.delete(schema.customerAddresses).where(eq(schema.customerAddresses.userId, userId)));

  const rows = () => db.select().from(schema.customerAddresses).where(eq(schema.customerAddresses.userId, userId));

  it('leaves exactly one default when many default addresses are saved at once', async () => {
    const results = await Promise.allSettled(Array.from({ length: 15 }, () => service.createAddress(userId, dto(true) as any)));

    expect(results.filter((r) => r.status === 'rejected').map((r) => (r as PromiseRejectedResult).reason?.message)).toEqual([]);
    const saved = await rows();
    expect(saved).toHaveLength(15);
    expect(saved.filter((a) => a.isDefault)).toHaveLength(1);
  });

  it('leaves exactly one default when different addresses are made default at once', async () => {
    const created = [];
    for (let i = 0; i < 5; i += 1) created.push(await service.createAddress(userId, dto(false) as any));

    await Promise.all(created.map((address) => service.updateAddress(userId, address.id, { isDefault: true } as any)));

    expect((await rows()).filter((a) => a.isDefault)).toHaveLength(1);
  });

  it('the database itself refuses a second default (partial unique index)', async () => {
    await service.createAddress(userId, dto(true) as any);

    await expect(
      pool.query(
        `INSERT INTO customer_addresses (user_id, address_line1, city, postal_code, latitude, longitude, is_default)
         VALUES ($1, 'x', 'Greater Noida', '201310', 28.47, 77.49, true)`,
        [userId],
      ),
    ).rejects.toMatchObject({ code: '23505' });
  });

  it('migration 0031 repairs existing duplicates (keeping the latest) before adding the index', async () => {
    await pool.query('DROP INDEX IF EXISTS customer_addresses_one_default_idx');
    for (const [label, when] of [['older', '2026-01-01'], ['newest', '2026-03-01'], ['middle', '2026-02-01']]) {
      await pool.query(
        `INSERT INTO customer_addresses (user_id, label, address_line1, city, postal_code, latitude, longitude, is_default, updated_at)
         VALUES ($1, $2, 'x', 'Greater Noida', '201310', 28.47, 77.49, true, $3)`,
        [userId, label, when],
      );
    }

    const migration = readFileSync(join(__dirname, '../../drizzle/0031_customer_default_address.sql'), 'utf8');
    for (const statement of migration.split('--> statement-breakpoint')) {
      await pool.query(statement);
    }

    const defaults = (await rows()).filter((a) => a.isDefault);
    expect(defaults.map((a) => a.label)).toEqual(['newest']);
    const index = await pool.query(`SELECT 1 FROM pg_indexes WHERE indexname = 'customer_addresses_one_default_idx'`);
    expect(index.rowCount).toBe(1);
  });
});
