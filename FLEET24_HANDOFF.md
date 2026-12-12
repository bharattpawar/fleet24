# Fleet24 — handoff for a new Claude Code session

Paste this file into the new chat (or put it at the repo root as `HANDOFF.md`). It covers
what Fleet24 is, how to run and test it, everything done in the previous session, what is
pending, and the rules to keep.

Last updated: 12 Dec 2026. GitHub `main` at `4b131c5`.

---

## 1. Project

Fleet24 is Bharat Pawar's Zomato-style food delivery app, being taken to production.

- Repo: `github.com/bharattpawar/fleet24` (public), branch `main`.
- Local path (Windows): `C:\Users\bhara\Desktop\Fleet24`.
- Owner replies in Hinglish; answer in the same style.

Monorepo, **pnpm per app** (no root workspace):

| App | Stack | Notes |
| --- | --- | --- |
| `backend` | NestJS, Drizzle ORM, PostgreSQL (Supabase for testing), Socket.IO | API prefix `/api/v1` |
| `admin-dashboard` | Vite + React + react-query, vitest | Operations console |
| `customer-app` | Expo SDK 58, React Native 0.88 | jest tests |
| `rider-app` | Expo SDK 58, RN 0.88 | tests via `node --test` (`pnpm test`), **not jest** |
| `restaurant-app` | Expo SDK 58, RN 0.88 | tests via `node --test` (`pnpm test`), **not jest** |

Business facts the owner has stated:

- Riders are the owner's own local employees.
- Delivery OTP was dropped: an order completes when the customer taps "I got my order".
- Google Cloud (Routes API, OAuth, etc.) is already set up on a new Gmail account.
- The Supabase DB in `backend/.env` is a **testing** DB (OK to seed demo data).
- Phone-OTP SMS provider is **not** set up yet ("uski api leni h"). Leave phone OTP as is.
- Customer payments moved from Razorpay to **Dodo Payments**, test mode first.

## 2. Running and testing

Backend:

```
cd backend
pnpm install
pnpm db:migrate              # migrations up to 0028
pnpm start:dev
pnpm typecheck && pnpm test  # DB integration specs need DATABASE_URL to a migrated DB
pnpm lint
```

- `NODE_ENV` is **required** (no default). Use `development` locally and `production` on servers.
  Production refuses to start without: `JWT_ACCESS_SECRET` (≥32 chars), `CORS_ORIGINS`,
  `GOOGLE_CLIENT_IDS`, `DODO_PAYMENTS_API_KEY`, `DODO_PAYMENTS_WEBHOOK_KEY`,
  `DODO_ORDER_PRODUCT_ID`, and an https `PUBLIC_API_BASE_URL`. It also needs
  `RAZORPAY_WEBHOOK_SECRET` if Razorpay keys are still set.
- Dev login shortcuts (`ALLOW_DEV_AUTH_BYPASS`, `DEV_FIXED_OTP`) work only in development. The
  server prints a loud warning when they are on.
- Integration specs that run on a real DB include OTP limits, financial concurrency, operations
  alerts, admin team and Dodo payments. To run them, point them at a migrated Postgres, for
  example `DATABASE_URL=postgresql://postgres@localhost:5433/fleet24_main NODE_ENV=test pnpm exec jest`.

Other apps:

- Admin: `npx tsc -b`, `npx vite build`, `npx vitest run`.
- Customer: `npx tsc --noEmit`, `npx jest`.
- Rider and restaurant: `npx tsc --noEmit`, `pnpm test`.

Baseline at `4b131c5`, all green:

| App | Result |
| --- | --- |
| Backend | 629 tests, 70 suites |
| Customer | 135 tests |
| Admin | 68 tests, build OK |
| Rider | 37 tests |
| Restaurant | 30 tests |

All 5 typechecks are clean.

Known pre-existing lint errors (not introduced by recent work, leave or fix separately):

- Backend: 25 errors, mostly unused vars in specs such as `payments.finalization.spec.ts`.
- Customer app: 1 error.

## 3. Work done in the previous session (chronological)

1. **Production-readiness review and major runtime bugs fixed**, except phone OTP. Committed
   and pushed by the owner.
2. **Google Routes fallback** (`21b1982`): checkout keeps working when Google Routes is down.
3. **Admin gaps filled** (`a972d9c`):
   - Payouts UI, auto-refresh, live dispatch map and delay alerts.
   - Customer block, ratings and complaints.
   - Admin team management and the activity (audit) log.
4. **Full review of `main` (`fb7008e`).** Findings:
   - All checks passed.
   - Medium, still open: rider location freshness trusts the phone clock (`capturedAt`).
   - Low, still open: `react-native` 0.88.0 vs 0.88.1 patch mismatch in rider and restaurant apps.
