/**
 * A small stand-in for the customer app, drawn in HTML with the app's own colours and labels.
 * It must never show a price, a shop name, a rating or a delivery time. Sizes are in em,
 * so the whole phone scales with its font-size.
 */
const TILES = [
  { key: 'biryani', label: 'Biryani' },
  { key: 'dosa', label: 'Dosa' },
  { key: 'kulcha', label: 'Kulcha' },
  { key: 'rolls', label: 'Rolls' },
  { key: 'chai', label: 'Chai' },
  { key: 'paneer', label: 'Paneer' },
];

function ShopScreen() {
  return (
    <>
      <div className="app-head">
        <span className="app-brand">Fleet<span>24</span></span>
        <span className="app-search">Search food or groceries</span>
        <span className="app-switch"><span>Food</span><span>Grocery</span></span>
      </div>
      <div className="app-body">
        <span className="app-title">Near you</span>
        <div className="app-tiles">
          {TILES.map((t) => (
            <span key={t.key}>
              <img src={`/images/food-${t.key}-480.webp`} width={480} height={360} alt="" loading="lazy" decoding="async" />
              {t.label}
            </span>
          ))}
        </div>
      </div>
    </>
  );
}

function BasketScreen() {
  return (
    <>
      <div className="app-head app-head--short">
        <span className="app-title">Your basket</span>
      </div>
      <div className="app-body">
        {[['Atta', 1], ['Milk', 2], ['Bread', 1], ['Dal', 1], ['Tea', 1]].map(([name, n]) => (
          <span className="app-row" key={name}>
            {name}
            <span className="app-step"><i>−</i>{n}<i>+</i></span>
          </span>
        ))}
        <span className="app-button">Continue</span>
      </div>
    </>
  );
}

const STATUS = ['Confirmed', 'Preparing', 'Picked up', 'Delivered'];

function TrackScreen() {
  return (
    <>
      <svg className="app-map" viewBox="0 0 320 360" preserveAspectRatio="xMidYMid slice">
        <rect width="320" height="360" fill="#e4ede3" />
        <path d="M-10 60h340M-10 128h340M-10 240h340M-10 318h340M60-10v380M128-10v380M196-10v380M268-10v380" stroke="#fff" strokeWidth="16" />
        <path d="M-10 190 330 20" stroke="#fff" strokeWidth="10" />
        <rect x="208" y="252" width="48" height="54" rx="6" fill="#bfd8c3" />
        <path className="route" d="M60 318V240H196V128H268V60" />
        <circle cx="60" cy="318" r="9" fill="#193b2c" />
        <circle cx="268" cy="60" r="15" fill="#d9f078" stroke="#193b2c" strokeWidth="6" />
        <g className="map-rider">
          <image href="/images/map-rider-108.webp" x="-17" y="-29" width="34" height="58" />
        </g>
      </svg>
      <div className="app-sheet">
        <span className="app-title">On the way to you</span>
        {STATUS.map((s, i) => (
          <span key={s} className={`app-status${i < 3 ? ' is-done' : ''}`}>{s}</span>
        ))}
      </div>
    </>
  );
}

const SCREENS = [ShopScreen, BasketScreen, TrackScreen];

/** `screen` is the step on show. With `only`, the phone holds just that one screen. */
export function Phone({ screen, only = false }: { screen: number; only?: boolean }) {
  return (
    <div className="phone" aria-hidden="true">
      <div className="phone__glass">
        {SCREENS.map((Screen, i) =>
          only && i !== screen ? null : (
            <div key={i} className={`phone__screen${i === screen ? ' is-on' : i < screen ? ' is-past' : ''}`}>
              <Screen />
            </div>
          ),
        )}
      </div>
    </div>
  );
}
