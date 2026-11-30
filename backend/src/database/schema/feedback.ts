import { pgTable, smallint, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';
import { users } from './users';
import { orders } from './orders';
import { restaurantOutlets } from './restaurants';
import { riders } from './deliveries';

/** Issue categories a customer can report on a delivered order. */
export const FEEDBACK_ISSUE_TYPES = [
  'missing_items',
  'wrong_items',
  'food_quality',
  'late_delivery',
  'rider_behaviour',
  'payment',
  'other',
] as const;
export type FeedbackIssueType = (typeof FEEDBACK_ISSUE_TYPES)[number];

/**
 * One rating per delivered order (food + delivery), with an optional complaint that the admin
 * team resolves. Outlet and rider are copied from the order so averages stay cheap to compute.
 */
export const orderFeedback = pgTable('order_feedback', {
  orderId: uuid('order_id')
    .primaryKey()
    .references(() => orders.id, { onDelete: 'cascade' }),
  customerId: uuid('customer_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  outletId: uuid('outlet_id')
    .notNull()
    .references(() => restaurantOutlets.id, { onDelete: 'cascade' }),
  riderId: uuid('rider_id').references(() => riders.id, { onDelete: 'set null' }),
  foodRating: smallint('food_rating').notNull(),
  deliveryRating: smallint('delivery_rating'),
  comment: varchar('comment', { length: 1000 }),
  issueType: varchar('issue_type', { length: 40 }),
  /** null = no complaint; 'open' | 'resolved' otherwise. */
  issueStatus: varchar('issue_status', { length: 20 }),
  resolutionNote: varchar('resolution_note', { length: 1000 }),
  resolvedBy: uuid('resolved_by').references(() => users.id, { onDelete: 'set null' }),
  resolvedAt: timestamp('resolved_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});
