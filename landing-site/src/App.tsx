import { useEffect, useRef, useState } from 'react';
import { SITE, hasLaunchUpdates } from './config';
import { ArrowIcon } from './icons';
import { Phone } from './Phone';
import { clamp01, prefersReducedMotion, usePullBack, useScrollFrame, useScrub, useStack } from './motion';

const img = (name: string, widths: number[]) => ({
  src: `/images/${name}-${widths[0]}.webp`,
  srcSet: widths.map((w) => `/images/${name}-${w}.webp ${w}w`).join(', '),
});

/* ---------- Shared pieces ---------- */

function Wordmark() {
  return (
    <span className="wordmark">
      Fleet<span>24</span>
    </span>
  );
}

/** The one primary action. A real signup link when configured, otherwise a scroll to the first panel. */
function PrimaryCta({ className = '' }: { className?: string }) {
  const props = hasLaunchUpdates
    ? { href: SITE.launchUpdatesUrl!, target: '_blank', rel: 'noopener noreferrer' }
    : { href: '#food' };
  return (
    <a className={`btn ${className}`} {...props}>
      <span>{hasLaunchUpdates ? 'Get launch updates' : 'See what’s coming'}</span>
      <ArrowIcon down={!hasLaunchUpdates} />
    </a>
  );
}

const SECTIONS = [
  { label: 'Food', href: '#food' },
  { label: 'Groceries', href: '#groceries' },
  { label: 'Medicine', href: '#medicine' },
  { label: 'The app', href: '#app' },
  { label: 'Partners', href: '#partners' },
];

/* ---------- Header ---------- */

function Header() {
  const [scrolled, setScrolled] = useState(false);
  useScrollFrame(() => setScrolled(window.scrollY > 12));
  return (
    <header className={`site-header${scrolled ? ' is-scrolled' : ''}`}>
      <div className="wrap site-header__inner">
        <a href="#top" className="site-header__brand" aria-label="Fleet24, back to top">
          <Wordmark />
        </a>
        <nav className="site-header__nav" aria-label="Sections">
          <ul>
            {SECTIONS.map((s) => (
              <li key={s.href}>
                <a href={s.href}>{s.label}</a>
              </li>
            ))}
          </ul>
        </nav>
        <span className="site-header__soon">Coming soon</span>
      </div>
    </header>
  );
}

/* ---------- Hero ---------- */

const HERO_SIZES = '(min-width: 960px) 50vw, (min-width: 768px) 60vw, 100vw';

