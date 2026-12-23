# Fleet24 mobile UI redesign: build plan

Written 2026-12-23 against commit `1fddb9d`. Audience: the model or engineer who will build it, with no other context.

**Goal.** Make the three Fleet24 phone apps (customer, rider, restaurant) feel as polished as Swiggy and Blinkit: clear structure, instant feedback, calm motion, no dead ends. Keep Fleet24's own identity.

**This is a plan. No app code was changed while writing it, and no test was run.** Facts about the code come from reading it at the commit above. Where the code and this document disagree, the code wins: stop and note the difference.

## Contents

0. [Read this first: rules for the implementer](#0-read-this-first-rules-for-the-implementer)
1. [The product and the repo](#1-the-product-and-the-repo)
2. [What Swiggy, Instamart and Blinkit do](#2-what-swiggy-instamart-and-blinkit-do)
3. [Current state](#3-current-state)
4. [Design principles and tokens](#4-design-principles-and-tokens)
5. [Shared components](#5-shared-components)
6. [Customer app, screen by screen](#6-customer-app-screen-by-screen)
7. [Rider app, screen by screen](#7-rider-app-screen-by-screen)
8. [Restaurant app, screen by screen](#8-restaurant-app-screen-by-screen)
9. [Technical approach](#9-technical-approach)
10. [App icons and splash](#10-app-icons-and-splash)
11. [Phased build order](#11-phased-build-order)
12. [Starter prompts](#12-starter-prompts)
13. [Work that needs the backend](#13-work-that-needs-the-backend)
14. [Admin dashboard (optional)](#14-admin-dashboard-optional)
15. [Questions for the owner](#15-questions-for-the-owner)
16. [Sources](#16-sources)

---

## 0. Read this first: rules for the implementer

These hold in every phase.

**Never**

- Commit `.env` files, keys or tokens, or print secrets in logs, screenshots or chat.
- Weaken a payment check, enable live payments, or change order, payment, cart-sync or dispatch logic. This is presentation work. The files in the "logic, do not edit" list below may be *called* from new UI but not changed.
- Invent data. No ratings, review counts, "bestseller" tags, price for two, opening times, delivery promises, offers or stock counts unless the API returns them. If a field is missing, hide its slot.
- Copy Swiggy's or Blinkit's logos, artwork, brand colours, photographs, icons or wording.
- Push, merge, deploy or run migrations unless the owner asks in that session.
- Touch the connected phone, or another session's worktree, without the owner's say-so.
- Write to the backend casually: it uses a **shared test database**. Browse freely; place or cancel an order only when the owner has agreed to that test.

**Logic, do not edit**

| App | Files |
| --- | --- |
| Customer | `customer-app/src/context/CartContext.tsx`, `customer-app/src/context/cartSync.ts`, `customer-app/src/context/checkoutPreflight.ts`, `customer-app/src/context/unconfirmedAdds.ts`, everything in `customer-app/src/api/`, the payment and preflight functions inside `customer-app/src/screens/CartScreen.tsx` and `customer-app/src/screens/OrdersScreen.tsx`, `customer-app/src/hooks/useRiderMotion.ts`, `customer-app/src/hooks/useDeliveryRoute.ts` |
| Rider | `rider-app/src/services/locationService.ts`, `rider-app/src/components/BackgroundAccessNotice.tsx`, anything under `rider-app/modules/`, `rider-app/src/context/RiderAuthContext.tsx`, `rider-app/src/utils/deliveryStage.ts`, everything in `rider-app/src/api/` |
| Restaurant | `restaurant-app/src/context/RestaurantAuthContext.tsx`, `restaurant-app/src/api/restaurantSocket.ts`, `restaurant-app/src/services/restaurantNotificationService.ts`, the socket, polling and status functions inside `restaurant-app/src/screens/RestaurantOrdersScreen.tsx` |

A separate session is finishing the rider floating bubble on `release/grocery-merge`. **Do not start the rider phase until that work is merged.**

**Always**

- App text is in English, short and plain. The owner writes in Hinglish: reply to him in short, plain Hinglish.
- Read `customer-app/AGENTS.md`, and check versioned docs at `https://docs.expo.dev/versions/v58.0.0/` before using an Expo API. Install with `npx expo install <package>`, never a hand-typed version.
- Reuse the component that already exists. Extend it before creating a second one.
- Work one phase per branch, one logical change per commit, and finish each phase with its checks green and its screenshots taken.
- If a phase turns out to need backend work, build the UI with the slot hidden and report it.

**Two older documents.**

- `docs/ui-v2/SPEC.md` (November) is **superseded by this plan** where they differ. In particular, do not adopt its Plus Jakarta Sans font, its cream backgrounds or its Expo Router migration. The app has since moved on.
- `customer-app/AGENTS.md` says to use Expo Router. The app does not: it navigates with state in `customer-app/App.tsx`. Do not migrate as part of this redesign; it would mix a risky rewrite into visual work.

---

## 1. The product and the repo

Fleet24 delivers restaurant food and groceries in Greater Noida. A NestJS backend serves a React admin dashboard and three Expo apps.

| | Customer | Rider | Restaurant |
| --- | --- | --- | --- |
| Folder | `customer-app` | `rider-app` | `restaurant-app` |
| Entry | `customer-app/App.tsx` | `rider-app/App.tsx` | `restaurant-app/App.tsx` |
| Android package | `com.fleet24.customer` | `com.fleet24.rider` | `com.fleet24.restaurant` |
| Tests | `npm test` (Jest) | `npm test` (Node test runner) | `npm test` (Node test runner) |
| Type check | `npx tsc --noEmit` | `npx tsc --noEmit` | `npm run typecheck` |
| Lint | `npm run lint` | none | none |
| Lockfile | pnpm | pnpm **and** npm (ask which is live before installing) | pnpm |

All three use Expo SDK 58, React Native 0.88, React 19.3 and TypeScript 6. The New Architecture is always on from SDK 55 [S9].

**Facts that shape the design**

- **One cart holds items from one shop.** Food and grocery each have their own cart, so a customer can hold one of each.
- **Grocery is many shops, not one dark store.** Blinkit shows one catalogue; Fleet24 shows shops, then one shop's catalogue. The Blinkit look applies *inside a shop*.
- **Grocery checkout does not work yet.** The cart ends at "Grocery checkout coming soon". The redesign must keep saying so, honestly.
- **Riders are assigned orders.** There is nothing to accept or reject. Do not add an accept countdown.
- The restaurant app serves both restaurants and grocery shops; the words come from `restaurant-app/src/utils/partnerWording.ts`.
- Test devices: a low-RAM Windows PC and an Infinix phone on Android 16. **Performance on that phone is a requirement, not a nice-to-have.**

---

## 2. What Swiggy, Instamart and Blinkit do

### 2.1 Verified in a source I read

| Finding | Source | What we take from it |
| --- | --- | --- |
| A designer's case study of Swiggy's motion system sets mobile durations between **100 and 300 ms**, scaled by how much of the screen moves: `t = (element area ÷ screen area) × 200 + 100` ms. | [S1] | Our duration tokens stay inside 90–300 ms. Small things move fast. |
| Same study: ease-out when something enters, ease-in when it leaves, ease-in-out when it moves between places, linear for fades and fills. | [S1] | Our easing rules (section 4.6). |
| Same study: outgoing parts leave first and fastest, incoming parts follow slightly slower, parts that stay move longest. | [S1] | Our choreography rule. |
| Same study separates "Effective" motion (subtle, for focused tasks) from "Expressive" motion (longer, for attention). | [S1] | Expressive motion is reserved for five moments (section 4.1). |
| Google's case study: Swiggy focused on jank along **Home → Menu → Cart** on mid and low-end phones. Slow frames fell about 59%, slow cold starts about 51%. The story also credits the work with a bounce-rate drop of about 28%. | [S2] | Smoothness on that exact path comes before decoration. |
| Apple's article: Swiggy rebuilt Instamart and Dineout natively because of slow page loads, hangs on large product lists, memory pressure and inconsistent animation. | [S3] | Virtualised lists, right-sized images, one motion system. |
| A 2020 article on Instamart's design: the landing page runs from what you need (frequently bought, shop by category), to curated rows, to endless inspiration. | [S4] | Order of the grocery home: need first, browsing later. |
| A student teardown of Blinkit (Dec 2025) describes search, related items, cart, payment, then a live map with a moving courier and a changing ETA. | [S5] | Our journey order. Our tracking screen already does this. |
| A design agency's review of Blinkit (May 2026) criticises unclear navigation, hidden support and a vague "Next" button in the cart. | [S6] | Visible tabs, visible help, and buttons that say what happens. |

### 2.2 Reported second-hand

I saw these in search summaries of third-party articles; the pages themselves refused automated reading. Treat them as likely, not proven.

- Swiggy's restaurant menu has a floating **Menu** button, bottom right, that opens a category index, because long menus take too much scrolling [S7, S8, S14].
- Swiggy shows a persistent bottom bar with item count, price and "View Cart" [S8].
- Swiggy's menu has search plus veg and non-veg filters [S10].
- Blinkit-style product cards turn **ADD** into a quantity control in place, and a floating "View Cart" appears when the cart has something in it. These came from clone tutorials, not from Blinkit.

### 2.3 My inference, not sourced

I found no reliable public page that measures these. They match how such apps are generally known to work, and they are sound patterns on their own merit:

- Blinkit and Instamart use a narrow vertical category rail on the left with a product grid on the right.
- The search bar stays pinned while the page scrolls, and its placeholder rotates.
- The cart is full screen, without the tab bar.
- Bottom sheets, not dialogs, for choices.

**Before Phase 3, spend 30 minutes with the real Swiggy and Blinkit apps** on a phone (the owner can record a screen video), and check section 2.3. Look at structure and timing only.

### 2.4 Structure we adopt, and how it stays Fleet24

| Pattern | Fleet24 version |
| --- | --- |
| Address, search and category entry points at the top | Forest-green header with lime accents, existing `headerGradient` |
| ADD turns into − 1 + in place | White button with green text, then a solid forest-green stepper |
| Cart bar slides up after the first ADD | Forest-green bar with a lime arrow |
| Category rail and product grid | Inside a grocery shop, on our sage and white surfaces |
| Floating Menu index | Dark-green pill, lime icon |
| Live map with a moving courier | Already ours: green header, light map, blue road line, black pins, moving scooter. Keep it |

---

## 3. Current state

### 3.1 Problems found in all three apps

| # | Problem | Evidence | Effect |
| --- | --- | --- | --- |
| 1 | **Android back exits the app** from inner screens | No `BackHandler` anywhere in the three apps | A customer in a restaurant presses back and leaves Fleet24 |
| 2 | **Home is destroyed when you open a restaurant** | `renderContent()` in `customer-app/App.tsx` swaps one screen for another | Coming back reloads Home and loses the scroll position |
| 3 | Spinners and system dialogs do most of the talking | `Alert.alert` calls: customer 55, rider 22, restaurant 19. Spinners: 33, 9, 11 | Feels like a web form, not an app |
| 4 | Press feedback is only a dimming | `TouchableOpacity` throughout; no scale, no haptics | Taps feel dead |
| 5 | ADD to stepper is a hard swap with a size jump | `customer-app/src/components/QuantityStepper.tsx` is 32 high with 26-wide buttons, ADD is 44 × 98 | The most-used control looks broken and is hard to hit |
| 6 | The cart bar appears and vanishes with no motion | `customer-app/src/components/CartSummaryBar.tsx` returns `null` | The key moment has no reward |
| 7 | Small and faint text | Font sizes under 12: customer 98 places, rider 44, restaurant 35. `textMuted` is 2.95:1 on white | Hard to read outdoors |
| 8 | Colours typed by hand | Six-digit hex values in `.tsx` files: customer 465, rider 147, restaurant 118 (specs included) | Drift between screens |
| 9 | Motion tokens exist but are mostly unused | `customer-app/src/theme/motion.ts` | Every screen invents its own timing |
| 10 | **The startup animation is very heavy** | Each app's sprite sheet is 3840 × 2880 pixels, about **42 MB decoded** | Risky on a low-RAM phone, at the worst moment |
| 11 | All three icons are Expo's default blue icon | Identical `icon.png` in each app (same checksum) | Three apps look the same and unbranded |

### 3.2 Customer app

| Screen | File | Weak today | Stays |
| --- | --- | --- | --- |
| Shell and tabs | `customer-app/App.tsx` | Problems 1 and 2. Tab says "Reorder" but nothing can be reordered. The tab bar takes space in the cart and on tracking | Four tabs, two carts, Food and Grocery switch |
| Launch | `customer-app/src/components/motion/StartupSplash.tsx`, `customer-app/src/components/motion/RidingScene.tsx` | At least 1.7 s every time; 42 MB sheet | Rider character, wordmark, reduced-motion path |
| Login | `customer-app/src/screens/AuthModalScreen.tsx` | One plain OTP field, resend timer exists but is not shown, errors appear twice (inline and as a dialog) | Google, phone OTP, link-phone flow |
| Address | `customer-app/src/components/location/LocationPicker.tsx`, `customer-app/src/components/AddressSelectionModal.tsx`, `customer-app/src/components/location/MapPinView.tsx` | Android back closes instead of stepping back; own copy of the reduced-motion hook | Search, map, details steps; already good motion |
| Food home | `customer-app/src/screens/HomeScreen.tsx`, `customer-app/src/components/home/HomeHeader.tsx`, `customer-app/src/components/home/HomeSections.tsx` | Search scrolls away; spinner plus blocks; dish results have no ADD; edge gutter only 8; hint animation is not on the native driver; microphone only shows a tip | Admin-driven sections, offer rails, cuisine circles, photo rows |
| Food and Grocery switch | `customer-app/src/components/home/VerticalSwitch.tsx` | Selected pill jumps | Position and wording |
| Restaurant and shop | `customer-app/src/screens/RestaurantDetailScreen.tsx` | Categories filter instead of jumping; nothing stays pinned; no item detail; spinner | Local search, veg notice, closed state, food as rows and grocery as grid |
| Dish row, product card | `customer-app/src/components/MenuItemCard.tsx`, `customer-app/src/components/ItemGridCard.tsx` | Problem 5 | Photo on the right, price rules, save button |
| Cart and checkout | `customer-app/src/screens/CartScreen.tsx`, `customer-app/src/components/CouponSection.tsx` | Decorative "steps", long page, "clear cart" has no confirmation | One page, bill from the server, all safety banners |
| Order placed | `customer-app/src/components/OrderConfirmationModal.tsx` | **Shows developer text** about a "Phase 2 testing mode"; static tick | Order number, total, Track button |
| Payment conflict | `customer-app/src/components/PaymentConflictModal.tsx` | Dense | All wording and actions |
| Tracking | `customer-app/src/screens/DeliveryTrackingScreen.tsx`, `customer-app/src/components/tracking/TrackingMap.tsx`, `customer-app/src/components/tracking/mapStyle.ts` | Spinner; dialogs on delivered and cancelled; values change abruptly | **The whole design.** Refine only |
| Orders | `customer-app/src/screens/OrdersScreen.tsx` | A failed first load looks like "no orders"; capital-letter badges | Food and grocery in one list; pay, cancel, track, rate |
| Eat List | `customer-app/src/screens/EatListScreen.tsx`, `customer-app/src/components/eat-list/EatListEditor.tsx`, `customer-app/src/components/eat-list/SaveDishButton.tsx` | Its own look | The feature; it is unique to Fleet24 |
| Profile | `customer-app/src/screens/ProfileScreen.tsx` | No route to orders, favourites or Eat List; unstyled legal links when signed out | Editing name, addresses, account deletion link |

Dead code, not reachable from `customer-app/App.tsx`: `customer-app/src/screens/RiderDashboardScreen.tsx`, `customer-app/src/components/ActiveDeliveryView.tsx`, `customer-app/src/components/DeliveryOfferCard.tsx`, `customer-app/src/components/location/MovingPin.tsx`. **Do not restyle them.** Report them; delete only if the owner agrees.

### 3.3 Rider app

| Screen | File | Weak today | Stays |
| --- | --- | --- | --- |
| Home, waiting | `rider-app/src/screens/RiderHomeScreen.tsx` | "Delivery offers" and "Refresh" suggest picking orders, but orders are assigned; map is third on the page | Map, GPS and connection status, earnings card |
| Online control | `rider-app/src/components/AvailabilityControl.tsx` | No motion on change | 56-high button, wording (a test checks both) |
| Active delivery | `rider-app/src/components/ActiveDeliveryView.tsx` | Directions is a small chip; address below the map; five tiny stage labels; success is a dialog | Bottom action dock, one next step at a time, release link |
| Earnings | `rider-app/src/screens/RiderEarningsScreen.tsx`, `rider-app/src/components/EarningsCard.tsx` | **Invented fallback:** shows "Base ₹30" when the fare is missing. "100% Pay Guaranteed" is a claim, not data. "Today" label sits above a balance that is not today's | Balance, payout request, history |
| Account | `rider-app/src/screens/RiderAccountScreen.tsx` | **Invented fallbacks:** plate `UP16 GN 2026`, licence `DL14202600123`, email `rider@fleet24.app`, zone "Greater Noida Central" | Editing, support, logout |
| Login, sign-up, status | `rider-app/src/screens/RiderLoginScreen.tsx`, `rider-app/src/screens/RiderRegistrationScreen.tsx`, `rider-app/src/screens/RiderApplicationStatusScreen.tsx`, `rider-app/src/components/onboarding/PartnerOnboarding.tsx` | Long page, decorative copy before the form | Sections, validation, 30-second status check |

### 3.4 Restaurant app

| Screen | File | Weak today | Stays |
| --- | --- | --- | --- |
| Orders | `restaurant-app/src/screens/RestaurantOrdersScreen.tsx`, `restaurant-app/src/components/KitchenOrderCard.tsx`, `restaurant-app/src/components/KitchenHeader.tsx` | **A new order must be expanded before it can be accepted**; the new-order banner has no action and no motion; header is tall on phones | Tabs, side-by-side board on wide screens, 15-second backup polling, per-order lock |
| Menu | `restaurant-app/src/screens/RestaurantMenuScreen.tsx` | A failed load is only logged, so the menu looks empty; availability waits for the server with no feedback in the switch; long centred form; no Android back in two dialogs | Search, categories, discount fields, permissions |
| Outlets | `restaurant-app/src/screens/RestaurantOutletsScreen.tsx` | "Terminal" jargon; switch shrunk to 80%; opening hours typed as text | Selection, hours, editing |
| Profile | `restaurant-app/src/screens/RestaurantProfileScreen.tsx` | Technical rows ("JWT with Auto-Refresh", "Bi-directional WebSocket"); "5 km" shown when the radius is unknown | Outlet card, what you can do, logout |
| Login, sign-up, status | `restaurant-app/src/screens/RestaurantLoginScreen.tsx`, `restaurant-app/src/screens/RestaurantRegistrationScreen.tsx`, `restaurant-app/src/screens/RestaurantApplicationStatusScreen.tsx` | One long page of five sections | Countdown and resend logic, address search, validation |

---

## 4. Design principles and tokens

### 4.1 Principles

1. **Answer the tap first.** Something visible changes within 100 ms of every tap, before any network reply.
2. **Keep the customer's place.** Going back returns to the same scroll position, tab and search.
3. **One main action per screen.** It sits at the bottom, within thumb reach, and says what it does.
4. **Show the shape, then the content.** Skeletons in the final layout. No full-page spinners.
5. **Motion explains.** It shows where something came from or that a value changed. If it explains nothing, remove it.
6. **Five expressive moments only:** first item added, coupon applied, order placed, order delivered, rider's delivery completed. Everything else is quick and quiet.
7. **Say only what is true.** Missing data means a hidden slot.
8. **Partner apps are tools.** Rider and restaurant screens must be readable at arm's length, in sunlight, with one hand.

### 4.2 Colour

Keep the existing tokens in `customer-app/src/theme/tokens.ts`, `rider-app/src/theme/tokens.ts` and `restaurant-app/src/theme/tokens.ts`. Tests in the two partner apps require `primary`, `background`, `surfaceGreen`, `border` and `textPrimary` to match the customer app exactly: **do not change those five.**

| Token | Value | Use | Contrast (calculated) |
| --- | --- | --- | --- |
| `primary` | `#24533F` | Buttons, selected state, stepper fill | White on it 8.8:1 |
| `primaryDark` | `#193B2C` | Header top, text on lime | On lime 9.8:1 |
| `citrusLime` / `limeAccent` | `#D9F078` | Accent on dark green only | On `primary` 7.0:1. **Never as text on white** |
| `background` | `#F5F8F5` | Page | |
| `surface` | `#FFFFFF` | Cards and sheets | |
| `surfaceMuted` | `#EEF3EF` | Skeletons, quiet chips | |
| `surfaceGreen` | `#EAF2EC` | Selected chip, info strip | `primary` on it 7.7:1 |
| `textPrimary` | `#17211B` | Main text | On page 15.5:1 |
| `textSecondary` | `#65736B` | Supporting text | White 5.0:1, page 4.7:1, `surfaceMuted` 4.4:1 (use 14 bold or larger there) |
| `error` | `#DC2626` | Errors | 4.8:1 on white |

**Change**

| Token | From | To | Why |
| --- | --- | --- | --- |
| Customer `textMuted` | `#8B9A91` | `#66746C` | 2.95:1 fails; the new value is 4.6:1 on the page background |
| Restaurant `textMuted` | `#7E8D85` | `#66746C` | 3.5:1 fails |
| Rider: placeholder and muted text | per file | `#66746C` | Same |

**Add** to each app's `tokens.ts`

| New token | Value | Use |
| --- | --- | --- |
| `accentText` | `#A84F20` | Orange text on white (5.5:1). `accent` `#E98755` is 2.6:1 and must never carry small text, nor sit under white text |
| `warningText` | `#92400E` | On `warningSurface`, 6.4:1 |
| `warningSurface` | `#FEF3C7` | Warning strip |
| `errorSurface` | `#FDECEC` | Error strip |
| `controlBorder` | `#7F9086` | Outline of inputs and unselected radio buttons (3.4:1) |
| `scrim` | `rgba(23,33,27,0.48)` | Behind sheets |
| `skeleton` | `#E6EDE8` | Skeleton blocks |

Restaurant order colours already pass with their dark text partners (6.4:1 or better). Keep them, and always pair colour with a word.

Orange means **attention**, lime means **positive on dark green**, green means **go**. No new brand colours. Light mode only.

### 4.3 Type

DM Sans, loaded today in three weights: 400 (`HomeRegular`), 600 (`HomeMedium`), 800 (`HomeBold`). `appStyles()` maps `fontWeight` to the right file. Keep using `appStyles`; tests in the partner apps forbid `StyleSheet.create` in screens.

| Role | Size / line | Weight | Use |
| --- | --- | --- | --- |
| `display` | 28 / 34 | 800 | Order placed, balance |
| `screenTitle` | 24 / 30 | 800 | Screen title |
| `sectionTitle` | 20 / 26 | 800 | Home sections |
| `itemTitle` | 16 / 21 | 700 (renders 800) | Restaurant, dish |
| `body` | 14 / 20 | 400 | Reading text |
| `bodyStrong` | 14 / 20 | 600 | Labels, buttons inside cards |
| `caption` | 12 / 17 | 500 (renders 600) | Distance, pack size |
| `badge` | 11 / 14 | 700 (renders 800) | Tags only |
| `price` | 16 / 21 | 800 | Price |
| `priceLarge` | 22 / 28 | 800 | Total to pay |

- Nothing below 11. Any sentence is at least 12, and in the rider app at least 14.
- Money: `₹249` when whole on cards; two decimals in the bill.
- Let text grow with the phone's setting. Cap only fixed-height controls: `maxFontSizeMultiplier={1.3}` on the stepper, tab bar and badges.
- Try `fontVariant: ['tabular-nums']` on changing numbers. If the font file ignores it, give the number a fixed minimum width.

### 4.4 Spacing, radius, elevation

- **Spacing:** 4, 8, 12, 16, 20, 24, 32 (exists). Change `home.gutter` in `customer-app/src/theme/homeTheme.ts` from **8 to 16**; use 12 between cards and 24 between sections.
- **Radius (customer):** 8 tag, 14 control, 18 card, 24 sheet top, full for pills. Same numbers in rider. Restaurant keeps its smaller set (6, 10, 14, 18) for denser screens.

| Level | Style | Use |
| --- | --- | --- |
| 0 | 1 px `border`, no shadow | Cards in a list (cheapest to draw) |
| 1 | `boxShadow: '0px 4px 16px rgba(25,59,44,0.06)'` | ADD button, one hero card |
| 2 | `boxShadow: '0px 8px 24px rgba(25,59,44,0.18)'` | Cart bar, floating Menu button |
| 3 | `boxShadow: '0px -8px 32px rgba(23,33,27,0.16)'` | Bottom sheet |

Never put a shadow on more than about eight items at once in a scrolling list.

### 4.5 Icons and touch

- Ionicons through `@expo/vector-icons` stays the only icon set. Outline for idle, filled for selected. Sizes 16, 20, 24. No emoji in UI (a rider test checks this).
- Touch targets: **48 × 48** where possible, 44 at the very least, 56 for a rider's or kitchen's main action. Google recommends 48 dp with 8 dp between [S11]. A small visual can sit inside a larger `hitSlop`.

### 4.6 Motion tokens

Extend `customer-app/src/theme/motion.ts`. Keep every existing key and value: other code and tests use them.

```ts
duration: {
  // existing
  pressIn: 90, pressOut: 160, pulse: 160, swap: 160, screen: 220, tab: 160,
  sheetIn: 260, sheetOut: 200, bar: 220,
  // new
  micro: 120,      // icon or label crossfade
  push: 260,       // open a restaurant, cart, tracking
  pop: 200,        // go back
  toastIn: 200, toastOut: 150,
  success: 420,    // expressive moments only
  skeleton: 700,   // half of one pulse
},
stagger: { step: 40, max: 6 },     // seventh item onwards appears at once
easing: {
  // existing: out (cubic), in (cubic), standard (inOut quad)
  emphasized: Easing.bezier(0.2, 0, 0, 1),   // moving between places
},
spring: {
  // for Animated.spring; clamp overshoot where a gap would show
  snappy: { stiffness: 420, damping: 32, mass: 1 },   // tab pill, switch thumb
  gentle: { stiffness: 260, damping: 30, mass: 1 },   // sheet settling after a drag
  bouncy: { stiffness: 380, damping: 20, mass: 1 },   // tick, saved heart, first add
},
distance: { rise: 12, push: 48, digit: 14 },
pressScale: 0.98,        // existing: cards and wide buttons
pressScaleSmall: 0.94,   // icon buttons, ADD
```

`Easing.bezier(0.2, 0, 0, 1)` is also Material's "standard" curve [S12].

**Rules**

| Situation | Properties | Duration | Easing |
| --- | --- | --- | --- |
| Enters | opacity 0→1, translateY 12→0 | 220 | `out` |
| Leaves | opacity 1→0, no travel | 150 | `in` |
| Open deeper screen | incoming translateX 48→0 and opacity 0→1; the screen below stays still | 260 | `emphasized` |
| Go back | outgoing translateX 0→48 and opacity 1→0 | 200 | `in` |
| Open cart | incoming translateY 48→0 and opacity 0→1 | 260 | `emphasized` |
| Switch tab | old fades out 60, new fades in 100 | 160 | linear |
| Sheet | translateY height→0, scrim 0→1 | 260 in, 200 out | `out` / `in` |
| Number changes | old digit moves 14 and fades; new digit follows | 160 | `out` |
| Error shake | translateX 0, −6, 6, −4, 0 | 200 total | linear |

**Limits**

- Animate `transform` and `opacity` only, with `useNativeDriver: motion.native`. Never width, height, margin, top or colour.
- To change colour, crossfade two stacked layers.
- One expressive animation at a time. At most two loops on screen, and none while the app is in the background or the screen is covered.
- Never delay a tap's result until an animation ends.
- Partner apps use only: press, tab fade, sheet, toast, value change, and the alerts in sections 7 and 8.

**Reduced motion** (`useReducedMotion()` exists): no travel, scale, stagger, auto-scroll or loops. Replace with a 100 ms fade, or an instant change. Skeletons stay still.

---

## 5. Shared components

Customer components live in `customer-app/src/components/`. New generic ones go in a new `ui` folder. The partner apps are separate packages and Metro must not resolve a second copy of React, so **copy small components into each app**, as `StateView` already is. Do not create a shared package.

Build each on **`TouchableOpacity`**, not `Pressable`: existing tests locate controls by that element name (section 9.5).

### 5.1 PressableScale

NEW `customer-app/src/components/ui/PressableScale.tsx`

- `TouchableOpacity` with `activeOpacity={1}` and an inner `Animated.View`.
- Press in: scale to `pressScale` in 90 ms. Release: back to 1 in 160 ms, `out`.
- Props: `size="card" | "small"`, `haptic?: 'light' | 'select'`, plus all touchable props. Disabled: no scale, 45% opacity.
- Do not wrap a whole card if it contains another button; scale the photo and text area only.

### 5.2 Buttons

Extend `customer-app/src/components/Button.tsx`.

| Kind | Look | Height |
| --- | --- | --- |
| Primary | `primary` fill, white 16/600 | 52 |
| On dark | lime fill, `primaryDark` text | 48 |
| Secondary | white, 1 px `controlBorder`, green text | 48 |
| Quiet | green text only | 44 |
| Destructive | white, `error` text and border | 48 |

Radius 14. Loading: the label fades out in 120 ms while a small spinner fades in; **the width does not change** and the button is disabled. Set `accessibilityState={{ busy, disabled }}`.

### 5.3 ADD to stepper

Rewrite inside `customer-app/src/components/QuantityStepper.tsx`; use it in the dish row, the product card, search results and the cart.

- One fixed box: **104 × 44**, radius 14. In a grid it fills the card width. The box never changes size.
- Layer A (quantity 0): white, 1 px green border, "ADD" 14/800 in `primary`.
- Layer B (quantity 1 or more): `primary` fill, white "−", number, "+". Each side button is 40 × 44 with outward `hitSlop` of 4.
- Tap ADD: haptic `light`; layer A fades out in 80 ms; layer B fades in and scales from 0.92 to 1 in 160 ms, `out`.
- Quantity change: the old digit moves up 14 and fades, the new one rises from below, 160 ms. Reversed when decreasing.
- Back to 0: layer B fades out in 120 ms, layer A fades in.
- Do not wait for the server. The cart is already optimistic. If it fails, the number rolls back with the same animation and a toast explains.
- Unavailable: a grey, non-tappable "Out of stock" or "Closed" label in the same box.
- Labels: "Add {item}", "Remove one {item}", "Add one more {item}"; the number is announced politely.
- Keep the text characters "−" and "+" as the only text of those buttons; tests look for them.

### 5.4 Sticky cart bar

Rework `customer-app/src/components/CartSummaryBar.tsx`.

- 60 high, radius 18, `primary`, level 2 shadow, 16 from the sides, 12 above the tab bar or safe area.
- Left: "2 items" 12/600 in `#CFE0D6`, then the total 18/800. If the total is still syncing, dim the last known total to 60% rather than printing "Updating…". Right: "View cart" and a lime arrow circle.
- Second line when there is more than one cart: "Food · {restaurant}" truncated. Real cart data only.
- Appears: translateY 72→0 and opacity 0→1, 220 ms, `out`. First item only: the arrow circle pops 0.8→1 with `bouncy`.
- Item added: the whole bar pulses 1→1.02→1 in 160 ms.
- Disappears: translateY 0→72 in 150 ms, then unmounts. Keep the last cart values while it leaves.
- "To confirm" and "Needs attention" states keep today's words and logic.
- Add bottom padding to lists (bar height + 24) so the last row is reachable.

### 5.5 Search bar

NEW `customer-app/src/components/ui/SearchBar.tsx`, taken from `SearchRow` in `customer-app/src/components/home/HomeHeader.tsx`.

- 52 high, white, radius 16, search icon 20, text 16.
- Two modes. **Entry** (Home): the whole bar is a button that opens the search screen. **Field** (search screen, menu): real input with a clear button.
- Rotating hint: one word group changes every 2.6 s; old moves up 14 and fades, new rises, 200 ms. Fix it to use the native driver. Stop when the screen is covered or reduced motion is on.
- **Remove the microphone** on phones: today it only shows a tip about the keyboard. It can return when voice search is real.

### 5.6 Category rail

NEW `customer-app/src/components/ui/CategoryRail.tsx` (grocery shop only)

- 76 wide, full height, white, right border. Each entry at least 84 high: 48 round image, two-line 11/600 label.
- The backend has no category picture. Use the first available product photo in that category, else a basket icon. Never a stock photo of something the shop may not sell.
- Selected: `surfaceGreen` background, label in `primary`, and a 3 × 40 green bar on the right edge that slides to the new entry (translateY, `snappy`).
- Tap: the grid fades out 60, scrolls to the top, fades in 100. The rail scrolls to keep the selected entry in view.

### 5.7 Restaurant card

Keep the row in `RestaurantListItem` (`customer-app/src/components/home/HomeSections.tsx`). Do not revive the old card inside `customer-app/src/components/RestaurantCard.tsx`; that file is still needed for its types.

- Photo 112 × 128, radius 18, on the left. Text on the right: name 16/800 (two lines), `15–20 min · 1.2 km`, cuisines (one line), area, offer strip.
- **Every value comes from the feed.** ETA from `formatEta(outlet.deliveryEta)`, distance from `distanceKm`, cuisines from `cuisinesByOutlet`, offer from `offerTitle`. No star rating.
- Favourite: a heart in a 44 × 44 target on the photo; on save it scales 0.8→1 with `bouncy`.
- Closed: white veil at 55% over the photo with a "Closed" tag; text stays readable; still opens so people can browse.
- Whole-row press uses `card` scale.

### 5.8 Product card (grocery) and dish row (food)

- **Product card**, `customer-app/src/components/ItemGridCard.tsx`: white, 1 px border, radius 18, padding 8. Photo square with `contain` on white. Then pack size 12, name 14/600 (two lines, fixed height so rows align), price and struck price, discount tag top left, stepper full width. Fixed heights let the list skip measuring.
- **Dish row**, `customer-app/src/components/MenuItemCard.tsx`: text left, photo 120 × 112 right, stepper overlapping the photo's bottom edge by 18. Veg mark, name 16, price, two-line description. Tap the text or photo to open the item sheet.
- Veg mark: keep the colour, and make non-veg a **triangle** rather than a dot in `customer-app/src/components/VegBadge.tsx`, so it does not rely on colour alone.

### 5.9 Bottom sheet

NEW `customer-app/src/components/ui/BottomSheet.tsx`, from the pattern in `customer-app/src/components/LaunchingSoonModal.tsx` (the best-animated dialog today).

- `Modal` with `transparent`, `animationType="none"`, `statusBarTranslucent` and **always** `onRequestClose`.
- Radius 24 on top, handle 36 × 4, title 20/800, close button 44, content scrolls, action fixed at the bottom above the safe area. Maximum height 88%.
- In: scrim fades 0→1 and the sheet rises, 260 ms, `out`. Out: 200 ms, `in`; unmount after it ends. The scrim must **not** move with the sheet (it does today in `customer-app/src/components/ExploreFiltersSheet.tsx`).
- Drag down on the handle area only, with `PanResponder`: close past 80 px or a fast flick, else settle with `gentle`.
- Focus moves to the title. The backdrop is a labelled "Close" button.

NEW `customer-app/src/components/ui/ConfirmSheet.tsx`: title, one sentence, two stacked buttons, safe choice last. For replace cart, clear cart, cancel order.

### 5.10 Tabs

- **Bottom tab bar** (in `customer-app/App.tsx`): 60 plus safe area. Icon 24, label 12. The `surfaceGreen` pill scales in behind the selected icon, 160 ms; outline and filled icons crossfade in 120 ms. Cart badge pops 0.8→1 when the count rises. Tapping the selected tab scrolls that screen to the top.
- **Underline tabs** (menu categories, order filters): NEW `customer-app/src/components/ui/PinnedTabs.tsx`. 48 high; a green 3 px line slides under the selected label with `snappy` (move with translateX, stretch with scaleX).

### 5.11 Skeleton

NEW `customer-app/src/components/ui/Skeleton.tsx`

- Blocks in `skeleton` colour in the shape of the real content.
- All blocks share **one** `Animated.Value`: opacity 1→0.55→1, 700 ms each way. No moving shine: it costs a masked layer per block and says nothing more.
- Wait 150 ms before showing, so fast replies do not flash. On arrival, content fades in over 150 ms without moving.
- Presets: restaurant row, tile rail, dish row, product grid, order card, tracking.
- The container announces "Loading"; the blocks are hidden from screen readers.

### 5.12 Empty and error

Rework `customer-app/src/components/ScreenEmptyState.tsx` to match the partner apps' `rider-app/src/components/ui/StateView.tsx`: tones neutral, error, warning; icon, title, one sentence, one button; a compact form for inside a page.

| State | Words | Button |
| --- | --- | --- |
| No connection, nothing loaded | "No internet connection" / "Check your network and try again." | Try again |
| No connection, content on screen | A strip under the header: "You're offline. Showing what we last loaded." | Retry |
| Server error | "Something went wrong" / "It's not you. Please try again." | Try again |
| Nothing found | "No results for '{term}'" | Clear search |
| Out of area | Keep today's words, which name the real service area | Change address |

**An error must never look like an empty list.** Tell them apart by the failure, not by the array length. There is no network-status library; treat a request that never reached the server as offline.

### 5.13 Toast

NEW `customer-app/src/components/ui/Toast.tsx` with a host near the root and a `showToast()` function.

- Charcoal, white 14 text, radius 14, above the cart bar. One at a time; a new one replaces the old.
- In: translateY 16→0 and fade, 200 ms. Out: 150 ms. Stays 3 s, or 5 s with an action. Swipe or tap to dismiss.
- `accessibilityLiveRegion="polite"`.
- For things that already happened ("Saved to Eat List"). **Never for payment problems, and never as the only place an error appears.**

### 5.14 Which dialogs change

| Today | Becomes |
| --- | --- |
| "Replace cart?", clear cart, cancel order | ConfirmSheet, same choices and same logic |
| Cart update failed, saved, copied, call failed | Toast |
| Form problems | Text under the field, plus the shake |
| Delivered, cancelled (tracking) | A state on the page itself |
| Payment failed, payment unknown, conflict, unconfirmed add | **Keep the words and the buttons exactly.** Restyle only in Phase 7, and only with the existing tests green |

### 5.15 Haptics

NEW `customer-app/src/utils/haptics.ts` exporting `tapLight()`, `select()`, `success()`, `warn()`.

Until the native build in Phase 6 it must be an **empty function** and must not import `expo-haptics`: on an APK without that module, importing it can crash the app. After the build: ADD and stepper `light`; tab, switch and chip `select`; order placed and delivered `success`; blocked action `warn`. Never on scroll, load or a timer. On Android, use `performAndroidHapticsAsync`, which the docs prefer [S13].

---

## 6. Customer app, screen by screen

Common states on every screen: **loading** = skeleton; **empty** and **error** = section 5.12; **offline** = strip if content exists, full state if not; **pull to refresh** = keep the content on screen while refreshing. They are listed below only where a screen differs.

### 6.1 Launch

File: `customer-app/src/components/motion/StartupSplash.tsx`

- **Layout:** native splash (green mark on `#F3F7EE`, section 10) → the same colour in the in-app splash → character, wordmark, tagline → Home.
- **Change:** minimum ride from 1700 to **1000 ms**, and leave as soon as fonts and session are ready after that. Google advises keeping splash animation within 1000 ms [S21]. Keep the 4-second safety limit. `customer-app/src/components/motion/StartupSplash.spec.tsx` asserts the old number; change it in the same commit.
- **Memory:** replace the 3840 × 2880 sheet with 24 frames of 320 × 320 in a 6 × 4 grid (1920 × 1280, about 9 MB decoded instead of 42). Regenerate from `tools/startup-characters`; do not simply squash the picture.
- **Animation:** exit scene translateX 0→48 and fade, 300 ms `in`; then Home fades in 150 ms. Reduced motion: still poster, 150 ms fade.
- Home should already be loading behind the splash, so its skeleton is rarely seen.

### 6.2 Login

File: `customer-app/src/screens/AuthModalScreen.tsx`

- **Layout:** close button; title "Sign in to continue"; one line on why; `+91` phone field (56 high, number pad); primary "Send code"; "or"; Google button in its own approved style; legal links.
- **Code step:** "Code sent to +91 …" with **Change**; six boxes 48 × 56 drawn over **one** hidden `TextInput` (keeps paste and SMS autofill working); "Resend in 24s" from the existing `cooldown`; "Verify".
- **States:** sending, wrong code, expired, too many tries, offline. Show each **once**, under the field; remove the duplicate dialog.
- **Animation:** phone → code: old content moves −48 and fades 160 `in`, new comes from 48 in 260 `emphasized`. The active box border crossfades in 120. Wrong code: shake, `warn()`, keep the digits selected. Verified: tick pops with `bouncy`, sheet closes after 300.
- Auto-submit on the sixth digit once; never resubmit on its own after a failure. Keep dev-only buttons dev-only.

### 6.3 Address

Files: `customer-app/src/components/location/LocationPicker.tsx`, `customer-app/src/components/AddressSelectionModal.tsx`, `customer-app/src/components/location/MapPinView.tsx`

- **Address sheet:** "Use current location" first, then saved addresses with label, one line and a tick on the current one, then "Add new address". Choosing one closes the sheet and Home's address crossfades (160).
- **Picker:** keep the steps search → map → details. The pin stays centred: it lifts 10 px with its shadow shrinking while the map moves (120), and drops with `bouncy` when the map stops. The address line crossfades when it resolves.
- **Bottom panel:** address, distance note if far away, "Confirm location". Details step: flat or house, floor, landmark, label chips, "Save address".
- **States:** permission refused (explain; offer search), out of area (today's rule and words), slow lookup (one skeleton line).
- Android back goes details → map → search → closed.

### 6.4 Food home

Files: `customer-app/src/screens/HomeScreen.tsx`, `customer-app/src/components/home/HomeHeader.tsx`, `customer-app/src/components/home/HomeSections.tsx`, `customer-app/src/components/home/VerticalSwitch.tsx`

**Top to bottom**

1. **Food | Grocery switch.** Stays pinned at the very top, 44 high.
2. **Address row** on the green gradient: pin icon, label ("Home"), one-line address, chevron. Avatar 40 (44 target) on the right.
3. **Search bar** (Entry mode) and the **VEG switch** beside it.
4. **Banner carousel** from the admin's sections.
5. **"What's on your mind?"** cuisine circles, 72 px, two rows that scroll sideways together when there are more than eight.
6. **Admin sections** in the admin's order: tiles, offer rails, curated rows.
7. **Favourites**, only when there are some.
8. **"{n} restaurants near you"** with filter chips: Open now, Favourites. Then the restaurant rows.

Move the four shortcuts (food, instant, dining, scenes): three of them only say "coming soon". **Default: hide the ones that are not live,** and hide the row if just one is left. This is owner question 3.

**Pinned header.** When the search bar reaches the top, a white 60-high bar slides in with search and VEG: translateY −60→0 and opacity 0→1, driven by scroll position over 24 px. Implement with `Animated.FlatList`, `Animated.event(..., { useNativeDriver: motion.native })` and one absolutely placed copy. Hide the off-screen copy from screen readers.

**Interactions and motion**

| Trigger | Motion |
| --- | --- |
| First load | Skeleton → content fade 150. First six rows rise 12 with 40 ms steps, **once per app start** |
| Food ↔ Grocery | Thumb slides (`snappy`), label colours crossfade 120, body fades through 160 |
| Banner | Snaps to pages; advances every 5 s only while visible; stops for good after a touch; active dot stretches with scaleX in 160 |
| VEG on | Thumb slides 160 `out`, track crossfades; the list fades 100/150; the existing veg note appears |
| Cuisine circle | Press scale; the list below fades through; chip with "×" shows the active filter |
| Restaurant tap | Press scale, then open (section 4.6) |
| Back from a restaurant | Same scroll position, no reload, no entrance animation |

**States:** no address yet → a prominent "Set delivery location" card; out of area → today's notice; every shop closed → list still shown with the "Closed" veil; load failed → error state, once (today it can show two empty texts).

**Layout note:** `customer-app/src/theme/homeLayout.ts` uses `gutter`; re-check card widths after the change to 16.

### 6.5 Search

Today results replace part of Home. Make it a screen: NEW `customer-app/src/screens/SearchScreen.tsx`, reusing `customer-app/src/hooks/useHomeSearch.ts` and `SearchResults`.

- **Layout:** back, focused search field; before typing: **Recent searches** (chips) and the cuisines from the current feed. After two letters: tabs **Dishes** and **Restaurants** (Grocery: **Items** and **Shops**) with counts.
- Dish result: veg mark, name, price, restaurant, photo and **the stepper**. Adding from here uses `customer-app/src/hooks/useMenuCartActions.ts`, including its replace-cart question.
- Recent searches are kept **on the phone** only (up to 8, with "Clear"), in new keys via `expo-secure-store`, which is already installed. Do not call them "trending" or "popular": there is no such data.
- **Motion:** the screen fades in 120 while the bar rises 12; keyboard opens at once. Typing: keep old results at 50% until new ones arrive, then crossfade 120. Never flash a spinner per letter.
- **States:** under two letters, searching (three skeleton rows after 150 ms), nothing found, offline.
- Keep the 350 ms delay and the two-letter minimum; the backend rejects shorter.

### 6.6 Restaurant menu (food)

File: `customer-app/src/screens/RestaurantDetailScreen.tsx`

**Top to bottom**

1. Back, name (fades in once the big title has scrolled away), search and cart buttons, 44 each, 56-high bar.
2. **Restaurant card:** cover photo at 2.1:1, name 24, area, and only the true facts: ETA, distance, Open or Closed. Drop "Up to N km" (it describes the shop, not this customer).
3. Offer strip, if `offerTitle` exists.
4. Menu search and the **Veg only** switch.
5. **Pinned category tabs** (`PinnedTabs`).
6. **Sections by category**, each titled with its count, containing dish rows.
7. Floating **Menu** button, bottom right above the cart bar; opens a sheet listing categories and counts.
8. Cart bar.

**Behaviour**

- Categories **jump** instead of filter. Use `SectionList`; tab → `scrollToLocation`; the active tab follows `onViewableItemsChanged`. While jumping, ignore scroll updates until it settles so the underline does not flicker. Add `onScrollToIndexFailed`: scroll to the estimated offset, then retry once.
- Search filters across all sections and hides empty ones. While searching, hide the tabs and the Menu button.
- Opened from a dish (`featuredDishId`): scroll to it and flash its background with a `surfaceGreen` layer, 0→1→0 over 900 ms. Do not move it to the top of the list as today.
- **Dish sheet** (NEW `customer-app/src/components/DishSheet.tsx`): photo 4:3, veg mark, name, full description, price, save to Eat List, stepper. No options or add-ons; the backend has none.

**Motion:** cover photo translateY at 0.4 of the scroll (native driver); title crossfade over 24 px; opening the menu index 260, choosing a category closes it in 200 and then jumps.

**States:** loading = header from the data we already have plus skeleton rows, so the screen is never blank; closed = one amber strip "Closed right now. You can still browse." and grey "Closed" boxes instead of ADD (no reopening time: the API does not send one); veg filter empties the menu = message with "Show all"; error = retry under the header.

### 6.7 Grocery home

Same file as Food home, grocery section.

1. Switch, address, search ("Search grocery shops and items").
2. **Shop by category:** tiles, four per row, built from the category names the feed already returns in `categoriesByOutlet`, most common first, up to eight. A tile filters the shops below that sell it. Text and a basket icon only; there is no category artwork yet.
3. **Shops near you:** the restaurant row with grocery words.
4. A quiet, honest strip while checkout is off: "Browse and build your cart. Grocery checkout is coming soon."

Do not add banners, "10 minutes" claims or product rails: this feed returns no sections and no products. See section 13.

### 6.8 Grocery shop: category and product

Files: `customer-app/src/screens/RestaurantDetailScreen.tsx` with NEW `customer-app/src/components/shop/GroceryShopView.tsx`

- **Layout:** compact header (back, shop name, ETA, search); under it, **category rail 76** on the left and a **two-column product grid** on the right. At 360 px wide the grid gets 284: 8 padding, 8 gap, so cards of about 130.
- The rail **filters** here (food jumps; grocery filters). It keeps the list short on weak phones. Order: "All", then the shop's own order.
- **Product sheet:** image with `contain`, name, pack size, price, description, stepper.
- On a tablet or the web, three or more columns using the existing width rule.
- **Motion:** rail bar slide, grid fade-through, stepper, cart bar. No stagger in the grid.
- **States:** skeleton rail and six cards; out of stock greyed in place; shop closed strip.

### 6.9 Cart and checkout

File: `customer-app/src/screens/CartScreen.tsx`. **Presentation only.** Keep one page.

**Top to bottom**

1. Header: back, "Your cart", restaurant name. **Clear** is a quiet text button and opens a ConfirmSheet. Remove the decorative steps.
2. Any safety banner, unchanged and first: `customer-app/src/components/GuestSyncBanner.tsx`, `customer-app/src/components/UnconfirmedAddsBanner.tsx`, active-order banner, checkout notice.
3. **Delivery card:** address with Change; ETA only if we have it.
4. **Items:** veg mark, name, pack size, price, stepper. "Add more items" goes back to the shop.
5. **Note for the restaurant.**
6. **Coupon:** code entry, as today. The API has no list of coupons, so do not show one.
7. **Bill:** rows from the server, two decimals. Discounts in green. "You save ₹X" only when `discountAmount` plus `dishSavings` is above zero.
8. Cancellation note, in today's words.
9. **Pay bar**, pinned, 76 plus safe area: "To pay ₹249.00" on the left, button on the right.

**The button keeps the exact label text "Proceed to Pay"** (and "Updating cart…", and "Checkout" for grocery); tests find it by that text. Put the amount in a separate `Text`.

| Trigger | Motion |
| --- | --- |
| Quantity | Stepper motion. Changed bill figures move a digit, 160. **The total shows a dimmed old value until the server's total arrives** |
| Remove an item | Row fades and moves −48 in 160, then the gap closes. Undo is **not** offered: it would need new cart logic |
| Coupon accepted | Green tick pops, discount row fades in, `success()`. No confetti |
| Coupon refused | Shake and today's message |
| Pay pressed | Label ↔ spinner. A full-page veil "Opening secure payment…" while the session is made. No playful motion around money |

**States:** empty; items unavailable (row greyed, reason, Remove); signed out ("Sign in to order"); no address ("Add delivery address"); payments switched off (today's words); grocery → today's "coming soon" page, same title.

**While an order or payment request is running, Android back must do what the on-screen back button does at that moment,** no more. Do not cancel or repeat a payment.

### 6.10 Order placed

File: `customer-app/src/components/OrderConfirmationModal.tsx`

- **Remove the "Phase 2 testing mode" text.** Show the payment state in plain words from the real status: "Paid" or "Payment being confirmed". If it is not confirmed, do not celebrate; show the calm pending state.
- **Layout:** green top third with the tick, "Order placed", order number, restaurant; address; total; primary **Track order**, quiet **Back to home**.
- **Motion (expressive, once):** scrim 160 → circle scales 0→1 with `bouncy` → tick fades and scales 0.6→1 at 160 ms → one lime ring grows 1→1.6 and fades, 420 ms → text rises with 40 ms steps. Total under 1.2 s, with `success()`. Buttons work from the first frame.
- Keep the two buttons as the only exits; do not move on by itself.

### 6.11 Live tracking

Files: `customer-app/src/screens/DeliveryTrackingScreen.tsx`, `customer-app/src/components/tracking/TrackingMap.tsx`

**Keep the design: green header, light map, blue road line `#2368E8`, black pins, moving scooter.** Do not touch the scooter's movement code. Refine only:

- Skeleton in the same shape instead of a spinner.
- Headline and ETA crossfade 160 when they change. The ETA never animates through numbers it does not have.
- The dot of the current step pulses softly (opacity 1→0.5, 700 ms); completed steps get a tick that pops once.
- When a rider is assigned, the rider card rises in (220) with a toast "{name} is delivering your order".
- **Recentre** button (44) appears after the customer moves the map; fades in 150.
- Delivered: the page itself changes: tick, "Delivered", then the rating prompt. No dialog on top. Cancelled: an error-toned state with the reason and refund status if the API gives them.
- "Last updated 2 min ago" when live updates stop, using the existing recovery logic.
- The rider's phone number is not in the API. Keep "Call restaurant"; do not show a dead rider call button.

### 6.12 Orders

File: `customer-app/src/screens/OrdersScreen.tsx`

- **Rename the tab "Reorder" to "Orders"** until reordering exists (owner question 2).
- **Layout:** title; active orders first as green cards with status, a small four-part progress bar and **Track**; then past orders by month.
- **Card:** restaurant, date and time, item count, total, status in normal case ("Delivered"), refund line if any, and one or two actions: Pay now, Cancel, Track, Rate.
- The list API sends no dish names or photos, so do not leave a space for them. Tapping a card opens a details sheet using the existing order-details call, which does return items.
- **Fix:** a failed first load must show the error state, not "No orders".
- **Motion:** skeleton cards; status changes crossfade; rating stars fill one after another, 40 ms apart.

### 6.13 Eat List

Files: `customer-app/src/screens/EatListScreen.tsx`, `customer-app/src/components/eat-list/EatListEditor.tsx`

Apply the shared header, chips, sheet, empty state and stepper; keep every feature. Saving a dish: the bookmark pops and a toast says "Saved to Eat List" with **View**. This is Fleet24's own idea; give it care, not a redesign.

### 6.14 Profile

File: `customer-app/src/screens/ProfileScreen.tsx`

- **Layout:** name, phone, Edit; then grouped rows of 56 with icon and chevron: **Your orders, Eat List, Favourites, Saved addresses**; **Help and support**; **Privacy, Terms, Delete account**; Log out last, quiet, with a ConfirmSheet; app version.
- Signed out: one card "Sign in to see your orders and addresses" with a button; legal rows in the same style.
- The same row component everywhere. No artwork here.

### 6.15 Navigation shell

File: `customer-app/App.tsx`

- NEW `customer-app/src/navigation/LayerStack.tsx`: Home stays mounted underneath; restaurant, cart, search and tracking open as layers over it, tab bar included.
- Order from bottom to top: tabs → search → restaurant → cart → tracking. A layer stays mounted during its 200 ms exit, then unmounts.
- Covered layers: `pointerEvents="none"`, hidden from screen readers, loops and carousels paused. Pass an `isActive` prop to Home.
- Because Home no longer remounts, refresh it quietly when it becomes visible again **after 5 minutes**, or after the address changes.
- Keep only Home and the open layers alive. Orders, Eat List and Profile may unmount as they do today; memory matters more.
- NEW `customer-app/src/hooks/useAndroidBack.ts`. React Native runs the newest listener first; returning `true` stops there, and with no listener the app exits. It does not fire while a `Modal` is open, so every `Modal` needs `onRequestClose` [S16].

**Back order:** open sheet → inner step of the current layer → top layer → search text → other tab goes to Home → Home scrolled down goes to the top → on Home at the top, the first press shows the toast "Press back again to exit" for 2 s, the second exits.

- Leave `predictiveBackGestureEnabled` at `false` in `customer-app/app.json`.
- Status bar: light icons on Home, tracking and order placed; dark elsewhere. Check it during each transition.

---

## 7. Rider app, screen by screen

**Start only after the floating-bubble work is merged.** Rules for this app: main buttons 56 to 64 high; text at least 14, addresses 18 to 20; high contrast; no parallax, stagger, carousels or confetti; **nothing may delay or cover the next action or the map.** Motion uses battery; loops stop when the app is in the background.

### 7.1 Launch, login, sign-up, status

- **Launch** (`rider-app/src/components/motion/StartupSplash.tsx`): minimum 800 ms, lighter sprite sheet, as in 6.1. If a delivery is active, skip the character.
- **Login** (`rider-app/src/screens/RiderLoginScreen.tsx`): the same six-box code step and visible resend timer.
- **Registration** (`rider-app/src/screens/RiderRegistrationScreen.tsx`): same fields and checks, shown as three steps (You → Vehicle → Documents) with a progress bar, fixed "Continue", and answers kept when going back. Push motion between steps.
- **Status** (`rider-app/src/screens/RiderApplicationStatusScreen.tsx`): icon, one sentence, what happens next. Keep the 30-second check. Approval: tick and "You're approved", then Home.

### 7.2 Home while waiting

File: `rider-app/src/screens/RiderHomeScreen.tsx`

1. **Header:** zone from `serviceArea`, avatar.
2. **Map**, filling the upper part, about 45% of the screen.
3. **Status card over the map's lower edge:** "You're online" / "Waiting for the next order", or "You're offline". Small truthful chips for GPS and connection, with words as well as colour.
4. **Go online / Go offline**, 64 high, fixed at the bottom above the tabs. Keep `accessibilityRole="switch"`, `minHeight: 56` in the source, and the words "Go online" and "Go offline": `rider-app/test/partner-design.test.mjs` checks them.
5. **Earnings:** the available balance, labelled "Available balance". **Do not show today's earnings or deliveries yet:** the backend does not send them, and `rider-app/src/api/riderApi.ts` turns the missing values into ₹0.00 and 0, which would look like a real zero (section 13).

- **Rename "Delivery offers"** to "Your next order" and drop the pool wording: the rider does not choose.
- **Any location or background warning stays above everything and unchanged** (`rider-app/src/components/BackgroundAccessNotice.tsx`).
- **Motion:** online/offline crossfades two stacked cards, 220. One slow ring (scale 1→1.3, fade, 1.6 s) around the status dot while online and waiting. The button is busy until the server confirms: do not show "online" early.

### 7.3 New order

- The full-width card slides from the top (translateY −120→0, 220 `out`): "New order", pickup name, distance if known, "It's yours. Go to pickup." It stays until the rider opens or dismisses it.
- Vibration follows the current notification behaviour; do not add a second alarm.
- No countdown, accept or reject.

### 7.4 Active delivery

File: `rider-app/src/components/ActiveDeliveryView.tsx`

1. **Where to go:** "PICKUP" or "DROP", place name 20/800, address 16, distance from `toTargetDistanceText`.
2. **Two large buttons side by side:** Directions (filled, 56) and Call (outlined, 56).
3. **Map**, 40% of the height.
4. **Progress:** one bar with four parts and the current step in words, replacing five tiny labels.
5. **Order:** items with large quantities, note, order number.
6. **Fixed bottom dock:** one main button, 64 high, with the next step's label from `rider-app/src/utils/deliveryStage.ts`; "I can't complete this delivery" below it, quiet, only before pickup.

- **Keep the confirmation** before "Mark delivered". It may become a sheet with the same two choices.
- **Motion:** on success the old step moves up 12 and fades (100), the next comes in (200), and the progress part fills with scaleX (220). Only after the server accepts. On failure: shake, a clear line above the button, button ready again.
- **Completed (expressive):** green sheet with tick, "Delivered" and the order number. Show the amount earned **only if the server returned it.** One button: "Done".
- Everything must work one-handed and with the phone at arm's length. Test in bright light.

### 7.5 Earnings

Files: `rider-app/src/screens/RiderEarningsScreen.tsx`, `rider-app/src/components/EarningsCard.tsx`

- **Remove invented values:** the "Base ₹30" fallback, the invented distance fallback, "100% Pay Guaranteed", and the "Today" label on a total balance. Hide a missing part.
- **Layout:** available balance 32/800 with **Withdraw** (52); history grouped by day, each entry with only the parts the API sent.
- **Withdraw** as a bottom sheet: large amount field, "All" chip, today's checks and wording unchanged. Never animate a balance counting up; show the real figure at once.

### 7.6 Account

File: `rider-app/src/screens/RiderAccountScreen.tsx`

- **Replace every invented fallback with "Not added"** and an Edit action: plate, licence, email. Replace the fixed "Greater Noida Central" with the real `serviceArea`, or hide the card.
- Rows of 56: vehicle, documents, support, log out (blocked during a delivery, as today).

---

## 8. Restaurant app, screen by screen

Used on a counter phone or tablet by busy people with wet hands. Main actions 56 high. Colour always comes with a word. Keep `restaurant-app/src/utils/partnerWording.ts` as the source of words, so a grocery shop never reads "kitchen".

### 8.1 Orders

Files: `restaurant-app/src/screens/RestaurantOrdersScreen.tsx`, `restaurant-app/src/components/KitchenOrderCard.tsx`, `restaurant-app/src/components/KitchenHeader.tsx`

- **Header:** one row on phones, about 64: outlet name, connection dot with word, and the **Accepting orders** switch. Sync and sound move to a small menu. The connection state becomes a full strip only when it is **not** connected.
- **New order card, open by default:** order number 18/800, age, items with **quantities 18/800**, notes on an amber strip, total; **Accept** (green, 56, two thirds) and **Decline** (outlined, one third) visible without expanding. This is the biggest win in this app.
- Preparing and Ready cards: collapsed two-line summary, main action visible.
- **Order age:** neutral, then amber with the word "Waiting" after 5 minutes for a **new** order. Do not call an order "late": the app has no promised time.
- **New-order alert:** a full-width lime strip slides down (220): "New order #… · 3 items" with **View**, which selects the New tab and scrolls to the card. The new card's border fades in and out twice, then stays. Keep the present sound and vibration behaviour.
- **Accept:** the button is busy; when the server confirms, the card fades and moves 48 to the right (200), and the target tab's count pops. No optimistic status change here.
- **Decline:** bottom sheet with today's reasons as 48-high rows. Add the missing `onRequestClose`.
- **Tabs:** New, Preparing, Ready, History with counts; underline slides.
- **Wide screens (1280 and up):** keep the three-column board and its logic; new cards fade in at their place.
- **States:** skeleton cards on first load only. The 15-second poll must not show loading or move the list. Error: keep old orders on screen with a "Not updated since 7:42" strip.

### 8.2 Menu

File: `restaurant-app/src/screens/RestaurantMenuScreen.tsx`

- **Row:** photo 64, name, price, discount, and a full-size availability switch with the word "Available" or "Sold out". Tap the row to edit.
- **Availability:** the switch moves at once and shows a small spinner; on failure it slides back with a line of text. Keep the existing request and lock.
- **Fix:** a failed load shows the error state with retry, not an empty menu.
- **Edit form:** full-height sheet with a fixed Save button; order: photo, name, price, pack size (grocery), category, veg, discount, description, available. Add `onRequestClose` to both dialogs; if something was typed, ask before closing.
- Search and category chips stay pinned while the list scrolls.
- The photo field takes a web link today. Uploading from the phone needs a picker and an endpoint for restaurants: section 13.

### 8.3 Outlets

File: `restaurant-app/src/screens/RestaurantOutletsScreen.tsx`

- Say "outlet", never "terminal". Card: name, address, big status word, full-size switch (no shrinking), then **Use this outlet**, Hours, Edit. With one outlet, skip the search and filters.
- **Hours:** one row per day with an Open switch and two time buttons that open a wheel or list in 15-minute steps, plus "Copy to all days". Build the list in JavaScript; no new library. Save the same format as today.

### 8.4 Profile

File: `restaurant-app/src/screens/RestaurantProfileScreen.tsx`

- Remove "Device & Security": "JWT with Auto-Refresh" and "Bi-directional WebSocket" mean nothing to an owner. Keep the app version.
- Show the radius only if known; do not default to 5 km.
- Show only what this person **can** do, in plain words.

### 8.5 Login, sign-up, status

- **Login** (`restaurant-app/src/screens/RestaurantLoginScreen.tsx`): six-box code; keep both timers.
- **Registration** (`restaurant-app/src/screens/RestaurantRegistrationScreen.tsx`): the same five sections as five steps with progress, answers kept in memory, first error focused. Do **not** save bank or PAN details to the phone. A review step before submit shows the account number masked.
- **Status** (`restaurant-app/src/screens/RestaurantApplicationStatusScreen.tsx`): three-step progress; keep the automatic check.

---

## 9. Technical approach

### 9.1 Libraries

| Library | Decision | New native build? | Why |
| --- | --- | --- | --- |
| React Native `Animated` (built in) | **Use for everything** | No | Every animation here is transform or opacity, which it runs natively. No new risk, and the existing motion file already uses it |
| `react-native-reanimated` + `react-native-worklets` | **Do not add now** | Yes | Strong for gesture-driven motion, but adds native code, start-up cost and new test mocks. Its own guide advises at most about 100 animated components on low-end Android [S17]. Reconsider only if sheet dragging is measurably rough on the Infinix |
| `react-native-gesture-handler` | **Do not add now** | Yes | Only sheet dragging needs gestures; `PanResponder` does it |
| `expo-image` | **Add**, Phase 6 | Yes | Disk and memory cache, decoding at display size, fade-in, recycling in lists [S18] |
| `expo-haptics` | **Add**, Phase 6 | Yes | Touch feedback [S13] |
| `expo-splash-screen` | **Add**, Phase 6 | Yes | Branded native splash without a white flash [S19] |
| `@shopify/flash-list` | **Do not add now** | Check first | `FlatList` tuned as below is enough for these lists. Reconsider if a shop has more than about 300 products and scrolling still drops frames |
| Lottie, SVG, linear gradient, bottom-sheet, navigation libraries | **No** | Some | Not needed. Gradients already work through `backgroundImage` styles |

"New native build" means: a new APK must be built and installed. JavaScript changes reach the phone through Metro; native modules do not. Expo Go is not an option, as the apps already use Google sign-in and maps.

**Batch all native changes into one build per app:** the three libraries, icons, splash and notification icon together. The rider APK should also contain the finished floating bubble, so build it once, after that merge.

`expo-haptics` adds the `VIBRATE` permission. It needs no prompt, but mention it in `docs/STORE_RELEASE_CHECKLIST.md`.

### 9.2 Performance rules

Target on the Infinix, in a **release-type build** (a debug build is always slower): 60 frames a second when scrolling Home, a menu and a shop; a tap's first change within 100 ms; no crash after opening ten restaurants in a row.

1. Native driver on every animation. Test with the JavaScript side busy: motion must stay smooth.
2. Scroll-linked motion through `Animated.event` only. Never `setState` in `onScroll`.
3. Lists: `React.memo` rows, stable `renderItem` and `keyExtractor`, fixed heights with `getItemLayout` where rows really are equal. Start with `initialNumToRender={8}`, `maxToRenderPerBatch={6}`, `windowSize={7}`; the defaults are 10, 10 and 21 [S15]. Loosen them if blank areas show during fast scrolling.
4. No long list inside a `ScrollView`.
5. Changing one item's quantity must re-render that row and the bar, not the whole menu. Check with a render counter.
6. **Images:** show at most twice the display size. A 112 photo needs about 336 px; a banner about 1080. The backend stores pictures as uploaded and does not resize them, so a big upload is a big download. `expo-image` lowers the memory cost, not the download; see section 13.
7. Re-export the bundled Home art above 60 KB at the sizes used. `customer-app/assets/images/family-food-hero.png` is 2.6 MB: confirm nothing uses it, then remove it.
8. At most two loops, both stopped when covered or in the background. The tracking map already updates 15 times a second; add nothing continuous next to it.
9. Shadows: section 4.4. No blur views.

SDK 58 removed `Modal`'s `animated` prop and some `StatusBar` props, and shrinks Android release code by default [S22]. So test a release-type APK before trusting any native build.

Measure before and after each phase: `adb shell dumpsys gfxinfo com.fleet24.customer`, only when the owner says the phone is free.

### 9.3 Accessibility

- Text contrast 4.5:1, large text and control outlines 3:1.
- Every control has a role, a label and a state. Icon-only buttons always have a label.
- Works at 200% text size: nothing important is cut off; rows grow.
- Colour is never the only signal.
- Reduced motion: section 4.6. Screen reader: when a layer or sheet opens, focus goes to its title; when it closes, focus returns.
- Toasts and changing totals announce politely, once.

### 9.4 Working on a low-RAM PC

- Run one Metro server at a time. Port 8081 may already be taken; use `npx expo start --port 8082`.
- Use `npm test -- --runInBand` for the customer app.
- The browser (`npx expo start --web`) is good for layout at 360 × 800, but **not** for judging motion, haptics, back button, shadows or speed. Those need the phone.

### 9.5 Tests that constrain the UI

Read these before editing. Keep their **assertions**; only widen their mocks.

| Test | What it fixes |
| --- | --- |
| `customer-app/src/context/CartWiring.spec.tsx` | Finds buttons by the element name `TouchableOpacity` and by text: "−", "+", "Proceed to Pay", "Updating cart…". Its React Native mock has **no `Animated`, `Easing` or `AccessibilityInfo`**: importing the motion file from the stepper will crash it until those are added to the mock |
| `customer-app/src/components/home/HomeHome.spec.tsx` | Small mock with a partial `Animated`; expects the roles and labels of switch, search and favourites, and that Home art falls back in order using an element called `Image` |
| `customer-app/src/components/motion/StartupSplash.spec.tsx` | Exact splash timings |
| `customer-app/src/components/tracking/TrackingMap.spec.tsx`, `customer-app/src/screens/DeliveryTracking.spec.ts` | Map and tracking behaviour |
| `rider-app/test/partner-design.test.mjs` | Five colours equal to the customer app; no `StyleSheet.create` in screens; no emoji; availability control wording |
| `rider-app/test/assigned-delivery.test.js` | Runs `ActiveDeliveryView` with a fixed list of allowed imports: **a new import needs an entry in the test.** No accept or reject wording; release link; "SHOP PICKUP" and "RESTAURANT PICKUP" |
| `rider-app/test/rider-map.test.js` | `RiderMap` structure |
| `restaurant-app/test/dispatch-status.test.js` | Runs `KitchenOrderCard` with a fixed list of allowed imports |
| `restaurant-app/test/kitchen-board.test.mjs` | Shared colours; `appStyles` in screens |
| `restaurant-app/test/restaurant-socket.test.mjs` | Exact socket subscribe and clean-up lines in the Orders screen |

First step of Phase 1: add one shared set of mock entries (`Animated` including `View`, `timing`, `spring`, `parallel`, `sequence`, `loop`, `event`; `Easing` including `bezier`; `AccessibilityInfo`; `PanResponder`; `BackHandler`; `Modal`) to `customer-app/test/react-native-mock.js` and to the specs that define their own.

---

## 10. App icons and splash

**Today:** the same Expo blueprint icon in all three apps, and no native splash setup.

### 10.1 Idea

One mark, three backgrounds, so the owner can tell his three apps apart on one phone.

**Mark:** a bold, forward-leaning **F** whose two arms are speed strokes with rounded ends, and a small round dot at the foot, suggesting a stop on a route. Flat, two colours, no gradient, readable at 24 px. Draw it from scratch.

| App | Background | Mark | Extra |
| --- | --- | --- | --- |
| Customer | `#193B2C` | Lime `#D9F078` | None |
| Rider | `#D9F078` | `#193B2C` | None |
| Restaurant | `#F5F8F5` | `#24533F` | Dot in `#E98755` |

Make **two or three variations** and show the owner a sheet with each at 192, 96 and 48 px, in a circle and a rounded square. **Do not build the APK until he picks one.** No scooter, burger, bag or map pin: every rival has them, and they blur when small.

### 10.2 Files, in each app's `assets`

| File | Size | Notes |
| --- | --- | --- |
| `icon.png` | 1024 × 1024 | Square, full bleed, no transparency, no rounded corners [S23] |
| `android-icon-foreground.png` | 1024 × 1024 | Transparent; **mark inside the central 61%** (Android's safe zone is 66 of 108 dp [S20]) |
| `android-icon-background.png` | 1024 × 1024 | Flat colour; or remove it and set `backgroundColor` |
| `android-icon-monochrome.png` | 1024 × 1024 | One colour on transparent, for themed icons |
| `splash-icon.png` | 1024 × 1024 | Transparent PNG; mark in `#24533F` within the central 60% |
| NEW `notification-icon.png` | 96 × 96 | White on transparent. The rider app now uses the full icon, which Android shows as a white square |
| `favicon.png` | 48 × 48 | |

Keep the source drawing: NEW `tools/brand-mark/mark.svg`, with a small export script beside it.

### 10.3 Configuration

In each `app.json`: set `android.adaptiveIcon.backgroundColor` to the app's background (the customer app still has Expo's `#E6F4FE`), and add:

```json
["expo-splash-screen", {
  "image": "./assets/splash-icon.png",
  "imageWidth": 160,
  "resizeMode": "contain",
  "backgroundColor": "#F3F7EE"
}]
```

`#F3F7EE` is the exact first colour of the in-app splash, so the change is invisible. Call `SplashScreen.preventAutoHideAsync()` at the top of `App.tsx`, outside any component, and `hide()` when the in-app splash has drawn its first frame. Add a 4-second fallback so it can never stick.

Check it in a preview or release build: Expo says neither Expo Go nor a development build shows the final splash correctly [S19, S23]. In the rider app, change only the notification icon path in the `expo-notifications` plugin entry; leave its location settings alone.

---

## 11. Phased build order

Each phase ships on its own and leaves the app working. Phases 1 to 5 are **JavaScript only**: no new APK.

| Phase | What the owner sees | App | New APK |
| --- | --- | --- | --- |
| 1 | ADD, stepper and cart bar feel alive | Customer | No |
| 2 | Back button works, no lost place, smooth screen changes | Customer | No |
| 3 | New Home with pinned search and skeletons | Customer | No |
| 4 | Real menu: jump tabs, Menu button, dish sheet | Customer | No |
| 5 | Search screen; Blinkit-style grocery shop | Customer | No |
| 6 | New icon, splash, sharper images, haptics | Customer | **Yes, one** |
| 7 | Clean cart, checkout and order-placed moment | Customer | No |
| 8 | Tracking polish, orders, login, address, profile, Eat List | Customer | No |
| 9 | Faster, clearer rider app and icon | Rider | **Yes, one** |
| 10 | One-tap accept and clearer restaurant app and icon | Restaurant | **Yes, one** |
| 11 | Final check on real phones, clean-up | All | No |

**Before Phase 1**

1. Get the base right. Branch from `main` **after** `release/grocery-merge` is merged (on 2026-12-23 that branch, commit `1fddb9d`, was three rider commits ahead of `origin/main`). Make sure this document is on that branch.
2. Install, then run each app's checks **before changing anything**, and write down the results. They were not run while this plan was written. Do not fix unrelated failures silently; report them.
3. Take "before" screenshots at 360 × 800.

**Checks for every phase**

- Customer: `npm test -- --runInBand`, `npx tsc --noEmit`, `npm run lint`. Rider: `npm test`, `npx tsc --noEmit`. Restaurant: `npm test`, `npm run typecheck`.
- `git diff --stat` shows no file from the "do not edit" list, except where a phase allows its presentation parts.
- No new hand-typed hex colour in the files touched. No text under the sizes in 4.3.
- Reduced motion on: everything still works. 200% text: nothing important is lost.
- Screenshots after, beside the before ones, including loading, empty and error.
- Say clearly what was checked on the phone, what only in the browser, and what not at all.

### Phase 1: foundations and the cart moment (customer)

**Files:** `customer-app/src/theme/motion.ts`, `customer-app/src/theme/tokens.ts`, `customer-app/src/components/QuantityStepper.tsx`, `customer-app/src/components/MenuItemCard.tsx`, `customer-app/src/components/ItemGridCard.tsx`, `customer-app/src/components/CartSummaryBar.tsx`, `customer-app/src/components/Button.tsx`, `customer-app/src/hooks/useMenuCartActions.ts` and `customer-app/src/hooks/promptUnconfirmedAdd.ts` (only how messages are shown), `customer-app/App.tsx` (toast and sheet host), `customer-app/test/react-native-mock.js`. NEW: the `ui` folder with PressableScale, BottomSheet, ConfirmSheet, Toast, Skeleton; `customer-app/src/utils/haptics.ts` (empty functions).

**Accept when**

- ADD, + and − each show a change within 100 ms, and the control never changes size.
- Ten fast taps on + give exactly ten, before and after the server replies.
- The cart bar slides in, pulses and slides out; the last list row is never hidden behind it.
- A failed add rolls back and says why. "Replace cart?" has the same choices and results as before.
- An unconfirmed add still asks the same question with the same options.

**Tests:** existing `CartWiring.spec.tsx` with the same assertions. New: stepper (add, remove, unavailable, labels), ConfirmSheet (confirm, cancel, Android back), Toast (replaces, dismisses).

### Phase 2: navigation shell (customer)

**Files:** `customer-app/App.tsx`, `customer-app/src/components/motion/ScreenTransition.tsx`, `customer-app/src/components/home/VerticalSwitch.tsx`, `customer-app/src/screens/HomeScreen.tsx` (`isActive`, refresh rule), `customer-app/src/components/location/LocationPicker.tsx`, `customer-app/src/screens/CartScreen.tsx` (back only). NEW `customer-app/src/navigation/LayerStack.tsx`, `customer-app/src/hooks/useAndroidBack.ts`.

**Accept when**

- The back order in 6.15 holds from every screen, sheet and picker step.
- Scroll Home, open a restaurant, go back: same position, no new Home request in the network log within 5 minutes.
- Open and close ten restaurants: memory returns to about where it began.
- Covered screens cannot be tapped or reached by a screen reader.
- Tracking opens from the cart (its active-order banner and the order-placed page) and from Orders, and back returns to where it was opened.
- During payment, back does what the on-screen button does.

**Tests:** new for `useAndroidBack` order and `LayerStack` mount, exit and rapid open-close. Existing `customer-app/src/hooks/useHomeVertical.spec.tsx`.

### Phase 3: Home (customer)

**Files:** `customer-app/src/screens/HomeScreen.tsx`, `customer-app/src/components/home/HomeHeader.tsx`, `customer-app/src/components/home/HomeSections.tsx`, `customer-app/src/components/home/HomeImage.tsx`, `customer-app/src/theme/homeTheme.ts`, `customer-app/src/theme/homeLayout.ts`, `customer-app/src/components/ExploreFiltersSheet.tsx`, `customer-app/src/components/ScreenEmptyState.tsx`. NEW `SearchBar`.

**Accept when:** pinned search appears smoothly in both directions; skeleton matches the final layout with no jump; every admin section type still shows, in the admin's order; no made-up data; a failed load shows one error, not two; cards line up at 320, 360, 412 and 768 wide.

**Tests:** existing `HomeHome.spec.tsx`, `customer-app/src/utils/homeFeed.spec.ts`. New: skeleton → content, error versus empty.

### Phase 4: restaurant menu (customer)

**Files:** `customer-app/src/screens/RestaurantDetailScreen.tsx`, `customer-app/src/components/MenuItemCard.tsx`, `customer-app/src/components/VegBadge.tsx`, `customer-app/src/components/eat-list/SaveDishButton.tsx`. NEW `PinnedTabs`, `customer-app/src/components/DishSheet.tsx`, and a pure function NEW `customer-app/src/utils/menuSections.ts` that groups dishes.

**Accept when:** every tab and index entry lands on the right section, including the last and those not yet drawn; the active tab follows scrolling without flicker; search, veg and featured dish work together; closed shop can be browsed but not ordered from; one quantity change does not re-render the menu.

**Tests:** new for `menuSections` (order, missing category, veg, search). Existing `customer-app/src/components/menuItemPrices.spec.ts`.

### Phase 5: search and grocery shop (customer)

**Files:** `customer-app/src/hooks/useHomeSearch.ts` (keep the request rules), `customer-app/src/components/home/HomeSections.tsx`, `customer-app/src/screens/RestaurantDetailScreen.tsx`, `customer-app/src/screens/HomeScreen.tsx`, `customer-app/src/components/ItemGridCard.tsx`, `customer-app/src/utils/sectionWording.ts`, `customer-app/App.tsx`. All NEW: `customer-app/src/screens/SearchScreen.tsx`, `CategoryRail`, `customer-app/src/components/shop/GroceryShopView.tsx`, `customer-app/src/utils/recentSearches.ts`.

**Accept when:** adding a dish from search respects the one-shop rule; recent searches stay on the phone and can be cleared; a late reply never replaces newer results; two columns fit at 360 with a full-width stepper; food and grocery carts never mix; grocery checkout still says it is coming soon.

**Tests:** new for recent searches (limit, duplicates, clear) and grocery filtering. Existing `customer-app/src/api/section.spec.ts` and the grocery cases in `CartWiring.spec.tsx`.

### Phase 6: one native build (customer)

**Files:** `customer-app/package.json`, `customer-app/pnpm-lock.yaml`, `customer-app/app.json`, the icon files in `customer-app/assets`, `customer-app/src/components/home/HomeImage.tsx`, `customer-app/src/components/ExplorePhoto.tsx`, `customer-app/src/components/motion/StartupSplash.tsx`, `customer-app/src/components/motion/RidingScene.tsx`, `customer-app/assets/illustrations/rider/rider-cycle.json`, `customer-app/App.tsx`, `customer-app/src/utils/haptics.ts`.

**Order:** icon drafts → **owner approves** → install the three libraries → config → code → checks → ask the owner before building → one APK → install only when he says the phone is free.

**Image settings:** `cachePolicy="memory-disk"`, `transition={150}`, `recyclingKey` in lists, `contentFit`; keep the existing fallback order in `HomeImage`. Give `expo-image` a Jest mock whose element is named `Image`.

**Accept when:** correct icon in the launcher in circle and square shapes and as a themed icon; no white flash at start; Home usable in about 1.5 s after a cold start with a good connection; a second visit shows photos without downloading; haptics on ADD; **the app still starts if haptics fail** (wrap calls and ignore errors); package name and signing unchanged, so it updates over the old app.

**Tests:** `StartupSplash.spec.tsx` with the new timings; a check that the sprite JSON matches its picture.

### Phase 7: cart, checkout, order placed (customer)

**Presentation only.** Read the payment code first and list the lines you will not touch.

**Files:** `customer-app/src/screens/CartScreen.tsx`, `customer-app/src/components/CouponSection.tsx`, `customer-app/src/components/OrderConfirmationModal.tsx`, `customer-app/src/components/PaymentConflictModal.tsx`, `customer-app/src/components/GuestSyncBanner.tsx`, `customer-app/src/components/UnconfirmedAddsBanner.tsx`. You may move display parts into NEW files under `customer-app/src/components/cart/`; leave the functions where they are.

**Accept when:** the diff shows no change to any request, its order, its body or its conditions; the pay button is disabled in exactly the same cases as before; the total is always the server's; the testing text is gone; a payment that is not confirmed never looks confirmed; every payment message keeps its words and choices.

**Tests:** `CartWiring.spec.tsx`, `customer-app/src/screens/CheckoutSafety.spec.ts`, `customer-app/src/components/CouponSection.spec.tsx`, `customer-app/src/context/cartSync.spec.ts`, all with unchanged assertions. New: confirmed versus pending on the order-placed page. **Do not make a real payment.** A test payment happens only with the owner present.

### Phase 8: the remaining customer screens

Do these as four commits: tracking; orders; login and address; profile and Eat List.

**Files:** `customer-app/src/screens/DeliveryTrackingScreen.tsx`, `customer-app/src/components/tracking/TrackingMap.tsx`, `customer-app/src/components/ConfirmDeliveryCard.tsx`, `customer-app/src/components/RateOrderModal.tsx`, `customer-app/src/screens/OrdersScreen.tsx`, `customer-app/src/screens/AuthModalScreen.tsx`, `customer-app/src/components/AddressSelectionModal.tsx`, `customer-app/src/components/location/LocationPicker.tsx`, `customer-app/src/screens/ProfileScreen.tsx`, `customer-app/src/screens/EatListScreen.tsx`, `customer-app/src/components/eat-list/EatListEditor.tsx`, `customer-app/src/components/ScreenHeader.tsx`.

**Accept when:** the tracking design still looks like itself; the scooter moves exactly as before; confirming delivery still needs two taps; a failed orders load shows an error; the code step works with paste and SMS autofill; account deletion is still reachable signed in and signed out.

**Tests:** existing specs beside those files: `customer-app/src/components/ConfirmDeliveryCard.spec.tsx`, `customer-app/src/components/RateOrderModal.spec.tsx`, `customer-app/src/screens/AuthModalScreen.spec.tsx`, `customer-app/src/components/location/LocationPicker.spec.tsx`, `customer-app/src/screens/ProfileScreen.privacy.spec.tsx`, `customer-app/src/screens/OrdersScreen.spec.ts`, `customer-app/src/screens/EatListScreen.spec.tsx`.

### Phase 9: rider app

**Only after the floating-bubble work is merged.**

**Files:** `rider-app/App.tsx`, `rider-app/src/theme/tokens.ts`, `rider-app/src/screens/RiderHomeScreen.tsx`, `rider-app/src/screens/RiderEarningsScreen.tsx`, `rider-app/src/screens/RiderAccountScreen.tsx`, `rider-app/src/screens/RiderLoginScreen.tsx`, `rider-app/src/screens/RiderRegistrationScreen.tsx`, `rider-app/src/screens/RiderApplicationStatusScreen.tsx`, `rider-app/src/components/ActiveDeliveryView.tsx`, `rider-app/src/components/AvailabilityControl.tsx`, `rider-app/src/components/EarningsCard.tsx`, `rider-app/src/components/RiderHeader.tsx`, `rider-app/src/components/motion/StartupSplash.tsx`, `rider-app/app.json`, icons. NEW `rider-app/src/theme/motion.ts` and small copies of PressableScale, BottomSheet, Toast and Skeleton.

**Commits:** (1) remove invented values, a small and urgent truth fix; (2) foundations and back button; (3) home and new order; (4) active delivery; (5) earnings and account; (6) sign-up; (7) native build.

**Accept when:** next step and address readable at arm's length; Directions and Call are 56 high; back never leaves the app during a delivery without a second press; the status changes only after the server confirms; background location, notification and bubble behave as before (check on the phone with the owner); no invented value remains.

**Tests:** all of `rider-app/test`, extending import lists where needed. New: missing data shows "Not added".

### Phase 10: restaurant app

**Files:** `restaurant-app/App.tsx`, `restaurant-app/src/theme/tokens.ts`, `restaurant-app/src/screens/RestaurantOrdersScreen.tsx`, `restaurant-app/src/components/KitchenOrderCard.tsx`, `restaurant-app/src/components/KitchenHeader.tsx`, `restaurant-app/src/screens/RestaurantMenuScreen.tsx`, `restaurant-app/src/screens/RestaurantOutletsScreen.tsx`, `restaurant-app/src/screens/RestaurantProfileScreen.tsx`, `restaurant-app/src/screens/RestaurantLoginScreen.tsx`, `restaurant-app/src/screens/RestaurantRegistrationScreen.tsx`, `restaurant-app/src/components/motion/StartupSplash.tsx`, `restaurant-app/app.json`, icons. NEW `restaurant-app/src/theme/motion.ts` and small component copies.

**Commits:** (1) orders; (2) menu; (3) outlets and profile; (4) sign-up; (5) native build.

**Accept when:** a new order can be accepted with one tap, without expanding; polling never moves or flashes the list; two fast taps on Accept send one request; a grocery shop never sees "kitchen" or "dish"; hours save in the same format; wide board unchanged in behaviour; a failed menu load shows an error.

**Tests:** all of `restaurant-app/test`. New: new-order card shows its actions while collapsed; actions hidden without permission.

### Phase 11: final check

- Run the whole journey on the Infinix with the owner: open → address → restaurant → add → cart, and tracking on a test order he creates.
- Measure frames on Home, menu and shop. Fix the worst screen first.
- Bright light, one hand, slow network, flight mode, 200% text, reduced motion, TalkBack.
- Search for leftovers: unused styles, old `Alert.alert` calls on the list in 5.14, hand-typed colours in files already redesigned.
- Give the owner a list of what was not tested.

---

## 12. Starter prompts

Paste one at a time. Start each in a fresh session on the right branch.

### Phase 1

```text
You are building Phase 1 of the Fleet24 mobile redesign in this repo.
Read docs/ui-redesign/SWIGGY-BLINKIT-UI-PLAN.md: sections 0, 1, 4, 5, 9 and "Phase 1" in section 11. Then read customer-app/AGENTS.md and the files Phase 1 lists.

Before editing: check that release/grocery-merge is merged into your base, install dependencies in customer-app, run the three customer checks, and note the results.

Build: motion and colour tokens, PressableScale, BottomSheet, ConfirmSheet, Toast, Skeleton, the ADD-to-stepper control, and the animated cart bar. Use React Native Animated only. Add no libraries. haptics.ts must be empty functions for now.

Do not change CartContext, cartSync, or any cart, order or payment logic. Widen test mocks; do not weaken assertions in CartWiring.spec.tsx.

Start with the test mocks, then the stepper, then the cart bar. Commit in small steps on a new branch. Do not push. Finish by checking every "Accept when" line and telling me, in short simple Hinglish, what is done, what you tested and what you could not test.
```

### Phase 2

```text
You are building Phase 2 of the Fleet24 mobile redesign: the customer app's navigation shell. Phase 1 is done.
Read docs/ui-redesign/SWIGGY-BLINKIT-UI-PLAN.md: sections 0, 4.6, 6.15, 9 and "Phase 2" in section 11. Then read all of customer-app/App.tsx.

Build LayerStack and useAndroidBack so that Home stays mounted, screens open and close as layers, and Android back follows the order in 6.15. Do not add Expo Router or any navigation library.

Take care with: SectionProvider and its keys (food and grocery carts must never mix), tracking opened from Orders and from the cart, back while a payment is running, and pausing Home's carousel when covered. List every Modal in the app and make sure each has onRequestClose.

Write tests for the back order and for fast open-close. Run the customer checks. Commit locally, do not push. Report in short simple Hinglish, including what still needs checking on the real phone.
```

### Phase 3

```text
You are building Phase 3 of the Fleet24 mobile redesign: the food Home screen. Phases 1 and 2 are done.
Read docs/ui-redesign/SWIGGY-BLINKIT-UI-PLAN.md: sections 0, 2.4, 4, 5.5, 5.7, 5.11, 5.12, 6.4, 9.2 and "Phase 3" in section 11. Then read HomeScreen.tsx, the files in customer-app/src/components/home, and customer-app/src/utils/homeFeed.ts.

Build the layout in 6.4 using only fields the feed returns. There are no ratings, prices for two or opening times: do not show or fake them. Every admin-made section must still appear in the admin's order.

The pinned search bar must be driven by Animated.event on the native driver, with no setState in onScroll.

Take screenshots at 360 x 800 of loading, loaded, scrolled, empty, error and out-of-area. Run the customer checks. Commit locally, do not push. Report in short simple Hinglish.
```

### Phase 4

```text
You are building Phase 4 of the Fleet24 mobile redesign: the restaurant menu. Phases 1 to 3 are done.
Read docs/ui-redesign/SWIGGY-BLINKIT-UI-PLAN.md: sections 0, 4, 5.3, 5.8, 5.9, 5.10, 6.6, 9.2 and "Phase 4" in section 11. Then read RestaurantDetailScreen.tsx, MenuItemCard.tsx and useMenuCartActions.ts.

Turn categories from filters into sections with pinned tabs that jump, add the floating Menu index and the dish sheet, and collapse the header on scroll. Put grouping in a pure, tested function first.

Handle: jumping to sections not drawn yet, dishes with no category, veg mode, search, a featured dish from Eat List or search, and a closed restaurant. Leave the grocery grid working as it is; Phase 5 changes it.

Run the customer checks. Commit locally, do not push. Report in short simple Hinglish.
```

### Phase 5

```text
You are building Phase 5 of the Fleet24 mobile redesign: the search screen and the grocery shop. Phases 1 to 4 are done.
Read docs/ui-redesign/SWIGGY-BLINKIT-UI-PLAN.md: sections 0, 1, 5.5, 5.6, 5.8, 6.5, 6.7, 6.8, 13 and "Phase 5" in section 11. Then read useHomeSearch.ts, sectionWording.ts and customer-app/src/api/section.ts.

Make two commits: search first, then the grocery home and shop with the left category rail and two-column grid.

Fleet24 grocery has many shops and one cart per shop. Do not show products from several shops as one store. Grocery checkout is not available: keep saying so honestly. No "10 minute" claims, no "trending" lists, no invented category pictures.

Run the customer checks. Commit locally, do not push. Report in short simple Hinglish, with screenshots at 360 x 800.
```

### Phase 6

```text
You are building Phase 6 of the Fleet24 mobile redesign: the single native build for the customer app. Phases 1 to 5 are done.
Read docs/ui-redesign/SWIGGY-BLINKIT-UI-PLAN.md: sections 0, 6.1, 9.1, 9.2, 10 and "Phase 6" in section 11. Read the Expo SDK 58 pages for expo-image, expo-haptics and expo-splash-screen before coding.

Step 1: draw 2 or 3 original icon variations as SVG, export a preview sheet, show it to me and STOP until I choose.
Step 2: install the three libraries with npx expo install, configure icons and splash, wrap images and haptics, and replace the 42 MB startup sprite sheet with the smaller one.
Step 3: run the customer checks, then ask me before starting any APK build or touching the phone.

Do not change the package name, signing, permissions or keys. Do not print anything from .env. Commit locally, do not push. Report in short simple Hinglish.
```

### Phase 7

```text
You are building Phase 7 of the Fleet24 mobile redesign: cart, checkout and order placed. This is the riskiest phase. It is PRESENTATION ONLY.
Read docs/ui-redesign/SWIGGY-BLINKIT-UI-PLAN.md: sections 0, 5.14, 6.9, 6.10, 9.5 and "Phase 7" in section 11. Then read all of CartScreen.tsx, CheckoutSafety.spec.ts and CartWiring.spec.tsx.

First write me a short list of the payment and order functions you will not touch. Then change only layout, styles and motion. No change to any request, its order, body or conditions, or to when the pay button is disabled. Keep the exact words "Proceed to Pay" and "Updating cart…". Payment error and conflict messages keep their words and choices.

Remove the "Phase 2 testing mode" text from OrderConfirmationModal.tsx, and never show a pending payment as confirmed.

Do not make any payment or place any order. All existing cart and checkout tests must pass with unchanged assertions. At the end, show me the diff of every non-style line in CartScreen.tsx and explain it. Commit locally, do not push. Report in short simple Hinglish.
```

### Phase 8

```text
You are building Phase 8 of the Fleet24 mobile redesign: tracking, orders, login, address, profile and Eat List in the customer app. Phases 1 to 7 are done.
Read docs/ui-redesign/SWIGGY-BLINKIT-UI-PLAN.md: sections 0, 4, 5, 6.2, 6.3, 6.11 to 6.14 and "Phase 8" in section 11.

Make four separate commits: tracking; orders; login and address; profile and Eat List.

Tracking was redesigned recently and I like it: green header, light map, blue road line, black pins, moving scooter. Refine it, do not redesign it, and do not touch useRiderMotion.ts or useDeliveryRoute.ts. In orders, change only how pay and cancel look, not how they work. Rename the "Reorder" tab to "Orders" unless I have told you otherwise.

Run the customer checks after each commit. Do not push. Report in short simple Hinglish.
```

### Phase 9

```text
You are building Phase 9 of the Fleet24 mobile redesign: the rider app.
First confirm that the rider floating-bubble work (rider-app/modules, BackgroundAccessNotice.tsx, locationService.ts) is merged into your base. If it is not, stop and tell me.
Read docs/ui-redesign/SWIGGY-BLINKIT-UI-PLAN.md: sections 0, 3.3, 4, 5, 7, 9, 10 and "Phase 9" in section 11.

Riders use this outdoors, one-handed, in a hurry. Big buttons, big addresses, little motion. Orders are assigned, never accepted or rejected.

First commit: remove invented values (fake plate, licence, email, zone, "Base ₹30", "100% Pay Guaranteed"). Then follow the commit order in the plan. Do not change location, notification, dispatch or delivery-status logic. Tests load ActiveDeliveryView with a fixed import list; extend that list when you add imports.

Show me the icon before the native build, and ask before building or using the phone. Run the rider checks. Commit locally, do not push. Report in short simple Hinglish.
```

### Phase 10

```text
You are building Phase 10 of the Fleet24 mobile redesign: the restaurant app.
Read docs/ui-redesign/SWIGGY-BLINKIT-UI-PLAN.md: sections 0, 3.4, 4, 5, 8, 9, 10 and "Phase 10" in section 11. Then read RestaurantOrdersScreen.tsx, KitchenOrderCard.tsx and partnerWording.ts.

The most important change: a new order shows its items with Accept and Decline at once, without expanding. Keep the sockets, the 15-second backup polling, the action lock, sound and vibration exactly as they are. Tests check exact socket lines in the Orders screen.

The same app serves restaurants and grocery shops: take every word from partnerWording.ts. Follow the commit order in the plan. Add onRequestClose to every Modal.

Do not accept, decline or change real orders on the shared test database without asking me. Show me the icon before the native build. Run the restaurant checks. Commit locally, do not push. Report in short simple Hinglish.
```

### Phase 11

```text
You are doing Phase 11 of the Fleet24 mobile redesign: the final check. Add no new features.
Read docs/ui-redesign/SWIGGY-BLINKIT-UI-PLAN.md: sections 0, 4, 9 and "Phase 11" in section 11.

Run all checks in the three apps. Then guide me, one step at a time in simple Hinglish, through the test journey on my Infinix phone. Ask before using the phone or creating a test order. Measure scrolling on Home, a menu and a grocery shop, and fix the worst screen first.

Finish with a table: screen, checked on phone, checked only in browser, not checked, problems left. Be honest about gaps. Commit locally, do not push.
```

---

## 13. Work that needs the backend

None of this is needed for the phases above. Until each exists, its slot stays hidden.

| Wanted | Today | Needed |
| --- | --- | --- |
| Star rating on a restaurant | Customers can rate an order; no total reaches the feed | An average and a count per outlet, with a minimum number of ratings before showing |
| "Opens at 11:00" | Hours are stored for partners, not sent to customers | `nextOpenAt` in the outlet data |
| Coupon list in the cart | Only code entry | An endpoint listing coupons this customer can use |
| Dish names and photos in Orders | List sends only a count | First two item names, and a photo, per order |
| Reorder | Details return items with their IDs; no reorder action | Best: one endpoint that rebuilds the cart and reports price changes and missing items |
| Frequently bought items | No endpoint | Items by purchase count for this customer |
| Popular or trending searches | Not stored | Real, anonymous counts |
| Grocery category pictures | Names only | Image and order per category |
| Grocery home banners and product rails | Sections are for food only | Admin sections for grocery |
| Smaller photo downloads | Pictures served at uploaded size | Resized versions, for example `?w=336`, or sizes made on upload |
| Rider's earnings and deliveries today | The app has slots for them; the backend sends nothing, so they become 0 | Two real figures in the rider earnings reply |
| Tapping a notification opens its order | The tap handler in `customer-app/src/services/customerNotificationService.ts` is empty | An order ID in the push message, then a small change in the app |
| Call the rider | No phone number in the tracking data | A masked calling service; do not simply expose the number |
| Several photos, options, add-ons | One photo, no options | A product decision first |
| Restaurant photo upload | A web link is typed by hand | Upload permission for restaurant staff, plus a native image picker |
| Price for two, prep time | Not stored | Owner to decide if wanted |

---

## 14. Admin dashboard (optional)

`admin-dashboard` is a web tool and is **not** part of this redesign. It already uses the same green, lime and DM Sans, set in `admin-dashboard/src/index.css`.

If there is time after Phase 11:

- In the customer-home editor (`admin-dashboard/src/features/customer-home`), show a 360-wide preview that matches the new Home, so banners are not cut off.
- Next to each image field (`admin-dashboard/src/components/media/ImageField.tsx`), state the best size: banner 1080 × 540, dish 800 × 800, cover 1200 × 570. Warn above 500 KB.
- Keep dense tables. Do not add phone-app motion there.

---

## 15. Questions for the owner

The defaults let work start without waiting. Only question 1 blocks a phase.

| # | Question | Default if there is no answer |
| --- | --- | --- |
| 1 | **Icon:** which mark, and are the three background colours right? | Blocks Phase 6. Drafts are shown first |
| 2 | **"Reorder" tab:** rename it to "Orders" now, and build true reorder later with the backend? | Rename now |
| 3 | **Home shortcuts:** hide the ones that only say "coming soon"? | Hide them |
| 4 | **Order of work:** customer app first, then rider, then restaurant? | Yes |

---

## 16. Sources

Read on 2026-12-23 unless marked. "Search summary only" means the page itself could not be read.

| ID | Source | Kind |
| --- | --- | --- |
| S1 | [Motion Design System at Swiggy](https://contra.com/p/WcRlLgZF-motion-design-system-at-swiggy) | Designer's case study, Nov 2025; not an official Swiggy page |
| S2 | [Swiggy, Android Developers story](https://developer.android.com/stories/apps/swiggy) | Google case study |
| S3 | [Swiggy's move to native](https://developer.apple.com/news/?id=o5spbekm) | Apple article, Sept 2026 |
| S4 | [Designing Swiggy Instamart](https://thehardcopy.co/designing-swiggy-instamart-the-inside-story/) | Trade article, Sept 2020; old |
| S5 | [Blinkit product teardown](https://prodlab.substack.com/p/blinkit-product-teardown-deconstructing) | Student newsletter, Dec 2025 |
| S6 | [Blinkit app user experience](https://www.yellowslice.in/blog/blinkit-app-user-experience-how-it-became-popular-and-how-to-make-it-even-better) | Design agency blog, May 2026 |
| S7 | [A heuristic look at Swiggy](https://medium.com/@ar.ankitaghodke/whats-cooking-on-swiggy-a-heuristic-look-at-its-user-experience-cbce4ffa67e9) | Search summary only |
| S8 | [Swiggy and Zomato compared](https://medium.com/@kunaljambwani/comparison-ui-ux-swiggy-and-zomato-12137917e73) | Search summary only |
| S9 | [Expo: New Architecture](https://docs.expo.dev/guides/new-architecture/) | Official docs |
| S10 | [How Swiggy makes ordering effortless](https://medium.com/@ronthomasgeorge/navigating-gastronomic-delights-a-comprehensive-guide-to-swiggys-user-experience-24e41b2f7cb4) | Search summary only |
| S11 | [Android touch target size](https://support.google.com/accessibility/android/answer/7101858) | Official |
| S12 | [Material motion values](https://raw.githubusercontent.com/material-components/material-components-android/master/docs/theming/Motion.md) | Official |
| S13 | [Expo Haptics, SDK 58](https://docs.expo.dev/versions/v58.0.0/sdk/haptics.md) | Official docs |
| S14 | [Heuristic evaluation of Swiggy](https://uxdesign.cc/swiggy-food-order-delivery-app-a-heuristic-evaluation-case-study-435b3aa8022d) | Search summary only |
| S15 | [Optimizing FlatList](https://reactnative.dev/docs/optimizing-flatlist-configuration) | Official docs |
| S16 | [BackHandler](https://reactnative.dev/docs/backhandler) | Official docs |
| S17 | [Reanimated performance guide](https://docs.swmansion.com/react-native-reanimated/docs/guides/performance/) | Official docs |
| S18 | [Expo Image, SDK 58](https://docs.expo.dev/versions/v58.0.0/sdk/image.md) | Official docs |
| S19 | [Expo SplashScreen, SDK 58](https://docs.expo.dev/versions/v58.0.0/sdk/splash-screen.md) | Official docs |
| S20 | [Android adaptive icons](https://developer.android.com/develop/ui/views/launch/icon_design_adaptive) | Official |
| S21 | [Android splash screens](https://developer.android.com/develop/ui/views/launch/splash-screen) | Official |
| S22 | [Expo SDK 58 changelog](https://expo.dev/changelog/sdk-58) | Official; removes `Modal`'s `animated` prop and some `StatusBar` props, and turns on R8 for Android release builds, so test a release build before shipping |
| S23 | [Expo: splash screen and app icon](https://docs.expo.dev/develop/user-interface/splash-screen-and-app-icon/) | Official docs |

Not available to me: Swiggy's and Blinkit's live apps and Play Store screenshots, Swiggy Design's Medium posts, and Swiggy's engineering post on images. That is why section 2 separates what was verified from what was inferred.
