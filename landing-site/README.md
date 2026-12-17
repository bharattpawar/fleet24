# Fleet24 landing site (fleet24.in)

A static "Coming soon" page. Vite + React + TypeScript, no backend calls.

```
pnpm install --ignore-workspace
pnpm dev        # http://localhost:5173
pnpm build      # output: landing-site/dist
```

## Before publishing

Edit `src/config.ts` (one place). Anything left `null` stays hidden:

- `launchUpdatesUrl`: a real signup link. With it set, the main button reads "Get launch updates".
- `supportEmail`: shown in the closing panel and footer.
- `links.privacy`, `links.terms`, `links.instagram`, `links.x`: footer links.

If the domain changes, also update the canonical and `og:` URLs in `index.html`.

## Images

`public/images/*`, `public/og-image.jpg` and `public/apple-touch-icon.png` are generated from brand art already in the repo:

- `admin-dashboard/public/home-art/`: biryani and paneer cut-outs
- `customer-app/assets/restaurant-covers/`: kitchen, biryani, dosa, kulcha, rolls and chai photos
- `customer-app/assets/illustrations/rider/rider-poster.webp`

To swap one, replace the source file and run `pnpm images` (Python with Pillow).

## Deploy (Cloudflare Pages, later)

Use build command `pnpm install --ignore-workspace && pnpm build`, output directory `dist`, root directory `landing-site`. Or from this folder:

```
pnpm build
npx wrangler pages deploy dist --project-name fleet24-landing
```
