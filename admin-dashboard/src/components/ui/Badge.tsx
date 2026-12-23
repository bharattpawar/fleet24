import type { ReactNode } from 'react';

/** good = done or healthy, info = moving, wait = needs a look soon, bad = failed or blocked, none = nothing to do. */
export type BadgeTone = 'good' | 'info' | 'wait' | 'bad' | 'none';

export function Badge({ tone = 'none', children }: { tone?: BadgeTone; children: ReactNode }) {
  return <span className="admin-badge" data-tone={tone}>{children}</span>;
}
