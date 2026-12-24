import { useState, type ReactNode } from 'react';
import { SITE, hasLaunchUpdates } from './config';
import { ArrowIcon, DoorIcon } from './icons';
import { useDepth, useReveal, useScrollFrame } from './motion';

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

/** The one primary action. A real signup link when configured, otherwise a scroll to the categories. */
function PrimaryCta({ className = '', iconSize = 18 }: { className?: string; iconSize?: number }) {
  const label = hasLaunchUpdates ? 'Get launch updates' : 'See what’s coming';
  const props = hasLaunchUpdates
    ? { href: SITE.launchUpdatesUrl!, target: '_blank', rel: 'noopener noreferrer' }
    : { href: '#categories' };
  return (
    <a className={`btn ${className}${hasLaunchUpdates ? '' : ' btn--down'}`} {...props}>
      <span>{label}</span>
      <ArrowIcon size={iconSize} down={!hasLaunchUpdates} />
    </a>
  );
}

const SECTIONS = [
  { label: 'Food', href: '#food' },
  { label: 'Groceries', href: '#groceries' },
  { label: 'Medicine', href: '#medicine' },
  { label: 'How it works', href: '#how' },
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
        {hasLaunchUpdates ? (
          <PrimaryCta className="btn--compact" iconSize={16} />
        ) : (
          <span className="soon-label">Coming soon</span>
        )}
      </div>
    </header>
  );
}

/* ---------- Hero: a street of shops, one per thing we deliver ---------- */

type ShopKind = 'food' | 'grocery' | 'medicine';

/** Scalloped awning: ten stripes in the shop's two colours. */
function Awning() {
  return (
    <svg className="shop__awning" viewBox="0 0 300 66" aria-hidden="true" focusable="false">
      {Array.from({ length: 10 }, (_, i) => (
        <path key={i} className={i % 2 ? 'stripe stripe--b' : 'stripe stripe--a'} d={`M${i * 30} 0h30v51a15 15 0 0 1-30 0Z`} />
      ))}
      <path d="M0 0h300v9H0Z" fill="#17211b" opacity="0.14" />
    </svg>
  );
}

function ShopFront({ kind, sign, children }: { kind: ShopKind; sign: string; children: ReactNode }) {
  return (
    <span className={`shop shop--${kind}`}>
      <span className="shop__sign">{sign}</span>
      <Awning />
      <span className="shop__window">{children}</span>
      <span className="shop__step" />
    </span>
  );
}

const SHOPS: { kind: ShopKind; sign: string; href: string; image: ReactNode }[] = [
  {
    kind: 'food',
    sign: 'Food',
    href: '#food',
    image: (
      <img {...img('biryani', [320, 560])} sizes="(min-width: 760px) 240px, 28vw" width={560} height={560} alt="A copper bowl of chicken biryani" fetchPriority="high" decoding="async" />
    ),
  },
  {
    kind: 'grocery',
    sign: 'Groceries',
    href: '#groceries',
    image: <img src="/images/grocery-bag-384.webp" width={384} height={384} alt="A paper bag of oranges, milk and bread" decoding="async" />,
  },
  {
    kind: 'medicine',
    sign: 'Medicine',
    href: '#medicine',
    image: <img src="/images/medicine.svg" width={480} height={450} alt="Medicine bottles, a strip of tablets and capsules" decoding="async" />,
  },
];

/** Tower blocks behind the shops. */
function Skyline() {
  const towers = [
    [0, 150, 70], [84, 96, 54], [150, 178, 82], [300, 120, 60], [372, 206, 66], [452, 140, 90],
    [610, 188, 58], [680, 110, 84], [800, 214, 72], [886, 150, 60], [1010, 184, 88], [1110, 124, 90],
  ];
  return (
    <svg className="hero__skyline" viewBox="0 0 1200 230" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false">
      {towers.map(([x, h, w]) => (
        <g key={x}>
          <rect className="tower" x={x} y={230 - h} width={w} height={h} rx={4} />
          <path className="tower-lights" d={`M${x + w * 0.3} ${246 - h}V230M${x + w * 0.7} ${246 - h}V230`} />
        </g>
      ))}
    </svg>
  );
}

