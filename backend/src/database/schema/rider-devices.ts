import { index, pgTable, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';
import { riders } from './deliveries';
import { users } from './users';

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

/**
 * Push notification device tokens for customer and restaurant staff accounts.
 * Keyed by token so re-registering is idempotent and device handoffs transfer ownership cleanly.
 */
export const userDeviceTokens = pgTable(
  'user_device_tokens',
  {
    token: varchar('token', { length: 512 }).primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    appRole: varchar('app_role', { length: 32 }).notNull(),
    platform: varchar('platform', { length: 16 }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('user_device_tokens_user_role_idx').on(table.userId, table.appRole)],
);
