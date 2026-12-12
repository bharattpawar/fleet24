# Fleet24 Production Configuration & Provider Checklist

> Generated alongside backend/frontend startup validation. No secret values are stored or printed here; check each local `.env` / EAS environment directly.

## 1. Backend (`backend/.env` / Production Runtime)

| Variable | Purpose | Production Requirement | Current Workspace Status |
|---|---|---|---|
| `NODE_ENV` | Runtime mode | Must be `production` | Set (`development` locally) |
| `PORT` | HTTP/WebSocket bind port | Explicit (`4000` or platform port) | Set |
| `DATABASE_URL` | PostgreSQL / Supabase pooler connection | Required | Set (Supabase pooler) |
| `DB_POOL_MAX` | Postgres pool cap | Tune under pooler limit (default `10`) | Defaulted (`10`) |
| `CORS_ORIGINS` | Allowed HTTP + `/tracking` Socket.IO browser origins | Required; valid `https://` origins; no `localhost` | Localhost origins only — needs prod origins |
| `PUBLIC_API_URL` | Public API HTTPS URL reference | Valid `https://` URL when set | Missing (optional) |
| `JWT_ACCESS_SECRET` | Signs JWT access & phone-link tokens | Required (>= 32 chars) | Set (64 chars locally) |
| `ENCRYPTION_KEY` | AES-256-GCM encryption key (`encryption.util.ts`) | Required (64 hex or >= 32 chars, distinct from `JWT_ACCESS_SECRET`) | **Missing** |
| `JWT_ACCESS_EXPIRY` | Access token lifetime | Required <= `1h` (recommended `15m`) | Local `.env` has `30d` — **must change to `15m` for prod** |
| `JWT_REFRESH_EXPIRY_DAYS` | Refresh session rotation lifetime | Explicit (default `30`) | Defaulted (`30`) |
| `ALLOW_DEV_AUTH_BYPASS` | Enables `123456`/`000000` & mock Google shortcuts | Must be `'false'` or unset in production | Unset (`DEV_FIXED_OTP` is set locally for dev) |
| `SMS_PROVIDER` | SMS transport (`mock` \| `msg91`) | Must be `msg91` (`Flow API v5`) | **Missing** (defaults to `mock`) |
| `MSG91_AUTH_KEY` | MSG91 Authkey header | Required when `SMS_PROVIDER=msg91` | **Missing** |
| `MSG91_FLOW_ID` | MSG91 Flow / Template ID (`template_id`) | Required when `SMS_PROVIDER=msg91` | **Missing** |
| `MSG91_SENDER_ID` | Approved 6-char DLT Header / Sender ID | Required unless pre-bound on Flow | **Missing** |
| `MSG91_DLT_TE_ID` | Approved India DLT Template ID (`DLT_TE_ID`) | Recommended / provider-dependent | **Missing** |
| `MSG91_OTP_VARIABLE` | Template OTP variable name (e.g. `otp` or `VAR1`) | Must match MSG91 Flow template | Defaulted (`otp`) |
| `RAZORPAY_MODE` | Gateway mode (`test` \| `live`) | `'live'` only after Fleet24 KYC verified | Set (`test`) |
| `RAZORPAY_KEY_ID` | Razorpay Key ID (`rzp_test_*` / `rzp_live_*`) | Must match `RAZORPAY_MODE` and Fleet24 merchant | Test key verified (`rzp_test_*`); live Fleet24 key **Missing** |
| `RAZORPAY_KEY_SECRET` | Razorpay Key Secret | Required | Test secret verified; live Fleet24 secret **Missing** |
| `RAZORPAY_WEBHOOK_SECRET` | Raw-body HMAC-SHA256 webhook secret | Required | **Missing** |
| `PAYMENT_RETURN_URL_ALLOWLIST` | Allowed Razorpay redirect targets | Required (`fleet24://` + `https://...`, no `exp://`/`localhost`) | **Missing** |
| `GOOGLE_CLIENT_IDS` | Comma-separated OAuth client IDs (`*.apps.googleusercontent.com`) | Required; include Web + iOS + Android IDs | Set in `backend/.env` |
| `GOOGLE_ROUTES_API_KEY` | Server-only Google Routes API key | Required (IP/API restricted) | Set |
| `GOOGLE_MAPS_API_KEY` | Server-only Places/Geocoding API key | Recommended (falls back to `GOOGLE_ROUTES_API_KEY`) | Set |

