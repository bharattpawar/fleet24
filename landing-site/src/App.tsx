import { useEffect, useRef, useState } from 'react';
import { SITE, hasLaunchUpdates } from './config';
import { ArrowIcon, DoorIcon, HeartIcon, KitchenIcon, RiderIcon } from './icons';
import { prefersReducedMotion, useDepth, useReveal, useScrollFrame } from './motion';

const img = (name: string, widths: number[]) => ({
  src: `/images/${name}-${widths[0]}.webp`,
  srcSet: widths.map((w) => `/images/${name}-${w}.webp ${w}w`).join(', '),
});

/* ---------- Shared pieces ---------- */

function Wordmark({ onDark = false }: { onDark?: boolean }) {
  return (
    <span className={`wordmark${onDark ? ' wordmark--dark' : ''}`}>
      Fleet<span>24</span>
    </span>
  );
}

/** The one primary action. A real signup link when configured, otherwise a scroll to the story. */
function PrimaryCta({ compact = false }: { compact?: boolean }) {
  const label = hasLaunchUpdates ? 'Get launch updates' : 'See what’s coming';
  const props = hasLaunchUpdates
    ? { href: SITE.launchUpdatesUrl!, target: '_blank', rel: 'noopener noreferrer' }
    : { href: '#story' };
  return (
    <a className={`btn${compact ? ' btn--compact' : ''}${hasLaunchUpdates ? '' : ' btn--down'}`} {...props}>
      <span>{label}</span>
      <ArrowIcon size={compact ? 16 : 18} down={!hasLaunchUpdates} />
    </a>
  );
}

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
        <div className="site-header__actions">
          <span className="soon-label">
            <span className="soon-label__dot" aria-hidden="true" />
            Coming soon
          </span>
          <PrimaryCta compact />
        </div>
      </div>
    </header>
  );
}

/* ---------- Hero ---------- */

// Route geometry lives in a 560 x 600 box; the art container keeps that ratio.
const ART_W = 560;
const ART_H = 600;
const ROUTE_D = 'M60 96 C 0 250, 0 430, 120 522 C 220 598, 430 600, 522 452';
const RIDER_STOP = 0.64;

function HeroArt() {
  const pathRef = useRef<SVGPathElement>(null);
  const riderRef = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState<'idle' | 'kitchen' | 'arrived'>('idle');
  const dishRef = useDepth<HTMLDivElement>(0.05);

  useEffect(() => {
    const path = pathRef.current;
    const rider = riderRef.current;
    if (!path || !rider) return;
    const len = path.getTotalLength();
    const place = (p: number) => {
      const pt = path.getPointAtLength(len * p);
      rider.style.left = `${(pt.x / ART_W) * 100}%`;
      rider.style.top = `${(pt.y / ART_H) * 100}%`;
    };

    if (prefersReducedMotion()) {
      path.style.strokeDashoffset = '0';
      place(RIDER_STOP);
      setStage('arrived');
      return;
    }

    // Signature sequence: kitchen lights up, route draws, rider follows it, door pulses once.
    const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
    const DELAY = 450;
    const DURATION = 1900;
    path.style.strokeDashoffset = '1';
    place(0);
    let raf = 0;
    let start = 0;
    const kitchenTimer = window.setTimeout(() => setStage('kitchen'), 200);
    const frame = (now: number) => {
      if (!start) start = now;
      const t = Math.min(1, Math.max(0, (now - start - DELAY) / DURATION));
      const e = ease(t);
      path.style.strokeDashoffset = String(1 - e);
      place(RIDER_STOP * e);
      if (t < 1) raf = requestAnimationFrame(frame);
      else setStage('arrived');
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(kitchenTimer);
    };
  }, []);

  const hero = img('hero-biryani', [560, 820]);
  return (
    <div
      className={`hero-art${stage !== 'idle' ? ' is-kitchen' : ''}${stage === 'arrived' ? ' is-arrived' : ''}`}
      role="img"
      aria-label="A bowl of chicken biryani, with a delivery route running from a kitchen, past a rider, to your door."
    >
      <div className="hero-art__arch" aria-hidden="true" />
      <div className="hero-art__dish" ref={dishRef} aria-hidden="true">
        <img
          src={hero.src}
          srcSet={hero.srcSet}
          sizes="(min-width: 960px) 40vw, 80vw"
          width={820}
          height={820}
          alt=""
          fetchPriority="high"
          decoding="async"
        />
      </div>
      <svg className="hero-art__route" viewBox={`0 0 ${ART_W} ${ART_H}`} aria-hidden="true" focusable="false">
        <path className="route-halo" d={ROUTE_D} />
        <path className="route-track" d={ROUTE_D} />
        <path className="route-line" d={ROUTE_D} ref={pathRef} pathLength={1} />
      </svg>
      <div className="marker marker--kitchen" style={{ left: `${(60 / ART_W) * 100}%`, top: `${(96 / ART_H) * 100}%` }} aria-hidden="true">
        <span className="marker__pin"><KitchenIcon size={16} /></span>
        <span className="marker__label">Kitchen</span>
      </div>
      <div className="marker marker--rider" ref={riderRef} aria-hidden="true">
        <span className="marker__pin"><RiderIcon size={16} /></span>
        <span className="marker__label">Rider</span>
      </div>
      <div className="marker marker--door" style={{ left: `${(522 / ART_W) * 100}%`, top: `${(452 / ART_H) * 100}%` }} aria-hidden="true">
        <span className="marker__pin"><DoorIcon size={16} /></span>
        <span className="marker__label">Your door</span>
      </div>
    </div>
  );
}

