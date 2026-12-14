# Realtime, dispatch and payments

## Event contract

`backend/src/tracking/tracking.gateway.ts` serves /tracking and validates socket authentication. Connections can join rider and outlet rooms. `handleSubscribe` and `handleSubscribeOutlet` check order/outlet scope before joining. Client subscription messages are subscribe:delivery and unsubscribe:delivery with orderId, and subscribe:outlet and unsubscribe:outlet with outletId. Acknowledgments are delivery.subscribed, delivery.unsubscribed, outlet.subscribed and outlet.unsubscribed. See `tracking.constants.ts` for the payload fields and `TrackingPublisherService` for broadcast calls.

| Server event | Producer and payload | Consumer |
| --- | --- | --- |
| order.created | Payments finalization. Order/outlet IDs, number, placement time, amount, item count and optional lines | RestaurantOrdersScreen |
| delivery.assigned | RiderAssignmentService, after commit. Order, delivery and rider IDs, trip distance, assignment time and outlet name/address | Assigned rider's private room |
| delivery.rider.assigned | Assignment service. Order/delivery IDs, rider summary and assignment timestamp | DeliveryTrackingScreen |
| delivery.location.updated | RidersService. Order/delivery IDs, coordinates, timing and optional telemetry | DeliveryTrackingScreen |
| delivery.status.updated | RiderOffersService. Order/delivery IDs, delivery and order statuses, timestamp and optional message | Customer tracking and restaurant refresh listener |
| delivery.completed | RiderOffersService. Order/delivery IDs, completion time and message | DeliveryTrackingScreen |
| delivery.cancelled | Customer/admin cancellation paths. Order ID, optional delivery ID/reason and timestamp | DeliveryTrackingScreen |
| delivery.error | TrackingGateway. Code, message and optional order ID | DeliveryTrackingScreen |

## Dispatch and location

## Direct assignment and recovery

There are no offers, acceptance or claiming. An accepted order (`confirmed`, again at `ready_for_pickup`, and by the worker while unassigned) is given to the nearest eligible rider by `RiderAssignmentService.assignOrder`.

- **One transaction, one lock order** (orders -> deliveries -> riders; payment capture, checkout, cart, address and cancel flows take the customer row before orders). The nearest five candidates are locked in id order, re-checked under the lock, one capacity slot is reserved and the delivery is written as `accepted`. A repeated or concurrent dispatch returns the existing assignment unchanged.
- **Eligibility:** approved, not suspended, available, capacity free, location no older than 300 s, within the admin pickup radius and a service zone. A rider whose attempt on that order is `rejected` or `expired` is never given it again (withdrawn legacy offers do not count).
- **No rider:** the delivery stays `unassigned` with a reason; the worker retries every 10 s.
- **Recovery before pickup** (`releaseDelivery`): the rider says they cannot deliver (`POST /riders/orders/:id/reject`), or the worker finds them unapproved, suspended, offline, or silent for 10 minutes (server receive time, 2 minute grace). Capacity is freed once and the order returns to dispatch.
- **After pickup:** never reassigned or completed automatically. `GET /admin/dashboard/stale-tracking` lists picked-up deliveries with no location for 10 minutes (last location time and status) and the admin overview shows them for a person to resolve. There is no manual reassignment to a chosen rider.
- **Local testing only:** `DEV_RELAXED_DISPATCH=true` with `NODE_ENV=development` accepts old or distant rider locations and disables the silent-rider release. It never relaxes the released-rider exclusion. Production refuses to start with it.
- **Older rider builds:** the offers and available-pool endpoints return empty lists, claim returns 410, accept only confirms an existing assignment.

## Cart adds are idempotent

`POST /cart/items` accepts an optional `mutationId` (UUID). The record in `cart_mutations` (per customer) is written in the same transaction as the change, so a re-sent id never adds twice; a different payload under the same id is refused with 422. The customer app re-sends an unconfirmed add or guest-cart item with the same id and never infers success from quantities. Records are not pruned.

`OfferExpirationWorker.handleCron` (name kept) runs every ten seconds: it re-dispatches any leftover `assigned` row from the old offer model, releases unreachable or ineligible riders before pickup, then retries up to ten cooled-down unassigned deliveries. Row locks and status re-checks make repeated or multi-instance runs harmless.

