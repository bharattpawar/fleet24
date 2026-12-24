import { boolean, index, integer, pgTable, text, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';
import { restaurantOutlets } from './restaurants';
import { users } from './users';

/** A message an admin wrote and sent to phones. The id comes from the admin's browser, so a repeated click sends once. */
export const adminNotifications = pgTable('admin_notifications', {
  id: uuid('id').primaryKey(),
  audience: varchar('audience', { length: 16 }).notNull(), // customers | riders | restaurants
  kind: varchar('kind', { length: 16 }).notNull(), // offer (customers can switch these off) | update
  /** Set when the message went to one person only. */
  targetUserId: uuid('target_user_id').references(() => users.id, { onDelete: 'set null' }),
  toOnePerson: boolean('to_one_person').default(false).notNull(),
  title: varchar('title', { length: 65 }).notNull(),
  body: text('body').notNull(),
  link: varchar('link', { length: 16 }).default('home').notNull(), // home | grocery | orders | outlet
  linkOutletId: uuid('link_outlet_id').references(() => restaurantOutlets.id, { onDelete: 'set null' }),
  devices: integer('devices').notNull(),
  sent: integer('sent').default(0).notNull(),
  failed: integer('failed').default(0).notNull(),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  finishedAt: timestamp('finished_at', { withTimezone: true }),
}, (table) => [index('admin_notifications_created_at_idx').on(table.createdAt)]);

/** Customers who switched off offers. Order updates still reach them. */
export const notificationOptOuts = pgTable('notification_opt_outs', {
  userId: uuid('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});
