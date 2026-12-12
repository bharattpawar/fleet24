import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { JwtService } from '@nestjs/jwt';
import * as schema from '../database/schema';
import { AuthService } from './auth.service';

/**
 * OTP brute-force protection against a real database: the attempt limit must hold even when
 * many guesses arrive at the same moment. Uses its own phone numbers and removes what it creates.
 */
describe('OTP verification limits (database)', () => {
  let pool: Pool;
  let service: AuthService;
  const sent = new Map<string, string>();
  const phones = ['+919123400001', '+919123400002'];

  beforeAll(async () => {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL must point to a migrated database.');
    pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 20, ssl: { rejectUnauthorized: false } });
    const config = {
      get: (key: string, fallback?: unknown) =>
        ({ NODE_ENV: 'test', JWT_ACCESS_SECRET: 'integration-test-secret-integration-test' } as Record<string, unknown>)[key] ?? fallback,
    };
    service = new AuthService(
      drizzle(pool, { schema }),
      { sendOtp: async (phone: string, otp: string) => { sent.set(phone, otp); return true; } },
      new JwtService({}),
      config as any,
    );
  });

  afterAll(async () => {
    if (!pool) return;
    await pool.query('DELETE FROM phone_otp_challenges WHERE phone = ANY($1)', [phones]);
    await pool.query('DELETE FROM users WHERE phone = ANY($1)', [phones]);
    await pool.end();
  });

  it('checks at most 5 guesses per OTP even when 50 arrive at once', async () => {
    const phone = phones[0];
    await service.requestOtp(phone);
    const real = sent.get(phone)!;
    const wrong = Array.from({ length: 51 }, (_, i) => String(100000 + i)).filter((c) => c !== real).slice(0, 50);

    const results = await Promise.allSettled(wrong.map((code) => service.verifyOtp(phone, code)));
    const messages = results.map((r) => (r.status === 'rejected' ? (r.reason as Error).message : 'accepted'));
    expect(messages.filter((m) => m.startsWith('Invalid OTP'))).toHaveLength(5);
    expect(messages.filter((m) => m.startsWith('Maximum verification attempts exceeded'))).toHaveLength(45);

    const { rows } = await pool.query('SELECT attempts_count FROM phone_otp_challenges WHERE phone = $1', [phone]);
    expect(rows[0].attempts_count).toBe(5);

    // The real code no longer works either: the challenge is exhausted.
    await expect(service.verifyOtp(phone, real)).rejects.toThrow('Maximum verification attempts exceeded');
  });

  it('lets only one of two simultaneous correct submissions log in', async () => {
    const phone = phones[1];
    await service.requestOtp(phone);
    const real = sent.get(phone)!;
    const results = await Promise.allSettled([service.verifyOtp(phone, real), service.verifyOtp(phone, real)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const failed = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect(failed.reason.message).toMatch(/already been used/);
  });
});
