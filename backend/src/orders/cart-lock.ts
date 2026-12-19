import { ConflictException, NotFoundException } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import * as schema from '../database/schema';

/**
 * Runs one cart mutation (food or grocery) as a single transaction that holds the customer's row lock.
 *
 * Every cart mutation for a customer therefore runs one at a time, and also serializes with
 * order creation, which takes the same lock first (users -> cart rows; never the reverse, so no
 * deadlock). Without it two overlapping requests both read the same quantity and one increment
 * is lost, two first-time adds race to create the cart (the unique index turns the loser into a
 * 500), and removing the last item can delete a cart another request just added to.
 * The cart summary (which may call routing providers) is built by callers AFTER the commit so the
 * lock is never held across network calls.
 */
export async function withCartLock<T>(
  db: NodePgDatabase<typeof schema>,
  customerId: string,
  work: (tx: any) => Promise<T>,
): Promise<T> {
  try {
    return await db.transaction(async (tx) => {
      const [customer] = await tx
        .select({ id: schema.users.id })
        .from(schema.users)
        .where(eq(schema.users.id, customerId))
        .for('update');
      if (!customer) {
        throw new NotFoundException('Account not found.');
      }
      return work(tx);
    });
  } catch (err: any) {
    // Defence in depth: the lock makes this unreachable, but a unique violation must never
    // surface as an unhandled 500.
    if (err?.code === '23505' || err?.cause?.code === '23505') {
      throw new ConflictException(
        'Your cart was just updated by another request. Please try again.',
      );
    }
    throw err;
  }
}
