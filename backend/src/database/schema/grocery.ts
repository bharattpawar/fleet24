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
import { reimbursementStatusEnum } from './enums';
import { riders } from './deliveries';
import { orders } from './orders';
import { bytea } from './media';

/**
 * Grocery vertical (see "Owner decisions" in docs/GROCERY_VERTICAL_ARCHITECTURE.md). Riders buy the
 * items from nearby kirana shops, so there is no stock. Orders and carts point at Fleet24's own
 * `restaurant_outlets` row with vertical = 'grocery', which stands in for the pickup.
 */

export type GroceryPurchaseItem = { orderItemId: string; quantity: number };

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

/**
 * Fleet24's own catalogue, not backed by stock. selling_price is the fixed price the customer pays;
 * Fleet24 absorbs any difference from the kirana bill.
 */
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

/**
 * Known kirana shops, used for live ETA and to suggest shops to riders. They are not app partners
 * and have no login, catalogue or stock here.
 */
export const kiranaShops = pgTable(
  'kirana_shops',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    name: varchar('name', { length: 150 }).notNull(),
    address: text('address').notNull(),
    latitude: numeric('latitude', { precision: 10, scale: 7 }).notNull(),
    longitude: numeric('longitude', { precision: 10, scale: 7 }).notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('kirana_shops_is_active_idx').on(table.isActive),
    check(
      'kirana_shops_location_range',
      sql`${table.latitude} BETWEEN -90 AND 90 AND ${table.longitude} BETWEEN -180 AND 180`,
    ),
  ],
).enableRLS();

/**
 * Bill photos are private: only the rider who uploaded one and admins may read it. They are kept
 * apart from media_assets because everything there is public to anyone who has the id.
 */
export const groceryBillPhotos = pgTable(
  'grocery_bill_photos',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'restrict' }),
    riderId: uuid('rider_id').references(() => riders.id, { onDelete: 'set null' }),
    sha256: varchar('sha256', { length: 64 }).notNull(),
    mimeType: varchar('mime_type', { length: 20 }).notNull(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    data: bytea('data').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('grocery_bill_photos_order_rider_sha_idx').on(table.orderId, table.riderId, table.sha256),
  ],
).enableRLS();

/**
 * One row per shop bill. An order has several when the rider buys a missing item at another shop.
 * The rider pays with their own UPI and Fleet24 reimburses them later.
 */
export const groceryPurchases = pgTable(
  'grocery_purchases',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    /** Restrict, like deliveries: a bill the rider paid must not vanish with the order. */
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'restrict' }),
    riderId: uuid('rider_id').references(() => riders.id, { onDelete: 'set null' }),
    /** NULL when the shop is not in kirana_shops; the name and address below are always the record. */
    kiranaShopId: uuid('kirana_shop_id').references(() => kiranaShops.id, { onDelete: 'set null' }),
    shopName: varchar('shop_name', { length: 150 }).notNull(),
    shopAddress: text('shop_address'),
    shopLatitude: numeric('shop_latitude', { precision: 10, scale: 7 }),
    shopLongitude: numeric('shop_longitude', { precision: 10, scale: 7 }),
    /** NULL until the rider enters the bill. */
    billTotal: numeric('bill_total', { precision: 10, scale: 2 }),
    billPhotoId: uuid('bill_photo_id').references(() => groceryBillPhotos.id, { onDelete: 'restrict' }),
    /** [{ orderItemId, quantity }] bought on this bill. */
    itemsFound: jsonb('items_found')
      .$type<GroceryPurchaseItem[]>()
      .default(sql`'[]'::jsonb`)
      .notNull(),
    /** [{ orderItemId, quantity }] this shop did not have. */
    itemsMissing: jsonb('items_missing')
      .$type<GroceryPurchaseItem[]>()
      .default(sql`'[]'::jsonb`)
      .notNull(),
    paymentMethod: varchar('payment_method', { length: 30 }).default('rider_upi').notNull(),
    upiReference: varchar('upi_reference', { length: 100 }),
    reimbursementStatus: reimbursementStatusEnum('reimbursement_status').default('pending').notNull(),
    reimbursedAt: timestamp('reimbursed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('grocery_purchases_order_id_idx').on(table.orderId),
    index('grocery_purchases_rider_id_idx').on(table.riderId),
    uniqueIndex('grocery_purchases_bill_photo_id_idx').on(table.billPhotoId),
    index('grocery_purchases_reimbursement_status_idx').on(table.reimbursementStatus),
    check('grocery_purchases_bill_total_valid', sql`${table.billTotal} IS NULL OR ${table.billTotal} >= 0`),
    check(
      'grocery_purchases_shop_location_valid',
      sql`(${table.shopLatitude} IS NULL AND ${table.shopLongitude} IS NULL) OR (${table.shopLatitude} IS NOT NULL AND ${table.shopLongitude} IS NOT NULL AND ${table.shopLatitude} BETWEEN -90 AND 90 AND ${table.shopLongitude} BETWEEN -180 AND 180)`,
    ),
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

export const productsRelations = relations(products, ({ one }) => ({
  category: one(productCategories, {
    fields: [products.categoryId],
    references: [productCategories.id],
  }),
}));

export const kiranaShopsRelations = relations(kiranaShops, ({ many }) => ({
  purchases: many(groceryPurchases),
}));

export const groceryPurchasesRelations = relations(groceryPurchases, ({ one }) => ({
  order: one(orders, {
    fields: [groceryPurchases.orderId],
    references: [orders.id],
  }),
  rider: one(riders, {
    fields: [groceryPurchases.riderId],
    references: [riders.id],
  }),
  kiranaShop: one(kiranaShops, {
    fields: [groceryPurchases.kiranaShopId],
    references: [kiranaShops.id],
  }),
  billPhoto: one(groceryBillPhotos, {
    fields: [groceryPurchases.billPhotoId],
    references: [groceryBillPhotos.id],
  }),
}));