function Hero() {
  return (
    <section className="hero" aria-labelledby="hero-title">
      <div className="hero__scene">
        <div className="wrap hero__copy">
          <h1 id="hero-title" className="hero__title">
            <span className="line"><span>Your neighbourhood,</span></span>
            <span className="line"><span>at your door.</span></span>
          </h1>
          <div className="hero__side">
            <p className="hero__lede">
              Food, groceries and medicine from the kitchens and shops around you, in one app. Fleet24 is coming soon.
            </p>
            <PrimaryCta className="btn--lime" />
          </div>
        </div>
        <div className="hero__street">
          <Skyline />
          <ul className="wrap street">
            {SHOPS.map((s) => (
              <li key={s.kind}>
                <a href={s.href} className="street__shop">
                  <ShopFront kind={s.kind} sign={s.sign}>{s.image}</ShopFront>
                </a>
              </li>
            ))}
            <li className="home" aria-hidden="true">
              <span className="home__roof" />
              <span className="home__wall">
                <span className="home__window" />
                <span className="home__door" />
              </span>
            </li>
          </ul>
        </div>
      </div>
      <div className="road" role="img" aria-label="A Fleet24 rider on a bicycle, on the way to your door.">
        <div className="wrap road__lane">
          <span className="road__line" />
          <div className="road__ride">
            <img src="/images/rider-480.webp" width={480} height={480} alt="" decoding="async" />
          </div>
          <span className="road__door">
            <span className="road__pin"><DoorIcon size={20} /></span>
            <span>Your door</span>
          </span>
        </div>
      </div>
    </section>
  );
}

/* ---------- Category grid ---------- */

type Category = { art: string; label: string; kind: ShopKind };
const HREF: Record<ShopKind, string> = { food: '#food', grocery: '#groceries', medicine: '#medicine' };

const CATEGORIES: Category[] = [
  { art: 'restaurants', label: 'Restaurants', kind: 'food' },
  { art: 'fruits', label: 'Fruits & vegetables', kind: 'grocery' },
  { art: 'dairy', label: 'Dairy & bread', kind: 'grocery' },
  { art: 'staples', label: 'Atta, rice & dal', kind: 'grocery' },
  { art: 'masala', label: 'Masala & oil', kind: 'grocery' },
  { art: 'snacks', label: 'Snacks & namkeen', kind: 'grocery' },
  { art: 'bakery', label: 'Biscuits & bakery', kind: 'grocery' },
  { art: 'drinks', label: 'Cold drinks & juice', kind: 'grocery' },
  { art: 'tea', label: 'Tea & coffee', kind: 'grocery' },
  { art: 'cleaning', label: 'Household & cleaning', kind: 'grocery' },
  { art: 'personal', label: 'Personal care', kind: 'grocery' },
  { art: 'baby', label: 'Baby care', kind: 'grocery' },
  { art: 'pooja', label: 'Pooja needs', kind: 'grocery' },
  { art: 'medicine', label: 'Medicine', kind: 'medicine' },
  { art: 'firstaid', label: 'First aid', kind: 'medicine' },
];

