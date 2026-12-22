import {
  pgTable,
  uuid,
  integer,
  timestamp,
  uniqueIndex,
  index,
  varchar,
  primaryKey,
} from 'drizzle-orm/pg-core';
import { relations } from 'drizzle-orm';
import { verticalEnum } from './enums';
import { users } from './users';
import { restaurantOutlets } from './restaurants';
import { menuItems } from './menus';
import { promotions } from './promotions';

export const customerCarts = pgTable(
  'customer_carts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** One cart per section; always the same as the outlet's. */
    vertical: verticalEnum('vertical').default('restaurant').notNull(),
    outletId: uuid('outlet_id')
      .notNull()
      .references(() => restaurantOutlets.id, { onDelete: 'cascade' }),
    /** Coupon code applied by the customer, re-checked on every cart read and at checkout. */
    promotionId: uuid('promotion_id').references(() => promotions.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('customer_carts_customer_vertical_idx').on(table.customerId, table.vertical),
    index('customer_carts_outlet_id_idx').on(table.outletId),
  ],
);

/**
 * Idempotency record for a client-identified cart add (see CartService.addItem). Written in the
 * same transaction as the change, so it exists exactly when the change was committed.
 */
export const cartMutations = pgTable(
  'cart_mutations',
  {
    customerId: uuid('customer_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    mutationId: uuid('mutation_id').notNull(),
    requestHash: varchar('request_hash', { length: 64 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [primaryKey({ name: 'cart_mutations_pkey', columns: [table.customerId, table.mutationId] })],
);

export const cartItems = pgTable(
  'cart_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    cartId: uuid('cart_id')
      .notNull()
      .references(() => customerCarts.id, { onDelete: 'cascade' }),
    menuItemId: uuid('menu_item_id')
      .notNull()
      .references(() => menuItems.id, { onDelete: 'cascade' }),
    quantity: integer('quantity').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('cart_items_cart_menu_item_idx').on(table.cartId, table.menuItemId),
    index('cart_items_cart_id_idx').on(table.cartId),
  ],
);

// Drizzle relations
export const customerCartsRelations = relations(customerCarts, ({ one, many }) => ({
  customer: one(users, {
    fields: [customerCarts.customerId],
    references: [users.id],
  }),
  outlet: one(restaurantOutlets, {
    fields: [customerCarts.outletId],
    references: [restaurantOutlets.id],
  }),
  items: many(cartItems),
}));

export const cartItemsRelations = relations(cartItems, ({ one }) => ({
  cart: one(customerCarts, {
    fields: [cartItems.cartId],
    references: [customerCarts.id],
  }),
  menuItem: one(menuItems, {
    fields: [cartItems.menuItemId],
    references: [menuItems.id],
  }),
}));