`rider-app/src/services/locationService.ts` configures native foreground updates at 5 seconds/5 meters during delivery and 10 seconds/15 meters otherwise. It configures native background updates at 5 seconds/5 meters during delivery and 12 seconds/15 meters otherwise. `backgroundLocationTask.ts` handles background callbacks. OS permission and scheduling determine actual cadence. Browser geolocation is a separate path. `RidersService.updateLocation` rejects samples older than ten minutes or over one minute in the future when capture time is provided. Source inspection confirms a native task path, with physical-device operation unverified.

## Money and retry boundaries

- `PaymentsService.createPaymentSession` prepares Razorpay checkout. `verifyPayment` and `handleWebhook` validate signatures and use transactional state changes before publishing placement. Raw webhook bodies come from `main.ts`. Payment and fulfillment have separate states.
- `PaymentsService.initiateOrderRefund` locks the payment row to reserve the refund before calling the provider. `RefundReconciliationService.claimEligibleRefunds` claims with SKIP LOCKED and a lease. The default batch is 20 with a 90-second lease. Reconciliation caps automatic attempts at five and can escalate to manual review. `RefundReconciliationWorker` runs every two minutes.
- `RiderOffersService.completeDelivery` and `confirmDeliveryByCustomer` lock the order, then the delivery, then the rider, and apply completion once. There is no delivery OTP. Earnings/ledger writes use per-delivery idempotency keys.
- `FinancialSettingsService` owns versioned fee and payout calculations and monthly restaurant credit blocks. `consumeRestaurantDeliveryCredit` locks the credit block during consumption. `FinancialSettingsScheduledWorker` promotes due settings every minute. Read the active settings and stored order/earning amounts when reconciling historical values.

## Assignment and concurrency
Candidate ranking: distance first, then fewer active orders, then rider id.

See "Direct assignment and recovery" above for the transaction.

`RiderOffersService` handles arrival, pickup (requires `ready_for_pickup`), arrival at the customer and completion, each with ownership checks.

## Geographic decision points
| Path | Measurement |
|---|---|
| Coordinate parsing and radius | `backend/src/common/utils/geo.ts:39–164`: numeric and range validation, great-circle Haversine, configured outlet radius and fixed pickup threshold. |
| Public discovery | `backend/src/restaurants/menus.service.ts:348–369`: outlet radius eligibility and distance display when coordinates are supplied. Customer Home composes this outlet set. |
| Checkout | `backend/src/orders/orders.service.ts:136–144`: authoritative outlet/address radius check. |
| Assignment | `backend/src/riders/rider-assignment.service.ts:114–231,424–450`: rectangular degree prefilter, exact Haversine rider-to-outlet eligibility, separate Haversine delivery leg. |
| Device movement | `rider-app/src/services/locationService.ts:694+`: local Haversine movement calculation, separate from backend service area enforcement. |

None of these checks measures a route along roads. Map directions and GPS display are distinct from an authoritative server eligibility calculation.

## Payment and finance boundaries
- `PaymentsService.createPaymentSession` (`backend/src/payments/payments.service.ts:177–290`) validates ownership, reuses provider checkout where applicable, and persists payment attempt metadata. `verifyPayment` (291–503) checks callback and provider state; authorization/signature alone does not prove capture. Capture transaction at 385 writes payment and places the order, with post-commit notification at 486.
- `handleWebhook` (504–731) authenticates the raw payload, uses event identity for deduplication and reconciles provider payment/refund events. Compare both capture entry paths when changing replay handling; event-ID dedupe and order placement guards solve different races.
- `initiateOrderRefund` (804–1030+) reserves an idempotent refund operation inside the short transaction at 812, calls Razorpay outside it with X-Refund-Idempotency at 1003, and records outcome afterward. `RefundReconciliationService.claimEligibleRefunds` (`backend/src/payments/refund-reconciliation.service.ts:52–55,166,245`) leases eligible records and reconciles provider outcomes; the cron runs every two minutes. Inspect manual review flags and provider references on the refund row, not merely order status.
- Delivery completion (customer confirm or rider mark-delivered, via `finalizeDelivery`) calls the earnings engine with persisted delivery distance (`backend/src/riders/rider-offers.service.ts:1141–1306`). Settlement/payout and ledger schemas are covered in [database](02-backend-and-database.md); a workflow status or reference alone does not establish bank confirmation.
