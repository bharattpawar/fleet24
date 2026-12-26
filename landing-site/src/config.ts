/**
 * Everything about the launch that may change lives here.
 * Leave a value as `null` until it is real: the page hides anything that is not set,
 * so it never shows a dead link, a fake form or a made-up detail.
 *
 * If you change `siteUrl`, also change the canonical and og: URLs in index.html.
 */
export const SITE = {
  name: 'Fleet24',
  siteUrl: 'https://fleet24-landing.pages.dev',

  /** A real signup page (Google Form, Typeform, WhatsApp channel...). When set, the main
   *  button becomes "Get launch updates" and opens it. When null, it scrolls the page. */
  launchUpdatesUrl: null as string | null,

  /** A real sign-up page for restaurants, shops and riders. When set, the partner section
   *  shows a "Partner with us" button. */
  partnerUrl: null as string | null,

  /** Shown in the closing section and footer when set, e.g. 'hello@fleet24.in'. */
  supportEmail: 'support@fleet24.in' as string | null,

  /** Footer links. Add a URL to show the link; null hides it. */
  links: {
    privacy: null as string | null, // e.g. '/legal/privacy.html'
    terms: null as string | null,
    instagram: null as string | null,
    x: null as string | null,
  },
} as const;

export const hasLaunchUpdates = Boolean(SITE.launchUpdatesUrl);
