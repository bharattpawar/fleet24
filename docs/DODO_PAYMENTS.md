# Online payments with Dodo Payments

Fleet24 takes customer payments through Dodo Payments' hosted checkout. Razorpay is kept only so
payments and refunds that started on Razorpay before the switch can finish.

## Before going live: approval and business fit

Dodo Payments is a Merchant of Record. Its published policies list **physical goods, in-person
services and multi-vendor / marketplace businesses** as not supported, and it pays out **only to
the merchant's own verified bank account**. Fleet24 (restaurant food delivered by riders, many
restaurants) falls in those categories.

- Test mode works without approval. **Live payments need Dodo to approve the business.** Describe
  Fleet24 to Dodo truthfully (food delivery marketplace) and get their written confirmation before
  taking real money. If Dodo declines, live payments cannot be enabled with Dodo.
- Dodo's product tax categories are `digital_products`, `saas`, `e_book`, `edtech` and
  `live_tutoring`. None of them describes food delivery. Ask Dodo which one they want before
  creating the live product (`pnpm dodo:setup` makes you choose; nothing is defaulted).
- Restaurant settlements and rider payouts are **not** paid by Dodo. Keep using Admin → Finance →
  "Record bank payment" with the bank UTR after paying from your own bank.

## How a payment flows

1. The customer places an order: it is saved as `pending_payment`.
2. The app calls `POST /api/v1/orders/:orderId/payment-session` with `{ returnUrl }` (its deep
   link). The backend creates a Dodo checkout session with the **amount from the database**
   (one `pay what you want` product, amount in paise), and returns only `checkoutUrl`.
3. The app opens `checkoutUrl` in an in-app browser session (Android, iOS, web).
4. Dodo sends the customer to `GET /api/v1/payments/dodo/return`, which checks the payment with
   Dodo server-to-server and redirects to the app deep link with `?orderId&status=`.
5. The app calls `POST /api/v1/payments/orders/:orderId/sync` (a few times, briefly) and shows
   the result. **The order is placed only after Dodo's API reports the payment `succeeded` with
   the right amount, currency and order** — via the webhook, this status check, or the
   background job. The redirect alone never places an order.
6. `POST /api/v1/payments/dodo/webhook` receives `payment.*` and `refund.*` events, verifies the
   Standard Webhooks signature, de-duplicates by `webhook-id`, and re-reads the payment from
   Dodo (so late or out-of-order events cannot undo a success).
7. Every 2 minutes a job re-checks pending Dodo payments (missed webhooks, closed apps) and marks
   checkouts older than `DODO_CHECKOUT_EXPIRY_MINUTES` as `expired`. An expired or failed order
   can be paid again from Orders, and a late success on an old checkout is still honoured.

Safety rules in the code:

- One payment row per order; finalisation locks the customer and moves `pending_payment →
  placed` exactly once (existing `finalizeCapturedPayment`). A captured payment is never
  downgraded by a later failed/cancelled event.
- Two taps on Pay open the same checkout (advisory lock + reuse within 20 minutes).
- A second successful payment for an already-paid order (two checkout tabs) is refunded in full
  automatically with idempotency key `fleet24-dup-<payment_id>`, recorded on the payment and in
  the activity log (`duplicate_payment_refund`). If Dodo refuses or cannot be reached, the log
  says so and it must be refunded by hand.
- An amount/currency mismatch is never fulfilled: logged as `payment_amount_mismatch` and shown
  to the customer as "under review".
- Refunds use the gateway that took the payment (Dodo for new payments, Razorpay for old ones),
  with the existing reservation, idempotency key, retries, and manual review. A Dodo refund
  reported `failed` goes to manual review.

## Environment variables (backend only)

| Variable | Test | Live |
| --- | --- | --- |
| `DODO_PAYMENTS_ENVIRONMENT` | `test_mode` | `live_mode` |
| `DODO_PAYMENTS_API_KEY` | test API key | live API key |
| `DODO_PAYMENTS_WEBHOOK_KEY` | test webhook signing secret | live webhook signing secret |
| `DODO_ORDER_PRODUCT_ID` | product created in test mode | product created in live mode |
| `PUBLIC_API_BASE_URL` | public https URL of the backend (a tunnel such as ngrok for a laptop) | `https://<your api domain>` |
| `DODO_CHECKOUT_EXPIRY_MINUTES` | optional, default 60 | same |
| `PAYMENT_RETURN_URL_ALLOWLIST` | add `https://<web app origin>` for the web app | same |

In production the backend refuses to start without the four Dodo values and an https
`PUBLIC_API_BASE_URL`. Never put any of these in the apps or the admin dashboard. Never commit a
real `.env`.

## Dodo dashboard setup (do it once in test mode, again in live mode)

1. **API key**: Developer → API Keys → create a key → `DODO_PAYMENTS_API_KEY`.
2. **Product**: run `pnpm dodo:setup --tax-category <category Dodo approved>` in `backend/` with
   the key set. Put the printed id in `DODO_ORDER_PRODUCT_ID`. (Or create it in the dashboard:
   one-time price, INR, "Pay what you want" on, minimum ₹1, tax inclusive.)
3. **Webhook**: Developer → Webhooks → add endpoint
   `<PUBLIC_API_BASE_URL>/api/v1/payments/dodo/webhook`, subscribe to `payment.succeeded`,
   `payment.failed`, `payment.cancelled`, `payment.processing`, `refund.succeeded`,
   `refund.failed`. Copy its signing secret → `DODO_PAYMENTS_WEBHOOK_KEY`.
4. Enable UPI and cards (debit/credit) for INR in the payment methods settings.
5. Run migrations (`pnpm db:migrate`, adds payment statuses `cancelled` and `expired`) and
   restart the backend.

Test in test mode with Dodo's test cards / UPI test ids; check the order turns `placed`, then
try a failed payment, closing the checkout, paying twice from two tabs, and a refund from Admin.

## Moving from Razorpay (in-flight payments)

- Old Razorpay payments and refunds stay readable in Admin (provider column shows `razorpay`).
- Keep `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` and the Razorpay
  webhook (`/api/v1/payments/webhook`) configured until no Razorpay payment is pending and no
  Razorpay refund is pending or under review. Then remove the keys and the webhook.
- When a customer pays an order whose checkout had started on Razorpay, the backend first asks
  Razorpay whether that order was already paid; if so it refuses a second (Dodo) checkout and
  the Razorpay webhook completes the order. Otherwise the payment row moves to Dodo and the old
  Razorpay order id is kept in `raw_response_metadata.legacyProvider`.
- If Razorpay still captures that old order later, the order is **not** finalised twice: the
  activity log gets `legacy_razorpay_capture_after_switch` and that Razorpay payment must be
  refunded by hand from the Razorpay dashboard.
- Removed: the Razorpay checkout page (`/payments/checkout/:orderId`), `/payments/verify` and
  `/payments/redirect-callback`. App builds that still call them can no longer pay; ship the new
  app build before switching the backend.

## Limitations to know before live

- Dodo business approval (see the top) is required and may not be granted for this business.
- Dodo refunds are created against the order product with an amount; Dodo may apply its own
  rules on refund timing and fees.
- Settlements/payouts to restaurants and riders remain manual.
- The redirect page is public; it only reads status from Dodo, at most once per 5 seconds per
  order, and only redirects to allowlisted app URLs.
