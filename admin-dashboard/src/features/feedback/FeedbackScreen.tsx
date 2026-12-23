import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { MessageSquareWarning, Star } from 'lucide-react';
import { ISSUE_LABELS, feedbackApi, type FeedbackFilters, type FeedbackRecord } from '@/lib/api/feedback';
import { apiErrorMessage } from '@/lib/api/disbursements';
import { RecordDrawer } from '@/components/ui/Dialog';
import { Fields } from '@/components/ui/Fields';
import { ist, money } from '@/lib/format';

function Stars({ value }: { value: number | null }) {
  if (value === null) return <span className="text-slate-500">—</span>;
  return (
    <span className="inline-flex items-center gap-1 tabular-nums" aria-label={`${value} of 5`}>
      <Star className={`h-4 w-4 ${value <= 2 ? 'text-red-600' : value === 3 ? 'text-amber-500' : 'text-[#24533F]'}`} fill="currentColor" />
      {value}
    </span>
  );
}

function SummaryCards() {
  const summary = useQuery({ queryKey: ['admin', 'feedback', 'summary'], queryFn: feedbackApi.summary, refetchInterval: 60000 });
  const s = summary.data;
  if (summary.isPending) return <p className="admin-panel p-4" role="status">Loading ratings…</p>;
  if (summary.isError || !s) return <p className="admin-panel p-4" role="alert">Could not load ratings. <button className="admin-control" onClick={() => summary.refetch()}>Retry</button></p>;
  const fmt = (v: number | null) => (v === null ? '—' : v.toFixed(1));
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="admin-panel p-4"><p className="text-xs text-slate-600">Food rating ({s.periodDays} days)</p><p className="text-2xl font-bold">{fmt(s.averageFoodRating)} <span className="text-sm font-normal text-slate-600">/ 5</span></p></div>
        <div className="admin-panel p-4"><p className="text-xs text-slate-600">Delivery rating ({s.periodDays} days)</p><p className="text-2xl font-bold">{fmt(s.averageDeliveryRating)} <span className="text-sm font-normal text-slate-600">/ 5</span></p></div>
        <div className="admin-panel p-4"><p className="text-xs text-slate-600">Ratings received</p><p className="text-2xl font-bold">{s.ratings}</p></div>
        <div className={`admin-panel p-4 ${s.openComplaints > 0 ? 'border-l-4 border-l-red-600' : ''}`}><p className="text-xs text-slate-600">Open complaints</p><p className={`text-2xl font-bold ${s.openComplaints > 0 ? 'text-red-700' : ''}`}>{s.openComplaints}</p><p className="text-xs text-slate-600">{s.complaints} reported in {s.periodDays} days</p></div>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="admin-panel p-4">
          <h2 className="mb-2 text-sm font-bold">Lowest-rated kitchens</h2>
          {s.lowestRatedOutlets.length === 0 ? <p className="text-sm text-slate-600">Kitchens appear here after {s.minRatingsForRanking} ratings.</p> : (
            <table className="w-full text-left text-sm"><thead className="text-xs text-slate-600"><tr><th>Kitchen</th><th>Food</th><th>Ratings</th><th>Complaints</th></tr></thead>
              <tbody className="divide-y divide-[#E0E9E2]">{s.lowestRatedOutlets.map((o) => (
                <tr key={o.outletId} className="[&>td]:py-1.5"><td>{o.restaurantName}<div className="text-xs text-slate-600">{o.outletName}</div></td><td><Stars value={o.avgFood} /></td><td>{o.ratings}</td><td>{o.issues}</td></tr>
              ))}</tbody></table>
          )}
        </section>
        <section className="admin-panel p-4">
          <h2 className="mb-2 text-sm font-bold">Lowest-rated riders</h2>
          {s.lowestRatedRiders.length === 0 ? <p className="text-sm text-slate-600">Riders appear here after {s.minRatingsForRanking} delivery ratings.</p> : (
            <table className="w-full text-left text-sm"><thead className="text-xs text-slate-600"><tr><th>Rider</th><th>Delivery</th><th>Ratings</th><th>Delivery complaints</th></tr></thead>
              <tbody className="divide-y divide-[#E0E9E2]">{s.lowestRatedRiders.map((r) => (
                <tr key={r.riderId} className="[&>td]:py-1.5"><td><Link className="underline" to={`/riders?record=${r.riderId}`}>{r.riderName || 'Rider'}</Link></td><td><Stars value={r.avgDelivery} /></td><td>{r.ratings}</td><td>{r.issues}</td></tr>
              ))}</tbody></table>
          )}
        </section>
      </div>
    </div>
  );
}

