# Fleet24 landing site

A static "Coming soon" page for food, groceries and medicine. Medicine is not built in the product yet, so the page only says it is planned. Vite + React + TypeScript, no backend calls.

```
pnpm install --ignore-workspace
pnpm dev        # http://localhost:5173
pnpm build      # output: landing-site/dist
```

## Before publishing

Edit `src/config.ts` (one place). Anything left `null` stays hidden:

- `launchUpdatesUrl`: a real signup link. With it set, the main button reads "Get launch updates".
- `partnerUrl`: a real sign-up page for restaurants, shops and riders. With it set, the partner section shows "Partner with us" (with only `supportEmail` set, that button opens an email).
- `supportEmail`: shown in the closing panel and footer.
- `links.privacy`, `links.terms`, `links.instagram`, `links.x`: footer links.

The canonical and `og:` URLs in `index.html`, and `siteUrl`, use the live pages.dev address, so shared links show the preview
image. When a real domain (planned: fleet24.in) is connected, change them there.

## Images

The `.webp` files in `public/images/` and `public/apple-touch-icon.png` are generated from brand art already in the repo:

- `admin-dashboard/public/home-art/`: thali, biryani and grocery bag cut-outs
- `customer-app/assets/restaurant-covers/`: dosa, kulcha, rolls, chai, biryani and kitchen table photos
- `customer-app/assets/tracking/`: the rider marker on the phone's map

The medicine capsule is plain CSS, and the phone (`src/Phone.tsx`) is drawn in HTML. Never put a price, shop name,
rating or delivery time in it.

`public/og-image.jpg` (the social preview) is a 1200 x 630 screenshot of `scripts/og.html`. After changing that file,
open it in a browser at that size, capture it and save it over the old one.

To swap one, replace the source file and run `pnpm images` (Python with Pillow).

## Deploy (Cloudflare Pages)

Live at https://fleet24-landing.pages.dev (Pages project `fleet24-landing`).

Build inside `landing-site/`, then deploy from the repo root. Running Wrangler inside
`landing-site/` makes it add itself to package.json and rewrite node_modules, which breaks the build.

```
pnpm --dir landing-site build
npx wrangler pages deploy landing-site/dist --project-name fleet24-landing --branch main
```
