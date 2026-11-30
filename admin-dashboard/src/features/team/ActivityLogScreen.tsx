import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { teamApi } from '@/lib/api/team';
import { ist } from '@/features/finance/TransactionsScreen';

const label = (value: string) => value.replaceAll('_', ' ');

function entityLink(type: string, id: string) {
  if (type === 'order') return `/orders?search=${encodeURIComponent(id)}`;
  if (type === 'rider') return `/riders?record=${id}`;
  if (type === 'restaurant') return `/restaurants?record=${id}`;
  return null;
}

/** Every recorded admin action (refunds, cancellations, approvals, access changes), newest first. */
export function ActivityLogScreen() {
  const [page, setPage] = useState(1);
  const [action, setAction] = useState('');
  const [entityType, setEntityType] = useState('');
  const logs = useQuery({
    queryKey: ['admin', 'audit-logs', page, action, entityType],
    queryFn: () => teamApi.auditLogs({ page, action: action || undefined, entityType: entityType || undefined }),
    refetchInterval: 60000,
  });

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      <div className="admin-panel flex flex-wrap items-end gap-3 p-4">
        <label className="grid gap-1 text-sm">Action
          <select className="admin-control" value={action} onChange={(e) => { setAction(e.target.value); setPage(1); }}>
            <option value="">All actions</option>
            {logs.data?.actions.map((a) => <option key={a} value={a}>{label(a)}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm">About
          <select className="admin-control" value={entityType} onChange={(e) => { setEntityType(e.target.value); setPage(1); }}>
            <option value="">Everything</option>
            {['order', 'refund', 'payment', 'rider', 'restaurant', 'outlet', 'customer', 'user', 'financial_settings'].map((t) => <option key={t} value={t}>{label(t)}</option>)}
          </select>
        </label>
      </div>
      {logs.isPending ? <p className="admin-panel p-4" role="status">Loading activity…</p>
        : logs.isError ? <p className="admin-panel p-4" role="alert">Could not load activity. <button className="admin-control" onClick={() => logs.refetch()}>Retry</button></p>
        : (
          <div className="admin-panel">
            {logs.data.items.length === 0 ? <p className="p-4 text-sm text-slate-600">No activity recorded for these filters.</p> : (
              <div className="overflow-x-auto"><table className="w-full text-left text-sm">
                <thead className="border-b border-[#E3E7EC] bg-[#F5F6F8]"><tr className="[&>th]:px-3 [&>th]:py-2"><th>When (IST)</th><th>Who</th><th>Action</th><th>About</th><th>Details</th></tr></thead>
                <tbody className="divide-y divide-[#E3E7EC]">{logs.data.items.map((l) => {
                  const to = entityLink(l.entityType, l.entityId);
                  return (
                    <tr key={l.id} className="align-top [&>td]:px-3 [&>td]:py-2">
                      <td className="whitespace-nowrap">{ist(l.createdAt)}</td>
                      <td>{l.performedByName || l.performedByEmail || (l.performedByUserId ? 'Unknown user' : 'System')}</td>
                      <td className="capitalize">{label(l.action)}</td>
                      <td>{label(l.entityType)}<div className="break-all text-xs text-slate-600">{to ? <Link className="underline" to={to}>{l.entityId}</Link> : l.entityId}</div></td>
                      <td className="max-w-[360px]">
                        {l.details && Object.keys(l.details).length > 0 ? (
                          <details><summary className="cursor-pointer text-[#24533F]">Show</summary>
                            <pre className="mt-1 whitespace-pre-wrap break-all text-xs">{JSON.stringify(l.details, null, 2)}</pre>
                          </details>
                        ) : '—'}
                      </td>
                    </tr>
                  );
                })}</tbody>
              </table></div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E3E7EC] p-3 text-sm">
              <span>Page {logs.data.pagination.page} of {logs.data.pagination.totalPages} · {logs.data.pagination.total} entries</span>
              <div className="flex gap-2">
                <button className="admin-control" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
                <button className="admin-control" disabled={page >= logs.data.pagination.totalPages} onClick={() => setPage(page + 1)}>Next</button>
              </div>
            </div>
          </div>
        )}
    </div>
  );
}
