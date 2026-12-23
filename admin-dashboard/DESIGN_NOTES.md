# Fleet24 admin: design brief

Research (summary): admin-dashboard guides ([AdminLTE](https://adminlte.io/blog/admin-dashboard-design/), [Eleken](https://www.eleken.co/blog-posts/admin-dashboard-ui)) agree on a fixed left sidebar plus slim top bar, restrained table borders with right-aligned numbers, and empty states that name what will appear and offer one action. Motion guides ([NN/g](https://nngroup.com/articles/animation-duration), [Material](https://m1.material.io/motion/duration-easing.html)) favour 120-200ms ease-out and honouring `prefers-reduced-motion`.

## Principles applied
1. **One title per page.** The top bar owns title + one-line purpose (from `navigation.ts`). Screens no longer repeat an `h1`; their heading is kept as `sr-only` and their row holds actions only.
2. **4px spacing scale** (`--sp-1..6`), radii `6/8/12`, type scale `11/12/13/15/18`. Body text is 13px; controls are 34px high.
3. **Compact chrome.** Top bar 52px, sidebar 216px, nav rows 32px, grouped (Operations / Directory / Finance / Admin). Below 1024px the sidebar becomes a drawer.
4. **Dense, readable tables.** Uppercase 11px muted header, 9px row padding, hairline row dividers, soft hover.
5. **Colour.** Greens `#24533F` / `#3F7D5C`, lime accent `#D9F078`, cream canvas `#F3F7EE`; focus rings use the mid green.
6. **Motion.** Hover/focus colour changes 160ms, page fade 200ms, popovers/drawer 160-200ms, one easing curve. All animation is reduced to ~0 under `prefers-reduced-motion`. No press-scale or slide-up page transitions.

## Shared pieces
Use these before writing a new one: `Badge`, `Dialog` (drawer, modal, confirm and reason dialogs), `Fields` (detail rows, sections, form rows), `ListTools` (tabs, search, refresh, loading, empty and error notes, pager) in `src/components/ui`, and `src/lib/format.ts` for dates and money.
