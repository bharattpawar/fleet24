import type { ReactNode } from 'react';
import { AlertCircle, RefreshCw, Search } from 'lucide-react';

export function RefreshButton({ label = 'Refresh', busy, onClick }: { label?: string; busy?: boolean; onClick: () => void }) {
  return (
    <button type="button" className="admin-control" disabled={busy} onClick={onClick}>
      <RefreshCw size={14} className={busy ? 'animate-spin' : ''} aria-hidden="true" />{label}
    </button>
  );
}

/** One choice out of a few, always visible. Scrolls sideways instead of wrapping on a narrow window. */
export function FilterTabs<T extends string>({ label, tabs, value, onChange }: {
  label: string;
  tabs: { label: string; value: T }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="admin-tabs">
      {tabs.map(tab => (
        <button key={tab.value} type="button" aria-pressed={value === tab.value} onClick={() => onChange(tab.value)}>{tab.label}</button>
      ))}
    </div>
  );
}

export function SearchBox({ label, placeholder, value, onChange }: { label: string; placeholder: string; value: string; onChange: (value: string) => void }) {
  return (
    <div className="relative w-full sm:w-auto sm:min-w-52 sm:max-w-72 sm:flex-1">
      <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#5F6E66]" aria-hidden="true" />
      <input type="search" aria-label={label} placeholder={placeholder} value={value} onChange={event => onChange(event.target.value)} className="admin-control admin-search w-full" />
    </div>
  );
}

/** Loading, empty and failed lists all use the same box, so the page never looks broken or blank. */
export function LoadingNote({ children }: { children: ReactNode }) {
  return <p role="status" className="p-8 text-center text-sm text-[#5F6E66]">{children}</p>;
}

export function EmptyNote({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="p-8 text-center text-sm">
      <p className="font-semibold">{title}</p>
      {children && <div className="mt-1 text-[#5F6E66]">{children}</div>}
    </div>
  );
}

export function ErrorNote({ children, onRetry }: { children: ReactNode; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-center gap-3 p-6 text-sm">
      <span className="flex items-center gap-2 font-semibold text-red-800"><AlertCircle size={18} aria-hidden="true" />{children}</span>
      {onRetry && <button type="button" className="admin-control" onClick={onRetry}>Try again</button>}
    </div>
  );
}

export function Pager({ page, totalPages, count, onPage }: { page: number; totalPages: number; count?: string; onPage: (page: number) => void }) {
  const pages = Math.max(1, totalPages);
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E0E9E2] px-3 py-2 text-sm text-[#5F6E66]">
      <span>{[`Page ${page} of ${pages}`, count].filter(Boolean).join(' · ')}</span>
      <div className="flex gap-2">
        <button type="button" className="admin-control" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
        <button type="button" className="admin-control" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</button>
      </div>
    </div>
  );
}
