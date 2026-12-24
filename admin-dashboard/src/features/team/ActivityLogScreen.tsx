import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { teamApi } from '@/lib/api/team';
import { EmptyNote, ErrorNote, LoadingNote, Pager } from '@/components/ui/ListTools';
import { ist, sentence } from '@/lib/format';

/** `restaurant.approved` → `Restaurant approved`. */
const label = (value: string) => sentence(value.replaceAll('.', ' '));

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
    <div className="space-y-3">
      <div className="admin-panel flex flex-wrap items-end gap-3 p-3">
        <label className="grid gap-1 text-xs font-semibold">Action
          <select className="admin-control" value={action} onChange={(e) => { setAction(e.target.value); setPage(1); }}>
            <option value="">All actions</option>
            {logs.data?.actions.map((a) => <option key={a} value={a}>{label(a)}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-xs font-semibold">About
          <select className="admin-control" value={entityType} onChange={(e) => { setEntityType(e.target.value); setPage(1); }}>
            <option value="">Everything</option>
            {['order', 'refund', 'payment', 'rider', 'restaurant', 'outlet', 'customer', 'user', 'notification', 'financial_settings'].map((t) => <option key={t} value={t}>{label(t)}</option>)}
          </select>
        </label>
      </div>
      {logs.isPending ? <div className="admin-panel"><LoadingNote>Loading activity…</LoadingNote></div>
        : logs.isError ? <div className="admin-panel"><ErrorNote onRetry={() => logs.refetch()}>Activity did not load.</ErrorNote></div>
        : (
          <div className="admin-panel">
            {logs.data.items.length === 0 ? <EmptyNote title="No activity matches these filters">Choose another action or “Everything”.</EmptyNote> : (
              <div className="overflow-x-auto"><table className="w-full text-left">
                <thead><tr><th>When (IST)</th><th>Who</th><th>Action</th><th>About</th><th>Details</th></tr></thead>
                <tbody>{logs.data.items.map((l) => {
                  const to = entityLink(l.entityType, l.entityId);
                  return (
                    <tr key={l.id} className="align-top">
                      <td className="whitespace-nowrap">{ist(l.createdAt)}</td>
                      <td>{l.performedByName || l.performedByEmail || (l.performedByUserId ? 'Unknown user' : 'System')}</td>
                      <td className="font-semibold">{label(l.action)}</td>
                      <td>{label(l.entityType)}<div className="break-all text-xs text-[#5F6E66]">{to ? <Link className="underline" to={to}>{l.entityId}</Link> : l.entityId}</div></td>
                      <td className="max-w-[360px]">
                        {l.details && Object.keys(l.details).length > 0 ? (
                          <details><summary className="cursor-pointer text-[#24533F] underline">Show</summary>
                            <pre className="mt-1 whitespace-pre-wrap break-all text-xs">{JSON.stringify(l.details, null, 2)}</pre>
                          </details>
                        ) : '—'}
                      </td>
                    </tr>
                  );
                })}</tbody>
              </table></div>
            )}
            <Pager page={page} totalPages={logs.data.pagination.totalPages} count={`${logs.data.pagination.total} entries`} onPage={setPage} />
          </div>
        )}
    </div>
  );
}
