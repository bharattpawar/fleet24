import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Star } from 'lucide-react';
import { ISSUE_LABELS, feedbackApi, type FeedbackFilters, type FeedbackRecord } from '@/lib/api/feedback';
import { apiErrorMessage } from '@/lib/api/disbursements';
import { Badge } from '@/components/ui/Badge';
import { FormError, RecordDrawer } from '@/components/ui/Dialog';
import { Fields, FormRow, Section } from '@/components/ui/Fields';
import { EmptyNote, ErrorNote, LoadingNote, Pager } from '@/components/ui/ListTools';
import { ist, money, sentence } from '@/lib/format';

function Stars({ value }: { value: number | null }) {
  if (value === null) return <span className="text-[#5F6E66]">—</span>;
  return (
    <span className="inline-flex items-center gap-1 tabular-nums" role="img" aria-label={`${value} of 5 stars`}>
      <Star aria-hidden="true" className={`h-4 w-4 ${value <= 2 ? 'text-red-600' : value === 3 ? 'text-amber-500' : 'text-[#24533F]'}`} fill="currentColor" />
      {value}
    </span>
  );
}

const IssueBadge = ({ status, children }: { status: string; children?: string }) =>
  <Badge tone={status === 'open' ? 'bad' : 'good'}>{children ?? sentence(status)}</Badge>;

