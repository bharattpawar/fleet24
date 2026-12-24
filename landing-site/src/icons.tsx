/* Small original line icons, drawn on a 24px grid. Decorative: always aria-hidden. */
export const ArrowIcon = ({ size = 18, down = false }: { size?: number; down?: boolean }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden
    focusable={false}
  >
    <path d="M5 12h14M13 6l6 6-6 6" transform={down ? 'rotate(90 12 12)' : undefined} />
  </svg>
);
