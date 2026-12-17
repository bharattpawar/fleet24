/* Small original line icons, drawn on a 24px grid. Decorative: always aria-hidden. */
type P = { size?: number };
const base = (size: number) => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.9,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
  focusable: false,
});

export const KitchenIcon = ({ size = 18 }: P) => (
  <svg {...base(size)}>
    <path d="M4 16h16M6 16a6 6 0 0 1 12 0M12 7V5.5M10.5 5.5h3M3 19.5h18" />
  </svg>
);

export const RiderIcon = ({ size = 18 }: P) => (
  <svg {...base(size)}>
    <circle cx="6" cy="17" r="3" />
    <circle cx="18" cy="17" r="3" />
    <path d="M6 17l3.5-7h5l3.5 7M9.5 10 8 7H6M14.5 10l-2 7" />
  </svg>
);

export const DoorIcon = ({ size = 18 }: P) => (
  <svg {...base(size)}>
    <path d="M4 11.5 12 5l8 6.5M6.5 9.5V19h11V9.5M10.5 19v-4.5h3V19" />
  </svg>
);

export const ArrowIcon = ({ size = 18, down = false }: P & { down?: boolean }) => (
  <svg {...base(size)}>
    <path d="M5 12h14M13 6l6 6-6 6" transform={down ? 'rotate(90 12 12)' : undefined} />
  </svg>
);

export const HeartIcon = ({ size = 18 }: P) => (
  <svg {...base(size)}>
    <path d="M12 19.5s-7.5-4.4-7.5-10A4.3 4.3 0 0 1 12 6.9a4.3 4.3 0 0 1 7.5 2.6c0 5.6-7.5 10-7.5 10Z" />
  </svg>
);