function FeedbackDrawer({ record, close }: { record: FeedbackRecord; close: () => void }) {
  const queryClient = useQueryClient();
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [current, setCurrent] = useState(record);
  const resolve = useMutation({
    mutationFn: () => feedbackApi.resolve(current.orderId, note.trim()),
    onSuccess: (updated) => {
      setCurrent({ ...current, ...updated });
      setError('');
      queryClient.invalidateQueries({ queryKey: ['admin', 'feedback'] });
    },
    onError: (err) => setError(apiErrorMessage(err)),
  });
  return (
    <RecordDrawer title={`Feedback · #${current.orderNumber}`} close={close}>
      <Link className="admin-control inline-flex items-center" to={`/orders?search=${encodeURIComponent(current.orderNumber)}`}>Open order</Link>
      <Fields fields={[
        ['Customer', <>{current.customerName || '—'}{current.customerPhone && <> · <a className="underline" href={`tel:${current.customerPhone}`}>{current.customerPhone}</a></>}</>],
        ['Restaurant', `${current.restaurantName} · ${current.outletName}`],
        ['Rider', current.riderName],
        ['Food rating', <Stars value={current.foodRating} />],
        ['Delivery rating', <Stars value={current.deliveryRating} />],
        ['Comment', current.comment],
        ['Problem', current.issueType ? ISSUE_LABELS[current.issueType] ?? current.issueType : 'None reported'],
        ['Complaint status', current.issueStatus ?? '—'],
        ['Resolution', current.resolutionNote],
        ['Order total', money(current.orderTotal, 'INR')],
        ['Rated (IST)', ist(current.createdAt)],
        ['Resolved (IST)', ist(current.resolvedAt)],
      ]} />
      {current.issueStatus === 'open' && (
        <form className="mt-4 grid gap-2 border-t border-[#E0E9E2] pt-4" onSubmit={(e: FormEvent) => { e.preventDefault(); resolve.mutate(); }}>
          <label className="grid gap-1 text-sm">What was done? (the customer sees this)
            <textarea className="admin-control" required maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Called the customer, refunded ₹80 for the missing item" />
          </label>
          <p className="text-xs text-slate-600">For a refund, cancel or refund the order from the order page first, then resolve here.</p>
          <button className="admin-primary" disabled={resolve.isPending || !note.trim()}>Mark resolved</button>
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        </form>
      )}
    </RecordDrawer>
  );
}

export function FeedbackScreen() {
  const [filters, setFilters] = useState<FeedbackFilters>({ page: 1, issue: 'open' });
  const [selected, setSelected] = useState<FeedbackRecord | null>(null);
  const list = useQuery({
    queryKey: ['admin', 'feedback', 'list', filters],
    queryFn: () => feedbackApi.list(filters),
    refetchInterval: 60000,
    refetchOnWindowFocus: true,
  });
  const set = (patch: Partial<FeedbackFilters>) => setFilters((f) => ({ ...f, ...patch, page: patch.page ?? 1 }));

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      <SummaryCards />
      <div className="admin-panel flex flex-wrap items-end gap-3 p-4">
        <label className="grid gap-1 text-sm">Show
          <select className="admin-control" value={filters.issue ?? ''} onChange={(e) => set({ issue: (e.target.value || undefined) as FeedbackFilters['issue'] })}>
            <option value="open">Open complaints</option>
            <option value="resolved">Resolved complaints</option>
            <option value="any">All complaints</option>
            <option value="none">Ratings without complaints</option>
            <option value="">Everything</option>
          </select>
        </label>
        <label className="grid gap-1 text-sm">Rating
          <select className="admin-control" value={filters.maxRating ?? ''} onChange={(e) => set({ maxRating: e.target.value ? Number(e.target.value) : undefined })}>
            <option value="">Any rating</option>
            <option value="2">2 stars or lower</option>
            <option value="3">3 stars or lower</option>
          </select>
        </label>
      </div>
      {list.isPending ? <p className="admin-panel p-4" role="status">Loading feedback…</p>
        : list.isError ? <p className="admin-panel p-4" role="alert">Could not load feedback. <button className="admin-control" onClick={() => list.refetch()}>Retry</button></p>
        : (
          <div className="admin-panel">
            {list.data.items.length === 0 ? (
              <p className="flex items-center gap-2 p-4 text-sm text-slate-600"><MessageSquareWarning className="h-4 w-4" /> Nothing here for these filters.</p>
            ) : (
              <div className="overflow-x-auto"><table className="w-full text-left text-sm">
                <thead className="border-b border-[#E0E9E2] bg-[#F5F8F5]"><tr className="[&>th]:px-3 [&>th]:py-2">
                  <th>Order</th><th>Restaurant</th><th>Food</th><th>Delivery</th><th>Problem</th><th>Comment</th><th>When (IST)</th><th><span className="sr-only">Details</span></th>
                </tr></thead>
                <tbody className="divide-y divide-[#E0E9E2]">{list.data.items.map((r) => (
                  <tr key={r.orderId} className="[&>td]:px-3 [&>td]:py-2">
                    <td className="font-semibold tabular-nums">#{r.orderNumber}</td>
                    <td>{r.restaurantName}<div className="text-xs text-slate-600">{r.riderName ? `Rider: ${r.riderName}` : ''}</div></td>
                    <td><Stars value={r.foodRating} /></td>
                    <td><Stars value={r.deliveryRating} /></td>
                    <td>{r.issueType ? <span className={`rounded px-2 py-0.5 text-xs ${r.issueStatus === 'open' ? 'bg-red-100 text-red-800' : 'bg-emerald-100 text-emerald-900'}`}>{ISSUE_LABELS[r.issueType] ?? r.issueType} · {r.issueStatus}</span> : '—'}</td>
                    <td className="max-w-[260px] truncate" title={r.comment ?? ''}>{r.comment ?? '—'}</td>
                    <td className="whitespace-nowrap">{ist(r.createdAt)}</td>
                    <td><button className="text-[#24533F] underline" onClick={() => setSelected(r)}>{r.issueStatus === 'open' ? 'Resolve' : 'View'}</button></td>
                  </tr>
                ))}</tbody>
              </table></div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E0E9E2] p-3 text-sm">
              <span>Page {list.data.pagination.page} of {list.data.pagination.totalPages} · {list.data.pagination.total} total</span>
              <div className="flex gap-2">
                <button className="admin-control" disabled={filters.page <= 1} onClick={() => set({ page: filters.page - 1 })}>Previous</button>
                <button className="admin-control" disabled={filters.page >= list.data.pagination.totalPages} onClick={() => set({ page: filters.page + 1 })}>Next</button>
              </div>
            </div>
          </div>
        )}
      {selected && <FeedbackDrawer key={selected.orderId} record={selected} close={() => setSelected(null)} />}
    </div>
  );
}
