# Fleet24 Deployment & Migration Guide

Provider-specific manifests are intentionally deferred because the production hosting provider is undecided. Use the generic container builds below with your chosen container/static host.

---

## 1. Backend Runtime (`backend/Dockerfile`)

- **Build:**
  ```bash
  docker build -t fleet24-backend ./backend
  ```
- **Health & Readiness Probes:**
  - Liveness: `GET /api/v1/health/live` (200 OK; exempt from HTTP rate limiting).
  - Readiness: `GET /api/v1/health/ready` (200 OK when `SELECT 1` succeeds against PostgreSQL, 503 otherwise; exempt from HTTP rate limiting).
- **Graceful Shutdown:** `app.enableShutdownHooks()` is enabled in `main.ts`; `DatabaseService.onModuleDestroy()` drains the `pg` pool and `TrackingGateway.onModuleDestroy()` closes the Socket.IO server on `SIGTERM` / `SIGINT`.
- **Reverse Proxy (`TRUST_PROXY`):**
  - Never set `TRUST_PROXY=true` (rejected at startup so arbitrary `X-Forwarded-For` headers cannot bypass rate limits).
  - Behind 1 reverse proxy / ingress (Nginx, Cloudflare/Render/ALB/Cloud Run), set `TRUST_PROXY=1`.
  - When directly exposed without a proxy, keep `TRUST_PROXY=false`.
- **HTTP Throttling & Multi-Instance Constraint:**
  - `@nestjs/throttler` runs in-memory (`AppThrottlerGuard`): `120 req/min` default (`user:<id>` for authenticated API calls, `ip:<ip>` otherwise), `10 req/min` on `/auth/otp/*`, `/auth/phone/link/*`, `/auth/google` (`15 req/min` on `/auth/refresh`), `300 req/min` on signed Razorpay webhooks (`/api/v1/payments/webhook`), and `@SkipThrottle()` on `/api/v1/health*`.
  - **Single-Instance Constraint:** No Redis instance is provisioned in this repository. Both Socket.IO `/tracking` room delivery and `@nestjs/throttler` counters are process-local. Run **1 backend instance** until a shared Redis cluster + `@socket.io/redis-adapter` + Redis throttler storage + load-balancer WebSocket sticky sessions are provisioned.
- **Security Headers (Helmet):** Enabled in `main.ts` with `Cross-Origin-Resource-Policy: cross-origin` (so `/api/v1/public/media/:id` loads across web origins), HSTS in production, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, and route-specific nonce CSP preserved on `GET /api/v1/payments/checkout/:orderId`.

---

## 2. Admin Dashboard (`admin-dashboard/Dockerfile` & SPA Routing)

- Production `vite build` (`vite.config.ts`) requires `VITE_API_BASE_URL` to be an explicit `https://` non-localhost origin and refuses empty/localhost values unless `VITE_ALLOW_LOCALHOST_BUILD=true` is passed intentionally.
- **Container Build (Nginx SPA fallback):**
  ```bash
  docker build \
    --build-arg VITE_API_BASE_URL=https://api.fleet24.in/api/v1 \
    --build-arg VITE_WS_URL=https://api.fleet24.in \
    --build-arg VITE_GOOGLE_CLIENT_ID=<web-client-id>.apps.googleusercontent.com \
    --build-arg VITE_GOOGLE_MAPS_API_KEY=<browser-maps-key> \
    -t fleet24-admin ./admin-dashboard
  ```
- **SPA Routing Files Included:**
  - `admin-dashboard/nginx.conf` (`try_files $uri $uri/ /index.html;` for container/Nginx hosting).
  - `admin-dashboard/public/_redirects` (`/* /index.html 200`, copied to `dist/_redirects` for static hosts such as Cloudflare Pages or Netlify).

---

## 3. Mobile Production Builds (`customer-app`, `rider-app`, `restaurant-app`)

- Outside development, `src/api/apiBaseUrl.ts` in all three apps rejects missing or localhost `EXPO_PUBLIC_API_URL` values rather than falling back to `http://localhost:4000`.
- Build production binaries via EAS (`EAS_BUILD_PROFILE=production`), supplying `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_SOCKET_URL` (HTTPS), Maps Android/Web keys, Google OAuth IDs (Customer), and EAS `projectId` (`rider-app` & `restaurant-app` still need `eas project:init`).

---

## 4. Database Migrations (By Journal Identity & Schema Evidence)

Never infer migration state from `.sql` file counts and never run automatic migrations from app containers against shared databases. Run `pnpm run db:migrate` from an explicit pre-deploy release job using the compiled image or repo checkout.

Verified against `backend/drizzle/meta/_journal.json` (`28` entries, `idx` `0`–`27`) and live `public` schema / `drizzle.__drizzle_migrations` hashes:

| Journal `idx` | Journal Tag | Schema Evidence / Purpose |
|---|---|---|
| `0`–`14` | `0000_loving_lifeguard` .. `0014_hesitant_omega_red` | Core auth, users, restaurants, menus, cart, orders, payments, refunds, deliveries, ledger, settlements |
| *(unjournaled file)* | `0015_safe_delivery_otp_encryption.sql` | Not listed in `_journal.json`; superseded by journal entry `16` (`0017_repair_deliveries_encrypted_delivery_otp`) |
| `15` | `0016_customer_home` | Customer home layout tables |
| `16` | `0017_repair_deliveries_encrypted_delivery_otp` | Idempotent `deliveries.encrypted_delivery_otp` column |
| `17` | `0018_payment_conflict_and_single_active_order` | `payment_conflict_details` & single-active-order partial unique index |
| `18` | `0019_service_zones` | `service_zones` geofence table |
| `19` | `0020_discounts` | Menu item & outlet discount fields |
| `20` | `0021_address_city_required` | Required city on customer addresses |
| `21` | `0022_restaurant_applications` | `restaurant_applications` self-onboarding table |
| `22` | `0023_outlet_home_offer` | Outlet home promotional offer copy |
| `23` | `0024_home_media_favorites` | `media_assets` & customer home favorites |
| `24` | `0025_customer_eat_list` | `customer_eat_list` table |
| `25` | `0026_rider_device_tokens` | `rider_device_tokens` table |
| `26` | `0027_order_feedback` | `order_feedback` table |
| `27` | `0028_user_device_tokens` | `user_device_tokens` table (customer & restaurant push tokens) |

---

## 5. Remaining Hosting Decisions

1. **Compute & Registry Provider:** Select where to run `backend/Dockerfile` (container host supporting long-lived WebSocket connections and single-instance pinning until Redis is added) and where to host `admin-dashboard` static assets (`dist/` + `_redirects` or Nginx container).
2. **Domain / TLS & Edge Proxy:** Assign API domain (`api.<domain>`), admin domain (`admin.<domain>`), configure TLS termination + WebSocket upgrade timeout (>= 60s), and set `TRUST_PROXY` to match the chosen ingress hop count/CIDR.