5. **Security fixes** (`3d52cbc`):
   - OTP attempt limit now holds under concurrency: an atomic attempt reservation plus a
     single-use claim, with a DB integration test (50 parallel guesses → exactly 5 checked).
   - `NODE_ENV` is required.
   - `import 'reflect-metadata'` added in `env.validation.ts`; without it, env numbers such as
     PORT broke.
   - `DEV_FIXED_OTP` is validated, and the dev-shortcut warning banner was added.
   - Unused `expo-notifications` removed from restaurant-app.
6. **Razorpay → Dodo Payments migration** (`cdb1a75`, `d8614cd`, `75b38c3`, `21929d9`, `4b131c5`).
   Details in §4.
7. **Pushed to GitHub `main`.** The session now has push access to `bharattpawar/fleet24`.

## 4. Dodo Payments integration (current payment system)

Full setup guide: `docs/DODO_PAYMENTS.md`. Key points:

**Compatibility warning.** Dodo is a Merchant of Record. Its policy excludes physical goods,
in-person services and multi-vendor marketplaces, and it pays out only to the merchant's own
bank account. Test mode works now. **Live mode needs written approval from Dodo**, with the
business described truthfully as a food delivery marketplace.

Dodo's tax categories are `digital_products`, `saas`, `e_book`, `edtech` and `live_tutoring`.
None fits food, so ask Dodo which one to use. Restaurant and rider payouts stay manual: Admin →
"Record bank payment" with the bank UTR.

**Backend files:**

- `backend/src/payments/dodo/dodo.gateway.ts`: thin wrapper over the SDK `dodopayments@2.65.0`.
  Covers checkout sessions, payment and session lookups, refunds and Standard Webhooks
  verification.
- `backend/src/payments/dodo/dodo-payments.service.ts`: `createSession`, `syncOrderPayment`,
  `applyDodoPayment`, `handleWebhook`, `reconcilePendingPayments`, and the return-page sync.
- `backend/src/payments/dodo/dodo-payments.worker.ts`: reconciliation job, every 2 minutes.
- `payments.service.ts`:
  - New `assertOrderPayable` and `isLegacyRazorpayOrderPaid`.
  - Provider dispatch for refunds: `canLookupGatewayRefunds`, `lookupGatewayRefunds`,
    `dispatchGatewayRefund`, `markRefundFailedAtGateway`.
  - `refund-reconciliation.service.ts` uses the same dispatch.
- Migration `0028_payment_status_cancelled_expired.sql` adds the `payment_status` values
  `cancelled` and `expired`. It is additive only.
- `backend/scripts/dodo-setup.ts` (`pnpm dodo:setup --tax-category <x>`) creates the
  pay-what-you-want INR product.

**Endpoints:**

| Method + path | Who | Purpose |
| --- | --- | --- |
| `POST /orders/:orderId/payment-session` (alias `POST /payments/orders/:orderId/session`) | customer | Body `{ returnUrl }`. Returns `{ provider:'dodo', checkoutUrl, sessionId, amount (paise), … }` |
| `POST /payments/orders/:orderId/sync` | customer | Asks Dodo, returns `{ outcome: placed\|conflict\|pending\|failed\|cancelled\|expired\|review }` |
| `POST /payments/dodo/webhook` | Dodo | Standard Webhooks signature, dedupe by `webhook-id` |
| `GET /payments/dodo/return` | public | Server-side sync, then a 303 redirect to the allowlisted app deep link with `?status&orderId` |
| `POST /admin/payments/reconcile-pending` | admin | Runs reconciliation now |
| `POST /payments/webhook` | Razorpay | **Legacy**, kept for in-flight Razorpay payments and refunds |

Removed: the Razorpay checkout page, `/payments/verify`, `/payments/redirect-callback`, and
`VerifyPaymentDto`.

**Safety rules (keep them):**

- The amount always comes from the DB order, never from the client. The order is placed only
  when Dodo's API reports `succeeded` with the expected amount, INR and the matching
  `fleet24_order_id`. A browser redirect alone never places an order.
- Every success path goes through the existing `finalizeCapturedPayment`. It takes the customer
  row lock, moves `pending_payment → placed` exactly once, and handles `payment_conflict`. A
  captured payment is never downgraded.
- Webhooks re-fetch the payment from Dodo, so late or out-of-order events are safe.
- Repeated taps reuse the open session for 20 minutes, under an advisory lock. Earlier sessions
  are kept in `raw_response_metadata.previousSessions` and reconciled.
- A duplicate successful payment is auto-refunded with key `fleet24-dup-<payment_id>` and logged
  as `duplicate_payment_refund`.
- An amount mismatch is never fulfilled: it is logged as `payment_amount_mismatch` and the
  outcome is `review`.
- Failed, cancelled or expired attempts keep the order payable, and a late success is still
  honoured.
