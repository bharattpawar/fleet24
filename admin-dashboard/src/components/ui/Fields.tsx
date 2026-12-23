import type { ReactNode } from 'react';

export function Fields({ fields }: { fields: [string, ReactNode][] }) {
  return <dl className="divide-y divide-[#E0E9E2]">{fields.map(([label, value]) => (
    <div key={label} className="grid grid-cols-2 gap-3 py-2 text-sm">
      <dt className="text-slate-600">{label}</dt><dd className="break-words">{value ?? '—'}</dd>
    </div>
  ))}</dl>;
}