## 2. Frontend & Mobile Apps

| App | Variables | Production Requirement | Current Workspace Status |
|---|---|---|---|
| `admin-dashboard` | `VITE_API_BASE_URL`, `VITE_WS_URL`, `VITE_GOOGLE_CLIENT_ID`, `VITE_GOOGLE_MAPS_API_KEY` | Valid `https://` URLs, browser Maps key (referrer-restricted), Web Google Client ID (`*.apps.googleusercontent.com`); unset `VITE_DEV_ADMIN_TOKEN` | Local `.env` points to `localhost` + includes `VITE_DEV_ADMIN_TOKEN`; hardcoded Google fallback removed in code |
| `customer-app` | `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_SOCKET_URL`, `GOOGLE_MAPS_ANDROID_API_KEY`, `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY`, `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`, `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID`, `EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID`, `EXPO_PUBLIC_DEV_AUTH_BYPASS` | All required in EAS `production` build (`app.config.js`), separate Android/Web Maps keys, `EXPO_PUBLIC_DEV_AUTH_BYPASS=false` | OAuth IDs & Android Maps key set locally; API/Socket URLs & Web Maps key **Missing** in `.env`; EAS `projectId` present |
| `rider-app` | `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_SOCKET_URL`, `GOOGLE_MAPS_ANDROID_API_KEY`, `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` | Required in EAS `production` build (`app.config.js`); EAS `extra.eas.projectId` needed for Expo push | `.env` not created yet; **missing EAS `projectId` in `app.json`** |
| `restaurant-app` | `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_SOCKET_URL`, `EXPO_PUBLIC_DEV_AUTH_BYPASS` | `https://` API/Socket URLs, bypass false; EAS `extra.eas.projectId` needed for Expo push | `.env` not created yet; **missing EAS `projectId` in `app.json`** |

## 3. Required Dashboard & External Verification Actions

1. **Razorpay Merchant Identity (`Fleet24` vs `Homies`)**:
   - Verify in Razorpay Dashboard that live activation/KYC, settlement bank account, and brand name belong to **Fleet24's** approved business setup. Do **not** assume approval for `Homies` (hostel-booking business) covers Fleet24's food-delivery merchant category.
   - Register the production webhook URL `https://<api-domain>/api/v1/payments/webhook` in Razorpay Dashboard (subscribe to `payment.captured`, `order.paid`, `payment.failed`, `refund.processed`, `refund.failed`) and set `RAZORPAY_WEBHOOK_SECRET`.
2. **MSG91 + India DLT Compliance**:
   - Complete TRAI DLT entity registration + Header (`MSG91_SENDER_ID`) + OTP SMS template (`##otp##` or custom variable matching `MSG91_OTP_VARIABLE`), map it to an MSG91 Flow (`MSG91_FLOW_ID`), and populate `MSG91_AUTH_KEY` + `MSG91_DLT_TE_ID` with `SMS_PROVIDER=msg91`.
3. **Google Cloud & OAuth Restrictions**:
   - Restrict `GOOGLE_ROUTES_API_KEY` / `GOOGLE_MAPS_API_KEY` by server IP/API scope only (never embed in frontend).
   - Restrict `VITE_GOOGLE_MAPS_API_KEY` and `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` to HTTP referrers (Maps JavaScript API only).
   - Restrict each `GOOGLE_MAPS_ANDROID_API_KEY` to its Android package (`com.fleet24.customer`, `com.fleet24.rider`) + EAS release signing SHA-1 (Maps SDK for Android only).
4. **Expo EAS Push Setup**:
   - Run `eas project:init` in `rider-app` and `restaurant-app` (logged in as the target Expo account) to populate `extra.eas.projectId` in `app.json`, and configure FCM v1 credentials in EAS for Android production builds.

## 4. Explicitly Out-of-Scope Product / Provider Items

- **Cash on Delivery (COD)**: Online Razorpay checkout and manual-UTR payouts work as implemented; COD order placement/cash ledger settlement is flagged as a separate product/provider scope item and is **not** enabled or implemented here.
- **Automated Bank Payouts (RazorpayX)**: Manual UTR payout recording (`manual:<UTR>`) works cleanly in `AdminFinanceService`, while automated bank payouts currently fail safe in production via `SandboxPayoutProvider` guard; live RazorpayX provisioning (`PAYOUT_PROVIDER=razorpayx`, fund accounts, webhooks) remains a separate provider setup item.