- If Razorpay captures an order after it moved to Dodo, the audit log gets
  `legacy_razorpay_capture_after_switch` and the payment needs a manual refund.

**Env (backend only, never in the apps):**

- `DODO_PAYMENTS_ENVIRONMENT` (`test_mode`/`live_mode`)
- `DODO_PAYMENTS_API_KEY`
- `DODO_PAYMENTS_WEBHOOK_KEY`
- `DODO_ORDER_PRODUCT_ID`
- `PUBLIC_API_BASE_URL` (https; use an ngrok tunnel locally)
- `DODO_CHECKOUT_EXPIRY_MINUTES` (default 60)
- `PAYMENT_RETURN_URL_ALLOWLIST`: add the web app origin.
- Razorpay vars are optional (legacy only).

**Dodo dashboard (test mode):**

1. Create an API key.
2. Run `pnpm dodo:setup` to create the product.
3. Add a webhook `<PUBLIC_API_BASE_URL>/api/v1/payments/dodo/webhook` with the events
   `payment.succeeded/failed/cancelled/processing` and `refund.succeeded/failed`, then copy its
   signing secret.
4. Enable UPI and cards for INR.

**Apps:**

- Customer app:
  - `src/api/dodoCheckout.ts` (`runDodoCheckout`): creates the session, then calls
    `WebBrowser.openAuthSessionAsync(checkoutUrl, Linking.createURL('payment-callback'))`, then
    polls `/sync`.
  - Notices live in `CartScreen.notices.ts` and `OrdersScreen.notices.ts`.
  - Orders shows "PAYMENT CANCELLED" and "CHECKOUT EXPIRED" badges, and Pay Now comes back after
    a failed, cancelled or expired attempt.
  - Tests: `src/screens/CheckoutSafety.spec.ts`.
- Admin:
  - `OrderStatusBadge` has CANCELLED and EXPIRED payment cases.
  - The Transactions filter includes the new statuses.
  - Conflict screens use provider-neutral copy.
- Tests: `backend/src/payments/dodo/*.spec.ts`. The integration spec runs on a real DB with an
  in-memory fake Dodo and real webhook signatures.

**Not yet done for Dodo:**

- No end-to-end run against a real Dodo test account yet (keys were never used in the session).
- Live approval from Dodo.
- Retire the Razorpay keys and webhook once no Razorpay payments or refunds are pending.
- Ship the new customer app build before or with the backend switch. Old builds call the removed
  `/payments/verify`.

## 5. State of the owner's local machine (important)

At the time of handoff, `C:\Users\bhara\Desktop\Fleet24` was in this state:

- Branch `main` at `fb7008e`, **behind** GitHub `main` by the 6 commits above. Those commits are
  also on a local branch `dodo-migration`.
- **About 90 files with uncommitted local changes** across all 5 apps. Several are the same files
  the Dodo commits changed:
  - backend: `payments.service.ts`, `payments.controller.ts`, `env.validation.ts`,
    `.env.example`, `package.json`, `_journal.json`, and others;
  - customer-app: `CartScreen.tsx`, `OrdersScreen.tsx`.
- A stash `stash@{0}: "Fleet24 local work before hardcoded-values cleanup"`.

Bringing that local work onto the new `main` will likely conflict in the payment files. Do it
deliberately with the owner: commit the local work on a branch first, then merge or rebase onto
`origin/main`, resolving payments in favour of the Dodo flow unless the owner says otherwise.

## 6. Open items / backlog

- Phone OTP SMS provider (needs an SMS API; Twilio was suggested in `docs/PROVIDERS_TODO.md`).
- Payouts: `SandboxPayoutProvider` simulates success. Use manual UTR recording until a real payout
  provider (e.g. RazorpayX) is added. Dodo cannot do payouts.
- Rider location freshness depends on the phone clock (`capturedAt`). Use server receive time.
- `react-native` patch mismatch (0.88.0 vs 0.88.1) in rider and restaurant apps.
- 25 backend and 1 customer pre-existing eslint errors.
- Rate limiting was postponed earlier by the owner. The public `/payments/dodo/return` limits
  itself to one Dodo lookup per order every 5 s.

## 7. Rules for working in this repo

- **Preserve all local work.** Do not reset, clean, discard or overwrite uncommitted changes.
  Leave the existing stash untouched; do not apply or drop it.
- Never commit `.env` files, API keys or webhook secrets. Review staged diffs for secrets and
  unrelated changes before committing.
- Use small, focused commits. Push to `origin/main` without force-pushing.
- Run the typecheck and tests for every app you touch. Report pre-existing failures separately.
  Never disable tests to get a green run.
- Payments: never mark an order paid from a client redirect, and never invent successful
  payments, refunds or payouts.
- Migrations are additive only.
