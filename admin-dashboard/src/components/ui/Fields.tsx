import type { ReactNode } from 'react';

export function Fields({ fields }: { fields: [string, ReactNode][] }) {
  return <dl className="divide-y divide-[#E0E9E2]">{fields.map(([label, value]) => (
    <div key={label} className="grid grid-cols-2 gap-3 py-2 text-sm">
      <dt className="text-slate-600">{label}</dt><dd className="break-words">{value ?? '—'}</dd>
    </div>
  ))}</dl>;
}

/** One titled block inside a drawer or a detail page. */
export function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-lg border border-[#E0E9E2] p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** Label above one form control; clicking the label focuses the control. */
export function FormRow({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block font-semibold">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-[#5F6E66]">{hint}</span>}
    </label>
  );
}