function Categories() {
  return (
    <section id="categories" className="categories" aria-labelledby="categories-title">
      <div className="wrap">
        <div className="section-head section-head--split">
          <h2 id="categories-title" className="section-title">One app for the whole list</h2>
          <p className="section-sub">This is the range we are planning. What you see at launch will depend on the shops near you.</p>
        </div>
        <ul className="tiles">
          {CATEGORIES.map((c) => (
            <li key={c.art}>
              <a className={`tile tile--${c.kind}`} href={HREF[c.kind]}>
                <span className="tile__art">
                  <img src={`/images/art/${c.art}.svg`} width={96} height={96} alt="" loading="lazy" decoding="async" />
                </span>
                <span className="tile__label">{c.label}</span>
              </a>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/* ---------- Food ---------- */

const DISHES = [
  { key: 'biryani', label: 'Biryani', alt: 'Chicken biryani in a brass pot with raita and kebabs.' },
  { key: 'dosa', label: 'Masala dosa', alt: 'A crisp masala dosa with idli, sambar and chutney on a banana leaf.' },
  { key: 'kulcha', label: 'Amritsari kulcha', alt: 'Butter-topped Amritsari kulcha with chole, green chutney and onions.' },
  { key: 'rolls', label: 'Paneer rolls', alt: 'Two paneer rolls with mint chutney and lime.' },
  { key: 'chai', label: 'Chai & bun maska', alt: 'Two glasses of chai with buttered bun maska and namkeen.' },
];

function Food() {
  const leadRef = useDepth<HTMLDivElement>(0.04);
  return (
    <section id="food" className="food" aria-labelledby="food-title">
      <div className="wrap">
        <div className="section-head section-head--split">
          <h2 id="food-title" className="section-title">The food you already love</h2>
          <p className="section-sub">From a Sunday biryani to an evening chai, cooked by the restaurants and small kitchens of your area.</p>
        </div>
      </div>
      <div className="food__scroller" tabIndex={0} role="region" aria-label="Dishes, scroll sideways to see more">
        <ul className="food__grid wrap">
          {DISHES.map((d, i) => (
            <li key={d.key} className={`dish${i === 0 ? ' dish--lead' : ''}`}>
              <figure>
                <div className="dish__frame">
                  <div className="dish__depth" ref={i === 0 ? leadRef : undefined}>
                    <img
                      {...img(`food-${d.key}`, [480, 800])}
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
          ))}
        </ul>
      </div>
    </section>
  );
}

/* ---------- Groceries ---------- */

const SHELVES = [
  ['staples', 'masala', 'tea', 'bakery'],
  ['dairy', 'fruits', 'drinks', 'snacks'],
  ['cleaning', 'personal', 'baby', 'pooja'],
];

function Groceries() {
  return (
    <section id="groceries" className="groceries" aria-labelledby="groceries-title">
      <div className="wrap groceries__grid">
        <div className="groceries__copy">
          <h2 id="groceries-title" className="section-title">The kirana run, without the run</h2>
          <p className="section-sub">
            Atta and dal, milk and bread, soap and snacks. The things you pick up every week, from the kirana and grocery stores near your home.
          </p>
          <p className="section-sub">Search for an item or walk through the shop shelf by shelf, then add it to your basket.</p>
        </div>
        <div className="shelves" role="img" aria-label="Kirana shop shelves with atta, oil, tea, biscuits, milk, vegetables, cold drinks, snacks, cleaning supplies and baby care.">
          {SHELVES.map((row) => (
            <div className="shelf" key={row[0]}>
              {row.map((art) => (
                <img key={art} src={`/images/art/${art}.svg`} width={96} height={96} alt="" loading="lazy" decoding="async" />
              ))}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ---------- Medicine: planned, not built. Keep the wording honest. ---------- */

function Medicine() {
  return (
    <section id="medicine" className="medicine" aria-labelledby="medicine-title">
      <div className="wrap medicine__grid">
        <div className="medicine__art">
          <img src="/images/medicine.svg" width={480} height={450} alt="Medicine bottles, a strip of tablets and capsules." loading="lazy" decoding="async" />
        </div>
        <div className="medicine__copy">
          <h2 id="medicine-title" className="section-title">Medicine is on our list too</h2>
          <p className="section-sub">
            We plan to add everyday health essentials from chemists in your neighbourhood. This part is still being planned, so it will come after food and groceries.
          </p>
          <p className="section-sub">We will share what is available, and how it works, once it is ready.</p>
        </div>
      </div>
    </section>
  );
}

/* ---------- How it works ---------- */

const STEPS = [
  {
    title: 'Pick a kitchen or shop',
    body: 'See what is around you, all in one place.',
    media: (
      <ShopFront kind="grocery" sign="Open">
        <img src="/images/art/fruits.svg" width={96} height={96} alt="" loading="lazy" decoding="async" />
      </ShopFront>
    ),
  },
  {
    title: 'Add what you need',
    body: 'Tonight’s dinner or the week’s ration, in a few taps.',
    media: <img src="/images/grocery-bag-384.webp" width={384} height={384} alt="" loading="lazy" decoding="async" />,
  },
  {
    title: 'Follow it to your door',
    body: 'Watch your order travel from the shop to you.',
    media: <img src="/images/rider-480.webp" width={480} height={480} alt="" loading="lazy" decoding="async" />,
  },
];

function HowItWorks() {
  const [ref, inView] = useReveal<HTMLOListElement>(0.35);
  return (
    <section id="how" className="how" aria-labelledby="how-title">
      <div className="wrap">
        <h2 id="how-title" className="section-title how__title">From the shop to your door</h2>
        <ol ref={ref} className={`steps${inView ? ' is-in' : ''}`}>
          {STEPS.map((s, i) => (
            <li key={s.title} className="step">
              <div className="step__media" aria-hidden="true">{s.media}</div>
              <span className="step__pin" aria-hidden="true">{i + 1}</span>
              <div>
                <h3 className="step__title">{s.title}</h3>
                <p className="step__body">{s.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/* ---------- Partners ---------- */

const PARTNERS = [
  {
    title: 'Restaurants and kitchens',
    body: 'Put your menu on Fleet24 and handle every order from the partner app.',
    media: <img src="/images/chef-480.webp" width={480} height={480} alt="A chef cooking at a green counter." loading="lazy" decoding="async" />,
  },
  {
    title: 'Kirana and local shops',
    body: 'List what is on your shelves, and let customers nearby order from you.',
    media: (
      <ShopFront kind="grocery" sign="Kirana">
        <img src="/images/art/staples.svg" width={96} height={96} alt="A kirana shopfront with a sack of atta." loading="lazy" decoding="async" />
      </ShopFront>
    ),
  },
  {
    title: 'Riders',
    body: 'Deliver around your own area and see your earnings in the rider app.',
    media: <img src="/images/scooter-480.webp" width={480} height={480} alt="A Fleet24 rider on a green scooter." loading="lazy" decoding="async" />,
  },
];

function Partners() {
  const href = SITE.partnerUrl ?? (SITE.supportEmail ? `mailto:${SITE.supportEmail}?subject=Partner%20with%20Fleet24` : null);
  return (
    <section id="partners" className="partners" aria-labelledby="partners-title">
      <div className="wrap">
        <div className="section-head section-head--split">
          <h2 id="partners-title" className="section-title">Do you cook, sell or ride?</h2>
          <p className="section-sub">Fleet24 is built around the people who already serve your neighbourhood.</p>
        </div>
        <ul className="partners__grid">
          {PARTNERS.map((p) => (
            <li key={p.title} className="partner">
              <div className="partner__media">{p.media}</div>
              <h3 className="partner__title">{p.title}</h3>
              <p className="partner__body">{p.body}</p>
            </li>
          ))}
        </ul>
        {href && (
          <a className="btn btn--lime partners__cta" href={href}>
            <span>Partner with us</span>
            <ArrowIcon />
          </a>
        )}
      </div>
    </section>
  );
}

/* ---------- Closing launch section ---------- */

function Launch() {
  return (
    <section className="launch" aria-labelledby="launch-title">
      <div className="wrap launch__grid">
        <div className="launch__copy">
          <h2 id="launch-title" className="launch__title">See you at the doorstep.</h2>
          <p className="launch__sub">Fleet24 is getting ready to launch.</p>
          {(hasLaunchUpdates || SITE.supportEmail) && (
            <div className="launch__actions">
              {hasLaunchUpdates && <PrimaryCta />}
              {SITE.supportEmail && (
                <a className="text-link" href={`mailto:${SITE.supportEmail}`}>
                  {SITE.supportEmail}
                </a>
              )}
            </div>
          )}
        </div>
        <img className="launch__boy" src="/images/launching-soon-533.webp" width={533} height={800} alt="A smiling young man in a green hoodie, waving and holding a toy rocket." loading="lazy" decoding="async" />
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
        <div>
          <Wordmark onDark />
          <p className="site-footer__line">Your neighbourhood, at your door. Coming soon.</p>
        </div>
        <nav aria-label="Footer">
          <ul className="site-footer__links">
            {[...SECTIONS, ...links].map((l) => (
              <li key={l.label}>
                <a href={l.href}>{l.label}</a>
              </li>
            ))}
          </ul>
        </nav>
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
        <Categories />
        <Food />
        <Groceries />
        <Medicine />
        <HowItWorks />
        <Partners />
        <Launch />
      </main>
      <Footer />
    </>
  );
}
