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
