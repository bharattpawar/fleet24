# Fleet24 accounting model: current state, intended model, impact

Status: **analysis only. No historical financial record has been changed.** Items marked *Decision* need the owner's input before any code or data change.

## 1. What the ledger records today

`financial_ledger` is written only by admin actions:

| Entry type | Written when |
| --- | --- |
| `rider_delivery_earning` | delivery completed (₹30 default) |
| `rider_payout` | rider payout processed |
| `restaurant_settlement` | settlement processed |
| `restaurant_commission_debit` | settlement processed |

The enum also defines `order_payment`, `customer_refund_debit`, `restaurant_order_credit`, `rider_incentive`, `*_reversal` and `manual_adjustment`, but **nothing writes them**. Customer money in and out lives only in `payments` and `refunds`. The admin overview adds the three sources together (payments, refunds, ledger) at read time.

So the ledger is an **operational log of payables and payouts, not a double-entry book**. Nothing balances against it.

## 2. Intended model (proposed, for owner approval)

1. **Cash in:** one `order_payment` credit per captured payment, written in the same transaction that marks the payment captured (webhook handler), keyed by payment id.
2. **Cash out to customers:** one `customer_refund_debit` per processed refund, written in the same transaction that marks the refund processed, keyed by refund id.
3. **Restaurant payable:** item total of a delivered order minus commission, settled through `restaurant_settlements` (now claim-based, see section 4). Tax and delivery fee are platform-side.
4. **Rider earning:** `rider_delivery_earning` at completion (already so).
5. **Commission rate:** snapshot at delivery time on the order (or its settlement row), so changing settings never alters past orders.

*Decision A:* does the platform keep delivery fee and GST, or is any of it passed to the restaurant? The code treats both as platform-side.
*Decision B:* is a refund of a delivered order always charged to the restaurant, or only when the restaurant is at fault? Today (and in the fix) every processed refund of a delivered order is charged to the restaurant up to the item total.

## 3. Impact on existing records (read-only check of the shared test database)

| Table | Rows |
| --- | --- |
| restaurant_settlements | 0 |
| financial_ledger | 1 (`rider_delivery_earning`) |
| refunds | 0 |
| rider_payouts | 0 |
| payments | 6 (5 pending, 1 captured) |

No restaurant has ever been settled, no refund exists, nothing was paid out. **The historical impact of every issue below is nil on this database.** A backfill of `order_payment` for the one captured payment would be a single row; it is not needed for staging and was not done.

## 4. What changed in code (migration 0033, not applied anywhere shared)

- `restaurant_settlement_orders`: primary key on `order_id`, so an order is in at most one live settlement.
- `restaurant_settlement_refund_claims`: records how much of each refund was already deducted; claims never exceed the refund, nor an order's item total.
- Refunds are deducted only for **delivered** orders of that restaurant, including a refund processed after its order was already settled (it comes off the next settlement). Refunds of cancelled or rejected orders are never deducted (the restaurant never got that money).
- Periods are `[start, end)`; date-only means UTC midnight; send `+05:30` for an India day.
- Settlement generation runs under a per-restaurant advisory lock; processing is compare-and-set from `approved`; a failed settlement releases its orders and claims.
- Commission is computed per order (a fixed per-order amount is charged once per order, not once per settlement).

## 5. Still open (not changed)

- Commission uses the settings active when the settlement is generated, not when the order was delivered. Fix needs a snapshot column (additive migration) and a backfill decision. Impact today: none (no settlements).
- The extra delivery-credit fee debit is not deducted in settlement. *Decision C.*
- `order_payment` / `customer_refund_debit` ledger entries (section 2 items 1 and 2) are not written yet.
- Rider payouts share the same compare-and-set fix (done); riders' own refund/cancellation edge cases were not reviewed.
