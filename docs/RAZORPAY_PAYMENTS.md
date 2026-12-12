# Razorpay payments and MSG91 OTP

Customer checkout, payment verification, webhooks and refunds use Razorpay. OTP SMS uses
MSG91. Dodo credentials and a Dodo product are not required.

## Backend deployment

Set these environment variables in the hosting provider:

```env
NODE_ENV=production
RAZORPAY_MODE=live
RAZORPAY_KEY_ID=<live Razorpay key ID starting with rzp_live_>
RAZORPAY_KEY_SECRET=<live Razorpay key secret>
RAZORPAY_WEBHOOK_SECRET=<secret configured for the webhook>
PAYMENT_RETURN_URL_ALLOWLIST=fleet24://
SMS_PROVIDER=msg91
MSG91_AUTH_KEY=<MSG91 auth key>
MSG91_FLOW_ID=<approved MSG91 flow ID>
MSG91_OTP_VARIABLE=otp
ALLOW_DEV_AUTH_BYPASS=false
```

Also set the database, JWT, encryption, CORS, Google sign-in and routing configuration
required by `backend/.env.example`. Configure sender and DLT IDs if they are not bound
to the MSG91 flow. Never place backend secrets in a mobile app or admin bundle.

Configure the Razorpay webhook to POST to:

```text
https://<backend-domain>/api/v1/payments/webhook
```

Subscribe to `payment.captured`, `order.paid`, `payment.failed`, `refund.processed`
and `refund.failed`. Use the same webhook secret in Razorpay and
`RAZORPAY_WEBHOOK_SECRET`.

The checkout page opens Razorpay in the customer's browser. On success, the app calls
`POST /api/v1/payments/verify`; the backend checks the signature and asks Razorpay for
the payment before placing the order. Webhooks independently reconcile payments and
refunds. A successful browser redirect alone never confirms payment.

Run migrations as a release step (`node dist/database/migrate.js` in the Docker image).
Existing additive payment-status migrations remain in place so deployed databases keep
a consistent migration history.