function SummaryCards() {
  const summary = useQuery({ queryKey: ['admin', 'feedback', 'summary'], queryFn: feedbackApi.summary, refetchInterval: 60000 });
  const s = summary.data;
  if (summary.isPending) return <div className="admin-panel"><LoadingNote>Loading ratings…</LoadingNote></div>;
  if (summary.isError || !s) return <div className="admin-panel"><ErrorNote onRetry={() => summary.refetch()}>Ratings did not load.</ErrorNote></div>;
  const fmt = (v: number | null) => (v === null ? '—' : v.toFixed(1));
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="admin-panel p-4"><p className="text-xs text-[#5F6E66]">Food rating ({s.periodDays} days)</p><p className="text-2xl font-bold">{fmt(s.averageFoodRating)} <span className="text-sm font-normal text-[#5F6E66]">/ 5</span></p></div>
        <div className="admin-panel p-4"><p className="text-xs text-[#5F6E66]">Delivery rating ({s.periodDays} days)</p><p className="text-2xl font-bold">{fmt(s.averageDeliveryRating)} <span className="text-sm font-normal text-[#5F6E66]">/ 5</span></p></div>
        <div className="admin-panel p-4"><p className="text-xs text-[#5F6E66]">Ratings received</p><p className="text-2xl font-bold">{s.ratings}</p></div>
        <div className={"admin-panel p-4"}><p className="text-xs text-[#5F6E66]">Open complaints</p><p className={`text-2xl font-bold ${s.openComplaints > 0 ? 'text-[#8A2318]' : ''}`}>{s.openComplaints}</p><p className="text-xs text-[#5F6E66]">{s.complaints} reported in {s.periodDays} days</p></div>
      </div>
      <div className="grid items-start gap-3 lg:grid-cols-2">
        <section className="admin-panel overflow-x-auto">
          <h2 className="px-4 py-3 text-sm font-bold">Lowest-rated kitchens</h2>
          {s.lowestRatedOutlets.length === 0 ? <p className="px-4 pb-4 text-sm text-[#5F6E66]">Kitchens appear here after {s.minRatingsForRanking} ratings.</p> : (
            <table className="admin-table-fit w-full text-left"><thead><tr><th>Kitchen</th><th>Food</th><th className="num">Ratings</th><th className="num">Complaints</th></tr></thead>
              <tbody>{s.lowestRatedOutlets.map((o) => (
                <tr key={o.outletId}><td>{o.restaurantName}<div className="text-xs text-[#5F6E66]">{o.outletName}</div></td><td><Stars value={o.avgFood} /></td><td className="num">{o.ratings}</td><td className="num">{o.issues}</td></tr>
              ))}</tbody></table>
          )}
        </section>
        <section className="admin-panel overflow-x-auto">
          <h2 className="px-4 py-3 text-sm font-bold">Lowest-rated riders</h2>
          {s.lowestRatedRiders.length === 0 ? <p className="px-4 pb-4 text-sm text-[#5F6E66]">Riders appear here after {s.minRatingsForRanking} delivery ratings.</p> : (
            <table className="admin-table-fit w-full text-left"><thead><tr><th>Rider</th><th>Delivery</th><th className="num">Ratings</th><th className="num">Complaints</th></tr></thead>
              <tbody>{s.lowestRatedRiders.map((r) => (
                <tr key={r.riderId}><td><Link className="underline" to={`/riders?record=${r.riderId}`}>{r.riderName || 'Rider'}</Link></td><td><Stars value={r.avgDelivery} /></td><td className="num">{r.ratings}</td><td className="num">{r.issues}</td></tr>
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
  const issue = current.issueType ? ISSUE_LABELS[current.issueType] ?? sentence(current.issueType) : null;
  return (
    <RecordDrawer title={issue ?? 'Rating'} badges={current.issueStatus && <IssueBadge status={current.issueStatus} />} subtitle={`Order #${current.orderNumber} · ${ist(current.createdAt)} IST`} close={close}
      toolbar={<Link className="admin-control" to={`/orders?search=${encodeURIComponent(current.orderNumber)}`}>Open order</Link>}>
      <Section title="What the customer said">
        <p className="text-sm">{current.comment || <span className="text-[#5F6E66]">No comment.</span>}</p>
        <div className="mt-2"><Fields fields={[
          ['Food', <Stars value={current.foodRating} />],
          ['Delivery', <Stars value={current.deliveryRating} />],
        ]} /></div>
      </Section>
      {current.issueStatus === 'open' && (
        <Section title="Resolve this complaint">
          <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); resolve.mutate(); }}>
            <FormRow label="What was done?" hint="The customer sees this. For a refund, cancel or refund the order from the order page first.">
              <textarea rows={3} className="admin-control w-full" required maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Called the customer, refunded ₹80 for the missing item" />
            </FormRow>
            <FormError>{error}</FormError>
            <button className="admin-primary" disabled={resolve.isPending || !note.trim()}>{resolve.isPending ? 'Saving…' : 'Mark resolved'}</button>
          </form>
        </Section>
      )}
      {(current.resolutionNote || current.resolvedAt) && (
        <Section title="How it was resolved">
          <Fields fields={[['Note', current.resolutionNote], ['Resolved (IST)', ist(current.resolvedAt)]]} />
        </Section>
      )}
      <Section title="Order">
        <Fields fields={[
          ['Customer', <>{current.customerName || '—'}{current.customerPhone && <> · <a className="underline" href={`tel:${current.customerPhone}`}>{current.customerPhone}</a></>}</>],
          ['Restaurant', `${current.restaurantName} · ${current.outletName}`],
          ['Rider', current.riderName],
          ['Order total', money(current.orderTotal, 'INR')],
        ]} />
      </Section>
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
    <div className="space-y-3">
      <SummaryCards />
      <div className="admin-panel flex flex-wrap items-end gap-3 p-3">
        <label className="grid gap-1 text-xs font-semibold">Show
          <select className="admin-control" value={filters.issue ?? ''} onChange={(e) => set({ issue: (e.target.value || undefined) as FeedbackFilters['issue'] })}>
            <option value="open">Open complaints</option>
            <option value="resolved">Resolved complaints</option>
            <option value="any">All complaints</option>
            <option value="none">Ratings without complaints</option>
            <option value="">Everything</option>
          </select>
        </label>
        <label className="grid gap-1 text-xs font-semibold">Rating
          <select className="admin-control" value={filters.maxRating ?? ''} onChange={(e) => set({ maxRating: e.target.value ? Number(e.target.value) : undefined })}>
            <option value="">Any rating</option>
            <option value="2">2 stars or lower</option>
            <option value="3">3 stars or lower</option>
          </select>
        </label>
      </div>
      {list.isPending ? <div className="admin-panel"><LoadingNote>Loading feedback…</LoadingNote></div>
        : list.isError ? <div className="admin-panel"><ErrorNote onRetry={() => list.refetch()}>Feedback did not load.</ErrorNote></div>
        : (
          <div className="admin-panel">
            {list.data.items.length === 0 ? (
              <EmptyNote title={filters.issue === 'open' && !filters.maxRating ? 'No open complaints' : 'Nothing matches these filters'} />
            ) : (
              <div className="overflow-x-auto"><table className="w-full text-left">
                <thead><tr>
                  <th>Order</th><th>Restaurant</th><th>Food</th><th>Delivery</th><th>Problem</th><th>Comment</th><th>When (IST)</th><th><span className="sr-only">Details</span></th>
                </tr></thead>
                <tbody>{list.data.items.map((r) => (
                  <tr key={r.orderId}>
                    <td className="font-semibold tabular-nums">#{r.orderNumber}</td>
                    <td>{r.restaurantName}{r.riderName && <div className="text-xs text-[#5F6E66]">Rider: {r.riderName}</div>}</td>
                    <td><Stars value={r.foodRating} /></td>
                    <td><Stars value={r.deliveryRating} /></td>
                    <td>{r.issueType ? <IssueBadge status={r.issueStatus ?? ''}>{`${ISSUE_LABELS[r.issueType] ?? sentence(r.issueType)}${r.issueStatus ? ` · ${r.issueStatus}` : ''}`}</IssueBadge> : '—'}</td>
                    <td className="max-w-[260px] truncate" title={r.comment ?? ''}>{r.comment ?? '—'}</td>
                    <td className="whitespace-nowrap">{ist(r.createdAt)}</td>
                    <td><button type="button" className="admin-control admin-small" aria-label={`${r.issueStatus === 'open' ? 'Resolve' : 'View'} order ${r.orderNumber}`} onClick={() => setSelected(r)}>{r.issueStatus === 'open' ? 'Resolve' : 'View'}</button></td>
                  </tr>
                ))}</tbody>
              </table></div>
            )}
            <Pager page={filters.page} totalPages={list.data.pagination.totalPages} count={`${list.data.pagination.total} in all`} onPage={(page) => set({ page })} />
          </div>
        )}
      {selected && <FeedbackDrawer key={selected.orderId} record={selected} close={() => setSelected(null)} />}
    </div>
  );
}
