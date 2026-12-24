import { randomUUID } from 'crypto';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import * as schema from '../../database/schema';
import { UsersService } from '../../users/users.service';
import { AdminNotificationsService } from '../admin-notifications.service';

/** Against a migrated database, with the sending replaced. Only ever addresses the one person it creates. */
describe('Admin notifications (database)', () => {
  let pool: Pool;
  let service: AdminNotificationsService;
  let users: UsersService;
  const broadcast = jest.fn();
  const person = randomUUID();
  const digits = `99${Math.floor(10000000 + Math.random() * 89999999)}`;
  const base = { audience: 'customers' as const, kind: 'offer' as const, phone: digits, title: 'QA', body: 'QA message', link: 'home' as const };
  const sends: string[] = [];
  const message = (change = {}) => { const id = randomUUID(); sends.push(id); return { ...base, id, ...change }; };

  beforeAll(async () => {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL must point to a migrated database.');
    pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 3, ssl: { rejectUnauthorized: false } });
    const db = drizzle(pool, { schema });
    service = new AdminNotificationsService(db, { broadcast } as any);
    users = new UsersService(db as any, undefined as any);
    await pool.query('INSERT INTO users(id, full_name, phone) VALUES ($1, $2, $3)', [person, 'Notify QA', `+91${digits}`]);
  });

  afterAll(async () => {
    if (!pool) return;
    await pool.query('DELETE FROM admin_notifications WHERE id = ANY($1)', [sends]);
    await pool.query('DELETE FROM audit_logs WHERE performed_by_user_id = $1', [person]);
    await pool.query('DELETE FROM users WHERE id = $1', [person]);
    await pool.end();
  });

  it('refuses when nobody can receive it', async () => {
    await expect(service.send(person, message())).rejects.toThrow('Nobody here can get this');
    await expect(service.audience({ ...base, phone: '9000000000' })).rejects.toThrow('No account has this phone number');
  });

  it('sends once per id and shows it in the history and activity log', async () => {
    await pool.query("INSERT INTO user_device_tokens(token, user_id, app_role, platform) VALUES ($1, $2, 'customer', 'android')", [`ExponentPushToken[qa-${person}]`, person]);
    expect(await service.audience(base)).toEqual({ people: 1, devices: 1, personName: 'Notify QA' });
    broadcast.mockImplementation(async (_tokens, _message, onProgress) => onProgress(1, 0));
    const dto = message();
    expect(await service.send(person, dto)).toMatchObject({ devices: 1, alreadySent: false });
    expect(await service.send(person, dto)).toMatchObject({ alreadySent: true });
    expect(broadcast).toHaveBeenCalledTimes(1);
    expect(broadcast.mock.calls[0][0]).toEqual([`ExponentPushToken[qa-${person}]`]);
    let row: any;
    for (let i = 0; i < 20 && row?.status !== 'sent'; i++) {
      await new Promise((done) => setTimeout(done, 250));
      row = (await service.history(1)).items.find((item) => item.id === dto.id);
    }
    expect(row).toMatchObject({ status: 'sent', sent: 1, failed: 0, targetName: 'Notify QA', toOnePerson: true });
    const log = await pool.query("SELECT action FROM audit_logs WHERE entity_id = $1", [dto.id]);
    expect(log.rows).toEqual([{ action: 'notification_sent' }]);
  });

  it('leaves out customers who switched offers off, but not from updates', async () => {
    expect(await users.getNotificationSettings(person)).toEqual({ offers: true });
    await users.updateNotificationSettings(person, false);
    await users.updateNotificationSettings(person, false);
    expect(await users.getNotificationSettings(person)).toEqual({ offers: false });
    expect((await service.audience(base)).devices).toBe(0);
    expect((await service.audience({ ...base, kind: 'update' })).devices).toBe(1);
    await users.updateNotificationSettings(person, true);
    expect((await service.audience(base)).devices).toBe(1);
  });
});