function Hero() {
  return (
    <section className="hero" aria-labelledby="hero-title">
      <div className="wrap hero__grid">
        <div className="hero__copy">
          <p className="eyebrow">Fleet24 <span aria-hidden="true">•</span> Coming soon</p>
          <h1 id="hero-title" className="hero__title">
            <span className="line"><span>Good food.</span></span>
            <span className="line"><span>Closer than ever.</span></span>
          </h1>
          <p className="hero__lede">Your neighbourhood favourites, delivered to your door. Fleet24 is coming soon.</p>
          <div className="hero__actions">
            <PrimaryCta />
          </div>
        </div>
        <HeroArt />
      </div>
    </section>
  );
}

/* ---------- Story: from the kitchen to your door ---------- */

const MOMENTS = [
  {
    title: 'Discover nearby kitchens',
    body: 'See the kitchens around you, all in one place.',
    icon: KitchenIcon,
    media: { ...img('story-kitchen', [480, 720]), w: 720, h: 540, alt: 'A spread of paneer curry, naan, dal and rice on a wooden table.', kind: 'photo' },
  },
  {
    title: 'Find your favourite',
    body: 'Pick the dish you were already craving and add it in a few taps.',
    icon: HeartIcon,
    media: { ...img('story-paneer', [400, 640]), w: 640, h: 640, alt: 'A bowl of paneer butter masala.', kind: 'cutout' },
  },
  {
    title: 'Follow your delivery',
    body: 'Watch your order travel from the kitchen to your door.',
    icon: RiderIcon,
    media: { src: '/images/story-rider-480.webp', srcSet: undefined, w: 480, h: 480, alt: 'A Fleet24 rider in a green helmet on a bicycle with a delivery bag.', kind: 'rider' },
  },
] as const;

