# Staging deployment

Staging is a test deployment with `NODE_ENV=production`, Razorpay TEST keys and online payments off.
No hosting provider has been chosen yet.

## What the backend host must provide

- One always-on instance running `backend/Dockerfile`. Sockets, rate limits and the background
  workers are in-process, so do not run two instances and do not use a sleeping or serverless host.
- HTTPS and WebSocket (WSS) on the same domain, behind one proxy (`TRUST_PROXY=1`).
- Health checks: `GET /api/v1/health/live` and `GET /api/v1/health/ready`.
- Secrets from `backend/.env.staging.example`.

## Release order

1. Migrate: `pnpm run db:migrate` against the staging database (`0000`-`0032`; the current test
   project already has all of them).
2. Deploy the backend and wait for `health/ready`.
3. Admin dashboard: build with `VITE_API_BASE_URL=https://<api>/api/v1`, `VITE_WS_URL=https://<api>`,
   `VITE_GOOGLE_CLIENT_ID` and a referrer-restricted `VITE_GOOGLE_MAPS_API_KEY`. Do not set
   `VITE_DEV_ADMIN_TOKEN`. Then add the dashboard origin to `CORS_ORIGINS`.
4. Apps (EAS `preview` profile, environment `preview`): set `EXPO_PUBLIC_API_URL=https://<api>/api/v1`,
   `EXPO_PUBLIC_SOCKET_URL=https://<api>`; customer and rider also need
   `GOOGLE_MAPS_ANDROID_API_KEY`; customer needs the Google OAuth client IDs.
   `rider-app` and `restaurant-app` still need `eas project:init`.

## Workers start with the backend

They write to the configured database: unaccepted paid orders are cancelled and refunded after
`RESTAURANT_ACCEPT_TIMEOUT_MINUTES`, unavailable riders are replaced before pickup, and pending
refunds are reconciled. Check for old open orders first.

## Still external

- Razorpay: Fleet24 merchant account, KYC, webhook URL and secret. Then test payments, then set
  `ONLINE_PAYMENTS_ENABLED=true`.
- MSG91: a Fleet24 template (the current one says Homies), and allow the host's outbound IP if the
  auth key has an IP whitelist.
- Physical Android and iOS checks, including background location.
