# Fleet24: adding a Grocery vertical (Blinkit-style) next to Restaurants

Status: the schema and the customer APIs (catalogue, cart, checkout) are built. Checkout is switched
off until the rider app and finance are ready. Rider shopping APIs are built; see step 5.
The rest is a proposal.

## Owner decisions (19 Dec 2026)

- **No dark stores.** Riders buy items from nearby kirana shops for the customer
  (rider-shopper model). Kiranas are not app partners.
- **One active order per section:** a customer can have one active restaurant order and one
  active grocery order at the same time.
- **Food and grocery stay separate:** separate carts, separate orders, separate riders.

- **Fixed price:** the customer pays exactly what the app showed. Fleet24 absorbs any difference
  from the kirana bill.
- **Item not found:** the rider gets it from another nearby shop; the delivery may be later.
- **No fixed time promise:** the ETA is computed live from rider-to-shop distance, shopping time
  and shop-to-customer distance.
- **Delivery charge:** distance-based, the same rule as food.
- **Rider pays the shop with their own UPI.** Paying the rider back is handled later.

Because of these, the stock-per-store parts below (`store_inventory`, `inventory_movements`,
reservations, dark-store serviceability, picker app) are **replaced** by:

- Fleet24's own product catalogue with **fixed selling prices** (not backed by real stock).
- One Fleet24 "Grocery" outlet per service zone (`vertical = 'grocery'`), so orders, dispatch and
  tracking keep working without modelling each kirana as a partner.
- `grocery_purchases`, **one row per shop bill, so an order can have several** (an item may come
  from a second shop): rider, shop name, address and location, bill total, bill photo, items
  found/missing, payment method, UPI reference, reimbursement status. Fleet24's gain or loss on an
  order is the customer's item total minus the sum of its bills.
- `kirana_shops` (name, location, active): the ETA needs real shop locations.

Built as a proposal, still to be confirmed by the owner: the shop is not known at checkout, so the
delivery charge is measured from the nearest active `kirana_shops` entry, falling back to the
grocery outlet. The rule lives in one function, `GroceryCartService.feeReference`. The charge is
locked on the order at checkout. The live cart ETA is `null` without an active kirana shop
or an available rider near it.

The rest of this document is the original dark-store proposal, kept for reference where it
still applies (vertical field, catalogue, shared cart/checkout, customer app switch, admin filter).

## Goal

One platform, two sections the customer can switch between: **Food** (restaurants, as today) and
**Grocery** (quick commerce from Fleet24 dark stores). The existing restaurant code stays.
Everything common is shared: login, addresses, cart engine, checkout, payments, riders, dispatch,
live tracking, maps, promotions, finance and admin. Grocery only adds what is truly different:
a product catalogue, stock per store, picking and packing, and store serviceability.

## Key design decision: a dark store is an outlet

Today every order, cart and delivery points to `restaurant_outlets`:

- `orders.outlet_id` (NOT NULL) → `restaurant_outlets.id`
- `customer_carts.outlet_id` → `restaurant_outlets.id`
- dispatch and tracking pick up from the outlet's location

So the cheapest shared model is to make a **dark store a kind of outlet**, instead of a new
parallel "store" table:

- Add `vertical` (`restaurant` | `grocery`, default `restaurant`) to `restaurants` and `restaurant_outlets`.
- Fleet24 itself is the "restaurant" (brand) row for its dark stores, e.g. "Fleet24 Mart".
- Each dark store is an outlet with `vertical = 'grocery'`, its own address, hours and service zone.

Result: dispatch, rider app, live tracking, maps, payments, refunds, finance and admin order pages
keep working for grocery orders with **no changes**. Only the item side differs.

Later rename (optional, non-breaking): expose "outlet" as "store" in the APIs and admin.

## Data model changes (Drizzle, `backend/src/database/schema/`)

### Shared tables: small changes

| Table | Change |
|---|---|
| `restaurants`, `restaurant_outlets` | add `vertical` enum, default `restaurant` |
| `orders` | add `vertical` (copied from the outlet at checkout, for fast filtering) |
| `order_items` | `menu_item_id` was already nullable (`ON DELETE SET NULL`); add nullable `product_id` the same way. CHECK **at most one** is set: "exactly one" would fail on old orders and block deleting a dish that was ever ordered. The name/price snapshot columns are the record for both |
| `customer_carts` | one cart **per customer per vertical**: unique `(customer_id, vertical)` instead of `(customer_id)` |
| `cart_items` | `menu_item_id` becomes nullable, add nullable `product_id`; CHECK **exactly one** is set (both cascade on delete) |
| `orders_single_active_per_customer_idx` | decide: keep one active order per customer, or allow one per vertical (recommended: one per vertical) |
| order status enum | reuse as is. For grocery, `preparing` = picking, `ready_for_pickup` = packed |

### New grocery tables

| Table | Purpose |
|---|---|
| `product_categories` | tree: Fruits & Vegetables → Fresh Fruits; image, sort order |
| `products` | central catalogue: name, brand, pack size and unit (500 g, 1 L), MRP, selling price, GST rate, barcode/EAN, images, veg flag, `is_active` |
| `store_inventory` | stock **per outlet per product**: `on_hand`, `reserved`, `low_stock_threshold`, per-store price override, `is_listed` |
| `inventory_movements` | append-only ledger: restock, sale, reservation, release, damage, manual adjustment (who, why) |
| `picklists` | one per grocery order: picker, started/finished times, missing items |

Stock rules:

- Add to cart: check `on_hand - reserved` (soft check only).
- Payment success / order placed: **reserve** in the same transaction as the order (row lock on `store_inventory`), like the existing cart concurrency handling.
- Delivered: reserved → sold (ledger rows). Cancelled / refunded: release the reservation.
- Item missing while picking: partial refund through the existing refunds flow.

## Backend modules (NestJS)

Reuse without change: `auth`, `users`, `geo`, `routing`, `riders`, `tracking`, `payments`,
`promotions`, `service-zones`, `media`, `feedback`, `admin` (audit and finance).

Small changes:

- `orders`: `CartService` and `OrdersService` accept a cart line that is either a menu item
  or a product. Pricing, delivery fee, taxes, coupons and idempotency stay shared.
  Branch only on "how do I price and validate this line" and "reserve stock at placement".
- `restaurants` / customer home: filter by `vertical`.

New modules:

| Module | Customer APIs | Admin / store APIs |
|---|---|---|
| `catalog` | `GET /grocery/categories`, `GET /grocery/products?category=&q=`, `GET /grocery/products/:id` | CRUD products and categories, bulk CSV import, images through `media` |
| `inventory` | (stock shown inside product responses for the serving store) | set stock, restock, adjust with reason, low-stock list, ledger |
| `dark-stores` | `GET /grocery/serviceability?lat=&lng=` → serving store, ETA, open/closed | create store (an outlet with `vertical=grocery`), zone radius, hours |
| `picking` | – | store staff: queue of paid orders, start picking, mark item picked/missing, mark packed → triggers existing dispatch |
| `grocery-home` | `GET /grocery/home` sections (banners, categories, "bestsellers") | manage sections, like `customer-home` |

Serviceability: the customer is served by the nearest open grocery outlet whose zone contains
their location (reuse `geo` and `service-zones`). The cart is locked to that store.

## Customer app (`customer-app/`)

- Top of Home: a **Food | Grocery** switch (segmented control). The choice is remembered.
- Food: current screens, unchanged.
- Grocery screens (new): Grocery home (categories grid, banners), Category listing with
  product grid, Product detail, Search, and quantity steppers on every product card.
- Cart: one cart per vertical. The cart tab shows the cart of the active section
  (or both, stacked). Checkout, payment, order tracking and order history are **shared**
  screens; they read `vertical` to show "store" or "restaurant" wording.
- Header shows the delivery promise from `/grocery/serviceability` ("Delivery in N min" only
  from real data; "Not serviceable here yet" otherwise).

## Rider app (`rider-app/`)

Almost no change: a grocery pickup is a normal pickup from an outlet. Show the store name and a
"packed bag" count instead of restaurant wording when `vertical = grocery`.

## Store staff (picker / packer)

Option A (recommended to start): a **Store mode** inside `restaurant-app/` for grocery outlets:
order queue → pick list with item images and barcodes → mark missing → packed.
Option B later: a separate lightweight picker app with barcode scanning.

## Admin dashboard (`admin-dashboard/`)

- Global **vertical filter** (All / Food / Grocery) on Overview, Orders, Dispatch, Finance.
- New sections: Products & Categories, Inventory (per store, low stock, adjustments, ledger),
  Dark stores (create, zone, hours), Grocery home sections.
- Restaurants section stays as is (hide grocery outlets there).

## Build order (each step shippable)

1. **Schema** (done): migration `0034_grocery_vertical_schema`, following the owner decisions above:
   `vertical` columns, `product_categories`, `products`, `kirana_shops`, `grocery_purchases`, and product lines on orders and carts. No stock tables.
   The migration is hand-written: Drizzle snapshots stop at 0014, so `db:generate` would re-create existing objects.
   Seed: one "Fleet24 Grocery" outlet and 20 sample products; `kirana_shops` is left empty until real shops are added.
   Existing food cart code and customer restaurant discovery are scoped to `vertical = 'restaurant'`.
   Bill photos are private (migration `0035_grocery_bill_photos`), not in the public `media_assets`.
2. **Customer catalogue APIs** (done): `GET /grocery/home`, `/categories`, `/products`, `/products/:id`. Admin CRUD is still to do.
3. **Cart and checkout** (done, checkout off): `GET`/`DELETE /grocery/cart`, `PUT /grocery/cart/items/:productId`, `POST /grocery/orders`.
   Active-order checks are per vertical, and the acceptance timeout never auto-cancels a grocery order.
   `GROCERY_CHECKOUT_ENABLED` (default `false`) must stay off until the rider app can shop and finance handles grocery (see step 5).
4. **Customer app**: Food/Grocery switch and grocery browsing, cart and checkout reuse.
5. **Rider shopping APIs** (done; replaces the picking flow): payment confirms the order and dispatch assigns a rider near the shop.
   The rider starts (`/arrived`), saves one purchase per shop (`PUT /riders/orders/:orderId/grocery/purchases/:purchaseId`) and finishes (`/pickup`), which is refused while items are missing.
   Still open before checkout is switched on: keep Fleet24 Grocery out of restaurant settlements and delivery credits,
   repay riders for bills, record item total minus bills, and decide what happens when an item cannot be found anywhere.
6. **Admin**: vertical filter, products, inventory, stores.
7. **Rider app** wording tweaks, then a pilot with one dark store in Knowledge Park.

## Open decisions for the owner

All answered; see "Owner decisions" at the top. Original questions, for reference:

1. Own dark stores (Blinkit model) or partner kirana shops? This plan assumes own dark stores; kirana partners would reuse the restaurant onboarding flow instead.
2. One active order per customer overall, or one per section?
3. Delivery promise at launch: 10 minutes (needs a store within roughly 2 km) or 20–30 minutes.
4. Food and grocery in one cart at checkout? Recommended: no (separate carts, separate orders, separate riders).