function Story() {
  const listRef = useRef<HTMLDivElement>(null);
  const fillRef = useRef<HTMLSpanElement>(null);
  const [reduced] = useState(prefersReducedMotion);
  const [active, setActive] = useState(reduced ? MOMENTS.length : 0);

  useScrollFrame(() => {
    const list = listRef.current;
    const fill = fillRef.current;
    if (!list || !fill) return;
    const line = window.innerHeight * 0.62; // the route "arrives" at this height of the viewport
    const rect = list.getBoundingClientRect();
    const drawn = Math.min(rect.height, Math.max(0, line - rect.top));
    fill.style.transform = `scaleY(${(drawn / rect.height).toFixed(4)})`;
    let count = 0;
    list.querySelectorAll<HTMLElement>('.moment__pin').forEach((pin) => {
      const r = pin.getBoundingClientRect();
      if (r.top + r.height / 2 < line + 40) count += 1; // lights just before the moment is centred
    });
    setActive(count);
  }, !reduced);

  return (
    <section id="story" className="story" aria-labelledby="story-title">
      <div className="wrap">
        <div className="section-head">
          <p className="eyebrow eyebrow--muted">How it works</p>
          <h2 id="story-title" className="section-title">From the kitchen to your door</h2>
        </div>
        <div className="story__track" ref={listRef}>
          <span className="story__rail" aria-hidden="true">
            <span className="story__rail-fill" ref={fillRef} />
          </span>
          <ol className="story__list">
            {MOMENTS.map((m, i) => (
              <Moment key={m.title} moment={m} index={i} active={i < active} />
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}

function Moment({ moment, index, active }: { moment: (typeof MOMENTS)[number]; index: number; active: boolean }) {
  const [ref, inView] = useReveal<HTMLLIElement>(0.25);
  const Icon = moment.icon;
  const m = moment.media;
  return (
    <li ref={ref} className={`moment moment--${m.kind}${active ? ' is-active' : ''}${inView ? ' is-in' : ''}`}>
      <span className="moment__pin" aria-hidden="true">
        <Icon size={18} />
      </span>
      <div className="moment__media">
        <img src={m.src} srcSet={m.srcSet} sizes="(min-width: 960px) 34vw, 82vw" width={m.w} height={m.h} alt={m.alt} loading="lazy" decoding="async" />
      </div>
      <div className="moment__copy">
        <p className="moment__step">Step {index + 1}</p>
        <h3 className="moment__title">{moment.title}</h3>
        <p className="moment__body">{moment.body}</p>
      </div>
    </li>
  );
}

/* ---------- Featured food ---------- */

const DISHES = [
  { key: 'biryani', label: 'Biryani', alt: 'Chicken biryani in a brass pot with raita and kebabs.' },
  { key: 'dosa', label: 'Masala dosa', alt: 'A crisp masala dosa with idli, sambar and chutney on a banana leaf.' },
  { key: 'kulcha', label: 'Amritsari kulcha', alt: 'Butter-topped Amritsari kulcha with chole, green chutney and onions.' },
  { key: 'rolls', label: 'Paneer rolls', alt: 'Two paneer rolls with mint chutney and lime.' },
  { key: 'chai', label: 'Chai & bun maska', alt: 'Two glasses of chai with buttered bun maska and namkeen.' },
];

function Food() {
  const [headRef, headIn] = useReveal<HTMLDivElement>();
  const leadRef = useDepth<HTMLDivElement>(0.04);
  return (
    <section className="food" aria-labelledby="food-title">
      <div className="wrap">
        <div ref={headRef} className={`section-head section-head--split reveal${headIn ? ' is-in' : ''}`}>
          <h2 id="food-title" className="section-title">The food you already love.</h2>
          <p className="section-sub">From a Sunday biryani to an evening chai, the everyday favourites of your neighbourhood.</p>
        </div>
      </div>
      <div className="food__scroller" tabIndex={0} role="region" aria-label="Dishes, scroll sideways to see more">
        <ul className="food__grid wrap">
          {DISHES.map((d, i) => {
            const src = img(`food-${d.key}`, [480, 800]);
            return (
              <li key={d.key} className={`dish${i === 0 ? ' dish--lead' : ''}`}>
                <figure>
                  <div className="dish__frame">
                    <div className="dish__depth" ref={i === 0 ? leadRef : undefined}>
                      <img
                        src={src.src}
                        srcSet={src.srcSet}
                        sizes={i === 0 ? '(min-width: 960px) 48vw, 78vw' : '(min-width: 960px) 24vw, 78vw'}
                        width={800}
                        height={600}
                        alt={d.alt}
                        loading="lazy"
                        decoding="async"
                      />
                    </div>
                  </div>
                  <figcaption>{d.label}</figcaption>
                </figure>
              </li>
            );
          })}
        </ul>
      </div>
      <p className="wrap food__hint" aria-hidden="true">Swipe for more</p>
    </section>
  );
}

/* ---------- Closing launch section ---------- */

function Launch() {
  const [ref, inView] = useReveal<HTMLDivElement>(0.45);
  return (
    <section className="launch" aria-labelledby="launch-title">
      <div className="wrap">
        <div ref={ref} className={`launch__panel${inView ? ' is-in' : ''}`}>
          <svg className="launch__route" viewBox="0 0 600 200" preserveAspectRatio="none" aria-hidden="true" focusable="false">
            <path d="M-10 170 C 160 170, 220 40, 380 70 S 540 120, 600 100" />
          </svg>
          <div className="launch__marker" aria-hidden="true">
            <span className="launch__glow" />
            <span className="launch__pin"><DoorIcon size={26} /></span>
          </div>
          <h2 id="launch-title" className="launch__title">See you at the doorstep.</h2>
          <p className="launch__sub">Fleet24 is getting ready to launch.</p>
          {(hasLaunchUpdates || SITE.supportEmail) && (
            <div className="launch__actions">
              {hasLaunchUpdates && (
                <a className="btn btn--light" href={SITE.launchUpdatesUrl!} target="_blank" rel="noopener noreferrer">
                  <span>Get launch updates</span>
                  <ArrowIcon />
                </a>
              )}
              {SITE.supportEmail && (
                <a className="text-link text-link--light" href={`mailto:${SITE.supportEmail}`}>
                  {SITE.supportEmail}
                </a>
              )}
            </div>
          )}
        </div>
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
        <Wordmark />
        {links.length > 0 && (
          <nav aria-label="Footer">
            <ul className="site-footer__links">
              {links.map((l) => (
                <li key={l.label}>
                  <a className="text-link" href={l.href}>{l.label}</a>
                </li>
              ))}
            </ul>
          </nav>
        )}
        <p className="site-footer__copy">© {new Date().getFullYear()} Fleet24. All rights reserved.</p>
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
        <Story />
        <Food />
        <Launch />
      </main>
      <Footer />
    </>
  );
}
