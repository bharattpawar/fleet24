import { randomUUID } from 'crypto';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import * as schema from '../../database/schema';
import { AdminTeamService, normalizePhone } from '../admin-team.service';

/** Admin access management against a migrated database; removes everything it creates. */
describe('Admin team and audit log (database)', () => {
  let pool: Pool;
  let service: AdminTeamService;
  const owner = randomUUID();
  const newcomer = randomUUID();
  const tag = randomUUID().slice(0, 8);
  const newcomerEmail = `Team.QA.${tag}@Example.com`;
  const newcomerPhone = `+9199${Math.floor(10000000 + Math.random() * 89999999)}`;

  beforeAll(async () => {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL must point to a migrated database.');
    pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 3, ssl: { rejectUnauthorized: false } });
    service = new AdminTeamService(drizzle(pool, { schema }));
    await pool.query("INSERT INTO users(id, full_name, email) VALUES ($1, 'Team QA Owner', $2)", [owner, `owner.${tag}@example.com`]);
    await pool.query("INSERT INTO users(id, full_name, email, phone) VALUES ($1, 'Team QA New', $2, $3)", [newcomer, newcomerEmail.toLowerCase(), newcomerPhone]);
    await pool.query("INSERT INTO user_roles(user_id, role) VALUES ($1, 'admin')", [owner]);
    await pool.query(
      "INSERT INTO user_sessions(user_id, refresh_token_hash, expires_at) VALUES ($1, 'qa-hash', now() + interval '1 day')",
      [newcomer],
    );
  });

  afterAll(async () => {
    if (!pool) return;
    await pool.query('DELETE FROM audit_logs WHERE performed_by_user_id IN ($1, $2)', [owner, newcomer]);
    await pool.query('DELETE FROM users WHERE id IN ($1, $2)', [owner, newcomer]);
    await pool.end();
  });

  it('normalises Indian phone numbers', () => {
    expect(normalizePhone('98765 43210')).toBe('+919876543210');
    expect(normalizePhone('+91 98765-43210')).toBe('+919876543210');
    expect(normalizePhone('919876543210')).toBe('+919876543210');
    expect(normalizePhone('  ')).toBeUndefined();
  });

  it('grants admin by email (case-insensitive) once', async () => {
    const granted = await service.grantAdmin(owner, { email: newcomerEmail });
    expect(granted.userId).toBe(newcomer);
    await expect(service.grantAdmin(owner, { phone: newcomerPhone.slice(3) })).rejects.toThrow('already an admin');
    await expect(service.grantAdmin(owner, { email: `nobody.${tag}@example.com` })).rejects.toThrow('No account found');
    const { admins } = await service.listAdmins();
    expect(admins.map((a) => a.userId)).toEqual(expect.arrayContaining([owner, newcomer]));
  });

  it('never removes your own access, and signs a removed admin out', async () => {
    await expect(service.revokeAdmin(owner, owner)).rejects.toThrow('your own admin access');
    await service.revokeAdmin(owner, newcomer);
    const roles = await pool.query("SELECT 1 FROM user_roles WHERE user_id = $1 AND role = 'admin'", [newcomer]);
    expect(roles.rowCount).toBe(0);
    const sessions = await pool.query('SELECT is_revoked FROM user_sessions WHERE user_id = $1', [newcomer]);
    expect(sessions.rows.every((r) => r.is_revoked)).toBe(true);
    await expect(service.revokeAdmin(owner, newcomer)).rejects.toThrow('not an admin');
  });

  it('records grants and removals in the audit log', async () => {
    const log = await service.listAuditLogs({ entityId: newcomer });
    expect(log.items.map((i) => i.action)).toEqual(['admin_role_revoked', 'admin_role_granted']);
    expect(log.items[0].performedByName).toBe('Team QA Owner');
    expect(log.actions).toEqual(expect.arrayContaining(['admin_role_granted', 'admin_role_revoked']));
  });
});
