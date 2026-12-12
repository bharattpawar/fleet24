# Fleet24 customer app store release

## Implemented

- Customer-only navigation: rider dispatch/tracking is in the separate Rider app.
- Foreground location only in the customer app. Android manifest exclusions also block
  background location, location foreground service, legacy shared-storage access and overlays.
- iOS uses phone OTP login. Google sign-in remains available on Android/web; add an equivalent
  private login before reintroducing Google sign-in to iOS.
- Profile has working Privacy Policy, Terms, Support and Delete account controls. Public
  privacy/support/deletion pages also work without an installed app.
- `DELETE /api/v1/users/me` closes access and records a durable deletion request. Customers
  without outstanding orders have profile identity, saved addresses, cart, favourites, Eat List,
  feedback, sessions and push registrations removed. Historical delivery addresses and GPS
  coordinates are redacted; financial transaction amounts/references remain for refunds,
  accounting and disputes.
- Accounts with outstanding orders/payments are queued and retried hourly. Partner/KYC accounts
  require staff review. Requests are stored in `account_deletion_requests`; corresponding
  events are visible in the admin audit log. Pending requests must be monitored and resolved,
  including abandoned unpaid orders, disputed payments and unsettled partner records.

## Required before production

1. Run migrations, including `0030_account_deletion_requests.sql`, with the release migration
   command: `node dist/database/migrate.js` in the production Docker image. Back up the database
   as part of your normal release procedure.
2. Set `BUSINESS_NAME` to the operator name, `SUPPORT_EMAIL` to a complete monitored mailbox,
   and `PUBLIC_API_URL` to the public HTTPS backend URL. `abc@` in `.env.example` is only a
   temporary placeholder and fails email validation. Review the policy/terms against the
   business's actual operations and retention obligations before publication.
3. Set the other production variables in `backend/.env.example`, including MSG91 and Razorpay
   live credentials. Set customer EAS `EXPO_PUBLIC_API_URL` to `https://<backend>/api/v1`,
   production Google Android/web OAuth IDs and the Android-restricted Maps SDK key.
4. Use these URLs in the store listings after deployment:
   - Privacy: `https://<backend>/api/v1/public/privacy`
   - Support: `https://<backend>/api/v1/public/support`
   - Account deletion: `https://<backend>/api/v1/public/account-deletion`
5. Complete Apple App Privacy and Google Data safety declarations using actual data collection
   by the app and its SDKs. Declare location, identifiers, contact details, addresses, purchases,
   saved preferences, support/feedback and notification handling as applicable. Do not claim
   “no data collected.” Rider background-location declarations are separate.
6. Supply reviewers with a usable dedicated review account/access instructions and a working
   service area. Do not enable a universal fixed OTP or production authentication bypass.
7. Build fresh signed binaries after permission changes. Test on real Android and iPhone:
   denied location/manual address selection, SMS login, checkout return/verification, failed
   payments, order tracking, refunds, notifications and deletion. Check existing-account
   Google users have a verified linked phone before relying on iOS OTP-only login.
8. Complete store screenshots, support details, age/content ratings, signing and distribution
   setup. Complete any closed-test requirements that apply to the Play developer account.

Code checks do not constitute a signed-device test or guarantee store approval.
