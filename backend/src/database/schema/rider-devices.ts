import { pgTable, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';
import { riders } from './deliveries';

/**
 * Push notification device token per rider (one active device per rider).
 * Persisted so offers still reach riders after a backend restart or redeploy.
 */
export const riderDeviceTokens = pgTable('rider_device_tokens', {
  riderId: uuid('rider_id')
    .primaryKey()
    .references(() => riders.id, { onDelete: 'cascade' }),
  token: varchar('token', { length: 512 }).notNull(),
  platform: varchar('platform', { length: 16 }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});
