# Fleet24: adding Grocery next to Restaurants

Updated 21 Dec 2026. This replaces two earlier plans: dark stores, and riders buying from kirana
shops with their own UPI. Both are in this file's git history.

## Owner decisions

- **Grocery works exactly like the restaurant side.** A grocery shop is a partner, with its own
  app login and onboarding details, the same as a restaurant.
- **The shop packs the order.** A customer's order appears to that shop, which packs it and marks
  it ready.
- **The rider is notified only when the order is ready.** The nearest rider collects the packed
  order and delivers it.
- **Food and Grocery are two sections** in the customer app, with separate carts and orders.
- **One shop per cart, any number of active orders:** a cart holds items from exactly one shop (restaurant or grocery); adding from another shop is refused with `CART_OUTLET_CONFLICT` and the app offers to clear the cart. Once an order is placed the cart is empty, and a customer may have several active orders at once (migration 0035 drops the unique index).
- **Payments come last**, and will work as they do for restaurants. No payment work now.

### Assumptions, to confirm with the owner

1. Each shop manages its own items and prices, like a restaurant menu.
2. The existing restaurant app also serves grocery shops, in a grocery mode. No new app.

### Decisions that no longer apply

Fleet24's own catalogue and fixed prices, Fleet24 absorbing the bill difference, buying a missing
item from another shop, the 10 minute shopping time, riders paying by UPI, bill photos and rider
reimbursement.

## Design

A grocery shop is a `restaurants` row with its `restaurant_outlets`, marked `vertical = 'grocery'`.
It uses the same onboarding, approval, login, menu, order, dispatch, tracking and admin code as a
restaurant. Grocery adds a label and a few differences, not a parallel system.

| Area | Reused as is | Grocery difference |
|---|---|---|
| Partner | onboarding, documents, approval, login, outlets, hours, service zones | partner type chosen at registration; FSSAI and other document rules follow the existing process |
| Items | `menu_categories`, `menu_items`, outlet overrides, discounts, availability | optional pack size text, such as "500 g" |
| Cart and orders | cart, pricing, checkout, status flow, acceptance and its timeout, cancellation | one cart per section (one shop each); no limit on active orders |
| Shop's order screen | accept, preparing, ready | worded "Packing" and "Packed" |
| Dispatch | nearest rider, offers, tracking | starts only at `ready_for_pickup` for grocery |
| Delivery fee, ETA, coupons, finance | same rules, measured from the shop's outlet | ETA must allow for the rider being found after packing |
| Admin | restaurants, orders, dispatch, finance | section filter and label |

If a shop runs out of an item, it is handled as a restaurant handles it today.

## Database

Keep from the earlier work: the `vertical` columns and one cart per customer per section (each
cart holds one shop). There is no limit on active orders per customer.

Remove: `product_categories`, `products`, `grocery_purchases`, `kirana_shops`, the bill photo
table, the `product_id` links on cart and order items, and the grocery shopping time setting.
`menu_item_id` goes back to its original rules. Migrations 0034 and 0035 were never released, so
they are rewritten instead of being followed by new ones.

Add: optional pack size text on `menu_items`.

## Build order

1. Backend: simplify the schema, let a partner register as a grocery shop, add the section filter
   to discovery, cart, orders and partner APIs, and start grocery dispatch at `ready_for_pickup`.
2. Customer app: the Grocery section lists nearby grocery shops, then a shop's items, using the
   restaurant APIs. Separate grocery cart.
3. Restaurant app: grocery mode for registration, items and orders.
4. Rider app and admin: Grocery label and filter.
5. Payments, last. Grocery checkout stays off until then.
