import {
  pgTable,
  uuid,
  varchar,
  text,
  boolean,
  numeric,
  integer,
  jsonb,
  timestamp,
  uniqueIndex,
  index,
  check,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import { relations, sql } from 'drizzle-orm';
import { inventoryMovementTypeEnum } from './enums';
import { users } from './users';
import { restaurantOutlets } from './restaurants';
import { orders } from './orders';

/**
 * Grocery vertical (see docs/GROCERY_VERTICAL_ARCHITECTURE.md). A dark store is a
 * `restaurant_outlets` row with vertical = 'grocery'; the tables below hang off it.
 */

/** Category tree, e.g. Fruits & Vegetables -> Fresh Fruits. */
export const productCategories = pgTable(
  'product_categories',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    parentId: uuid('parent_id').references((): AnyPgColumn => productCategories.id, {
      onDelete: 'restrict',
    }),
    name: varchar('name', { length: 100 }).notNull(),
    slug: varchar('slug', { length: 120 }).notNull(),
    imageUrl: text('image_url'),
    sortOrder: integer('sort_order').default(0).notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('product_categories_slug_idx').on(table.slug),
    index('product_categories_parent_id_idx').on(table.parentId),
    check('product_categories_not_own_parent', sql`${table.parentId} IS NULL OR ${table.parentId} <> ${table.id}`),
  ],
).enableRLS();

/** Central catalogue shared by all dark stores. Prices here are the defaults. */
export const products = pgTable(
  'products',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    categoryId: uuid('category_id')
      .notNull()
      .references(() => productCategories.id, { onDelete: 'restrict' }),
    name: varchar('name', { length: 150 }).notNull(),
    brand: varchar('brand', { length: 100 }),
    description: text('description'),
    /** Pack size as a number plus unit, e.g. 500 + 'g', 1 + 'L', 6 + 'pcs'. */
    packSize: numeric('pack_size', { precision: 10, scale: 3 }).notNull(),
    packUnit: varchar('pack_unit', { length: 10 }).notNull(),
    mrp: numeric('mrp', { precision: 10, scale: 2 }).notNull(),
    sellingPrice: numeric('selling_price', { precision: 10, scale: 2 }).notNull(),
    /** GST percentage, e.g. 5.00. */
    gstRate: numeric('gst_rate', { precision: 5, scale: 2 }).default('0.00').notNull(),
    barcode: varchar('barcode', { length: 32 }),
    imageUrls: jsonb('image_urls').$type<string[]>().default(sql`'[]'::jsonb`).notNull(),
    isVeg: boolean('is_veg').default(true).notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('products_barcode_idx').on(table.barcode),
    index('products_category_id_idx').on(table.categoryId),
    check('products_prices_valid', sql`${table.sellingPrice} >= 0 AND ${table.sellingPrice} <= ${table.mrp}`),
    check('products_pack_size_positive', sql`${table.packSize} > 0`),
    check('products_gst_rate_range', sql`${table.gstRate} >= 0 AND ${table.gstRate} <= 100`),
  ],
).enableRLS();

/** Stock per dark store per product. Available to sell = on_hand - reserved. */
export const storeInventory = pgTable(
  'store_inventory',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    outletId: uuid('outlet_id')
      .notNull()
      .references(() => restaurantOutlets.id, { onDelete: 'cascade' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    onHand: integer('on_hand').default(0).notNull(),
    reserved: integer('reserved').default(0).notNull(),
    lowStockThreshold: integer('low_stock_threshold').default(5).notNull(),
    /** Per-store selling price; NULL means use products.selling_price. */
    priceOverride: numeric('price_override', { precision: 10, scale: 2 }),
    isListed: boolean('is_listed').default(true).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('store_inventory_outlet_product_idx').on(table.outletId, table.productId),
    index('store_inventory_product_id_idx').on(table.productId),
    check(
      'store_inventory_stock_valid',
      sql`${table.onHand} >= 0 AND ${table.reserved} >= 0 AND ${table.reserved} <= ${table.onHand}`,
    ),
    check('store_inventory_price_override_valid', sql`${table.priceOverride} IS NULL OR ${table.priceOverride} >= 0`),
  ],
).enableRLS();

/** Append-only stock ledger: insert only, never update or delete. Corrections are new rows. */
export const inventoryMovements = pgTable(
  'inventory_movements',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    outletId: uuid('outlet_id')
      .notNull()
      .references(() => restaurantOutlets.id, { onDelete: 'restrict' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    type: inventoryMovementTypeEnum('type').notNull(),
    quantity: integer('quantity').notNull(),
    actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    reason: text('reason'),
    orderId: uuid('order_id').references(() => orders.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('inventory_movements_outlet_product_idx').on(table.outletId, table.productId, table.createdAt),
    index('inventory_movements_order_id_idx').on(table.orderId),
    check('inventory_movements_quantity_nonzero', sql`${table.quantity} <> 0`),
  ],
).enableRLS();

/** One picklist per grocery order: who picked it and what was missing. */
export const picklists = pgTable(
  'picklists',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    pickerUserId: uuid('picker_user_id').references(() => users.id, { onDelete: 'set null' }),
    startedAt: timestamp('started_at', { withTimezone: true }),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    /** [{ productId, orderedQty, pickedQty }] for lines that could not be fully picked. */
    missingItems: jsonb('missing_items').default(sql`'[]'::jsonb`).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('picklists_order_id_idx').on(table.orderId),
    index('picklists_picker_user_id_idx').on(table.pickerUserId),
  ],
).enableRLS();

// Drizzle relations
export const productCategoriesRelations = relations(productCategories, ({ one, many }) => ({
  parent: one(productCategories, {
    fields: [productCategories.parentId],
    references: [productCategories.id],
    relationName: 'category_parent',
  }),
  children: many(productCategories, { relationName: 'category_parent' }),
  products: many(products),
}));

export const productsRelations = relations(products, ({ one, many }) => ({
  category: one(productCategories, {
    fields: [products.categoryId],
    references: [productCategories.id],
  }),
  inventory: many(storeInventory),
}));

export const storeInventoryRelations = relations(storeInventory, ({ one }) => ({
  outlet: one(restaurantOutlets, {
    fields: [storeInventory.outletId],
    references: [restaurantOutlets.id],
  }),
  product: one(products, {
    fields: [storeInventory.productId],
    references: [products.id],
  }),
}));

export const inventoryMovementsRelations = relations(inventoryMovements, ({ one }) => ({
  outlet: one(restaurantOutlets, {
    fields: [inventoryMovements.outletId],
    references: [restaurantOutlets.id],
  }),
  product: one(products, {
    fields: [inventoryMovements.productId],
    references: [products.id],
  }),
  actor: one(users, {
    fields: [inventoryMovements.actorUserId],
    references: [users.id],
  }),
  order: one(orders, {
    fields: [inventoryMovements.orderId],
    references: [orders.id],
  }),
}));

export const picklistsRelations = relations(picklists, ({ one }) => ({
  order: one(orders, {
    fields: [picklists.orderId],
    references: [orders.id],
  }),
  picker: one(users, {
    fields: [picklists.pickerUserId],
    references: [users.id],
  }),
}));