/** Once, after load: the thali slides away for a biryani, then a grocery bag, and comes back. */
function HeroPlate() {
  const extrasRef = useRef<HTMLDivElement>(null);
  const [animated] = useState(() => !prefersReducedMotion());
  const [serving, setServing] = useState(false);
  useEffect(() => {
    if (!animated) return;
    let timer = 0;
    let cancelled = false;
    const settled = new Promise<void>((done) => { timer = window.setTimeout(done, 1600); });
    const images = [...(extrasRef.current?.querySelectorAll('img') ?? [])];
    // Never swap to an image that is not ready. If one fails to load, the thali simply stays.
    Promise.all([settled, ...images.map((i) => i.decode())])
      .then(() => { if (!cancelled) setServing(true); })
      .catch(() => {});
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [animated]);
  return (
    <div className={`plates${serving ? ' is-serving' : ''}`} ref={extrasRef}>
      <img
        className="plate plate--thali"
        {...img('thali', [480, 900])}
        sizes={HERO_SIZES}
        width={900}
        height={900}
        alt="A steel thali with paneer curry, dal, jeera rice, rotis, salad and chutney."
        fetchPriority="high"
      />
      {animated && (
        <>
          <img className="plate plate--biryani" {...img('biryani', [480, 900])} sizes={HERO_SIZES} width={900} height={900} alt="" decoding="async" />
          <img className="plate plate--bag" src="/images/grocery-bag-384.webp" width={384} height={384} alt="" decoding="async" />
        </>
      )}
    </div>
  );
}

function Hero() {
  return (
    <section className="hero" aria-labelledby="hero-title">
      <div className="wrap hero__copy">
        <h1 id="hero-title" className="display">
          <span className="line"><span>Your</span></span>{' '}
          <span className="line"><span>neighbourhood,</span></span>{' '}
          <span className="line"><span>at your door.</span></span>
        </h1>
        <p className="lead">
          Restaurant food and groceries from the kitchens and shops around you. Medicine is planned next. All in one app.
        </p>
        <PrimaryCta className="btn--lime" />
      </div>
      <div className="hero__plate">
        <HeroPlate />
      </div>
    </section>
  );
}

/* ---------- Three worlds: panels that stack over each other ---------- */

const DISHES = ['Biryani', 'Thali', 'Dosa', 'Kulcha', 'Rolls', 'Paneer', 'Pizza', 'Chai'];

const PHOTOS = [
  { key: 'dosa', label: 'Masala dosa', alt: 'A crisp masala dosa with idli, sambar and chutney on a banana leaf.' },
  { key: 'kulcha', label: 'Amritsari kulcha', alt: 'Butter-topped Amritsari kulcha with chole, green chutney and onions.' },
  { key: 'rolls', label: 'Paneer rolls', alt: 'Two paneer rolls with mint chutney and lime.' },
  { key: 'chai', label: 'Chai & bun maska', alt: 'Two glasses of chai with buttered bun maska and namkeen.' },
];

const AISLES = [
  'Fruits & vegetables',
  'Dairy & bread',
  'Atta, rice & dal',
  'Masala & oil',
  'Snacks & namkeen',
  'Biscuits & bakery',
  'Cold drinks & juice',
  'Tea & coffee',
  'Household & cleaning',
  'Personal care',
  'Baby & pooja needs',
];

function Worlds() {
  const stackRef = useRef<HTMLDivElement>(null);
  useStack(stackRef);
  return (
    <div className="stack" ref={stackRef}>
      {/* Anchors sit outside the panels: jumping to a stuck panel is unreliable. */}
      <span id="food" className="anchor" />
      <section className="panel panel--food" aria-labelledby="food-title">
        <div className="panel__inner wrap">
          <div className="food__copy">
            <h2 id="food-title" className="world-title">Food</h2>
            <p className="lead">From a Sunday biryani to an evening chai.</p>
            <ul className="food__list">
              {DISHES.map((d) => <li key={d}>{d}</li>)}
            </ul>
          </div>
          <div className="food__dish" data-arrive="0,180,0.8,0">
            <img {...img('biryani', [480, 900])} sizes="(min-width: 960px) 600px, 90vw" width={900} height={900} alt="A copper bowl of chicken biryani." loading="lazy" decoding="async" />
          </div>
          <ul className="food__photos">
            {PHOTOS.map((p) => (
              <li key={p.key}>
                <figure>
                  <img {...img(`food-${p.key}`, [480, 800])} sizes="(min-width: 768px) 24vw, 45vw" width={800} height={600} alt={p.alt} loading="lazy" decoding="async" />
                  <figcaption>{p.label}</figcaption>
                </figure>
              </li>
            ))}
          </ul>
        </div>
        <div className="panel__dim" data-dim="0.45" aria-hidden="true" />
      </section>
      <div className="stack__hold" />

      <span id="groceries" className="anchor" />
      <section className="panel panel--grocery" aria-labelledby="groceries-title">
        <div className="panel__inner wrap">
          <div className="grocery__copy">
            <h2 id="groceries-title" className="world-title">Groceries</h2>
            <p className="lead">The kirana run, without the run.</p>
          </div>
          <div className="grocery__bag" data-arrive="0,220,0.86,-9">
            <img src="/images/grocery-bag-384.webp" width={384} height={384} alt="A paper bag of oranges, milk and bread." loading="lazy" decoding="async" />
          </div>
          <div className="grocery__aisles">
            <ul className="aisles">
              {AISLES.map((a) => <li key={a} data-rule>{a}</li>)}
            </ul>
            <p className="small">Planned range. What you see at launch depends on the shops near you.</p>
          </div>
        </div>
        <div className="panel__dim" data-dim="0.15" aria-hidden="true" />
      </section>
      <div className="stack__hold" />

      {/* Medicine is planned, not built. Keep the wording honest. */}
      <span id="medicine" className="anchor" />
      <section className="panel panel--medicine" aria-labelledby="medicine-title">
        <div className="panel__inner wrap">
          <div className="medicine__copy">
            <h2 id="medicine-title" className="world-title">Medicine, next.</h2>
            <p className="lead">
              We plan to add everyday health essentials from chemists near you, after food and groceries. We will share how it works once it is ready.
            </p>
          </div>
          <div className="capsule" aria-hidden="true">
            <span className="capsule__half capsule__half--a" data-arrive="-150,0,1,0" />
            <span className="capsule__half capsule__half--b" data-arrive="150,0,1,0" />
          </div>
        </div>
      </section>
    </div>
  );
}

/* ---------- The app ---------- */

const STEPS = [
  { title: 'Choose food or groceries.', body: 'See the kitchens and shops around you.' },
  { title: 'Add what you need.', body: 'Tonight’s dinner, or the week’s ration.' },
  { title: 'Follow it home.', body: 'Watch your order travel from the shop to your door.' },
];

function AppTour() {
  const listRef = useRef<HTMLOListElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  useScrollFrame(() => {
    const items = listRef.current?.children;
    if (!items) return;
    let current = 0;
    for (let i = 0; i < items.length; i++) {
      const box = items[i].getBoundingClientRect();
      if (box.top + box.height / 2 < window.innerHeight * 0.75) current = i;
    }
    setActive(current);

    // The rider's place on its route follows the scroll, both ways.
    const vh = window.innerHeight;
    const step = items[items.length - 1];
    const map = step.querySelector('.step__phone')!.getBoundingClientRect();
    let ride: number;
    if (map.height) {
      // Phone layout: from 60% of the map showing until it reaches the header. The first bit of road is cropped.
      const start = vh - 0.6 * map.height;
      ride = 0.12 + 0.88 * clamp01((start - map.top) / Math.max(200, start - 64));
    } else {
      // Sticky phone: from the last step becoming active until the phone lets go (30vh of padding in .tour__steps).
      const box = step.getBoundingClientRect();
      const start = 0.75 * vh - box.height / 2;
      const end = 88 - 0.3 * vh;
      ride = clamp01((start - box.top) / Math.max(200, start - end));
    }
    gridRef.current?.style.setProperty('--ride', ride.toFixed(4));
  });
  return (
    <section id="app" className="tour" aria-labelledby="app-title">
      <div className="wrap">
        <h2 id="app-title" className="title">One app for the neighbourhood.</h2>
        <div className="tour__grid" ref={gridRef}>
          <div className="tour__stage">
            <Phone screen={active} />
          </div>
          <ol ref={listRef} className="tour__steps">
            {STEPS.map((s, i) => (
              <li key={s.title} className={`step${i === active ? ' is-active' : ''}`}>
                <div className="step__copy">
                  <h3 className="subtitle">{s.title}</h3>
                  <p className="lead">{s.body}</p>
                </div>
                <div className="step__phone">
                  <Phone screen={i} only />
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}

/* ---------- Partners ---------- */

const PARTNERS = [
  { verb: 'Cook', body: 'Put your menu on Fleet24 and handle orders in the partner app.' },
  { verb: 'Sell', body: 'List what is on your shelves for customers nearby.' },
  { verb: 'Ride', body: 'Deliver around your own area and see your earnings in the rider app.' },
];

function Partners() {
  const photoRef = usePullBack<HTMLImageElement>();
  const href = SITE.partnerUrl ?? (SITE.supportEmail ? `mailto:${SITE.supportEmail}?subject=Partner%20with%20Fleet24` : null);
  return (
    <section id="partners" className="partners" aria-labelledby="partners-title">
      <div className="wrap partners__grid">
        <div className="partners__photo">
          <img
            ref={photoRef}
            {...img('kitchen', [360, 576])}
            sizes="(min-width: 960px) 480px, 90vw"
            width={576}
            height={720}
            alt="Paneer curry, dal, rice and naan on a wooden table."
            loading="lazy"
            decoding="async"
          />
        </div>
        <div className="partners__copy">
          <h2 id="partners-title" className="subtitle">Built with the people who already serve you.</h2>
          <ul className="verbs">
            {PARTNERS.map((p) => (
              <li key={p.verb}>
                <h3 className="verb">{p.verb}</h3>
                <p>{p.body}</p>
              </li>
            ))}
          </ul>
          {href && (
            <a className="btn btn--lime" href={href}>
              <span>Partner with us</span>
              <ArrowIcon />
            </a>
          )}
        </div>
      </div>
    </section>
  );
}

/* ---------- Close ---------- */

function Close() {
  const markRef = useScrub<HTMLSpanElement>(55, 0);
  return (
    <section className="close" aria-labelledby="close-title">
      <div className="wrap close__copy">
        <h2 id="close-title" className="display">See you at the doorstep.</h2>
        <p className="lead">Fleet24 is coming soon.</p>
        {(hasLaunchUpdates || SITE.supportEmail) && (
          <div className="close__actions">
            {hasLaunchUpdates && <PrimaryCta />}
            {SITE.supportEmail && <a className="text-link" href={`mailto:${SITE.supportEmail}`}>{SITE.supportEmail}</a>}
          </div>
        )}
      </div>
      <div className="close__mark" aria-hidden="true">
        <span ref={markRef}>Fleet24</span>
      </div>
    </section>
  );
}

/* ---------- Footer ---------- */

function Footer() {
  const links = [
    { label: 'Privacy', href: SITE.links.privacy },
    { label: 'Terms', href: SITE.links.terms },
    { label: 'Support', href: SITE.supportEmail ? `mailto:${SITE.supportEmail}` : null },
    { label: 'Instagram', href: SITE.links.instagram },
    { label: 'X', href: SITE.links.x },
  ].filter((l): l is { label: string; href: string } => Boolean(l.href));
  return (
    <footer className="site-footer">
      <div className="wrap site-footer__inner">
        <p className="small">© {new Date().getFullYear()} Fleet24. All rights reserved.</p>
        <nav aria-label="Footer">
          <ul className="site-footer__links">
            {[...SECTIONS, ...links].map((l) => (
              <li key={l.label}>
                <a href={l.href}>{l.label}</a>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </footer>
  );
}

export function App() {
  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <Header />
      <main id="main">
        <span id="top" />
        <Hero />
        <Worlds />
        <AppTour />
        <Partners />
        <Close />
      </main>
      <Footer />
    </>
  );
}
