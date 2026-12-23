import React, { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ordersApi } from '@/lib/api/orders';
import type { ConflictFilterStatus } from '@/types/orders';
import { EmptyNote, ErrorNote, FilterTabs, LoadingNote, Pager, RefreshButton, SearchBox } from '@/components/ui/ListTools';
import { ist, money, sentence } from '@/lib/format';
import { ConflictStatusBadge } from './components/ConflictStatusBadge';
import { PaymentConflictDrawer } from './components/PaymentConflictDrawer';

const STATUS_TABS: Array<{ label: string; value: ConflictFilterStatus }> = [
  { label: 'All', value: 'all' },
  { label: 'Pending Review', value: 'pending_review' },
  { label: 'Refund pending', value: 'refund_pending' },
  { label: 'Refund failed', value: 'refund_failed' },
  { label: 'Refund completed', value: 'refund_completed' },
];

export const PaymentConflictsScreen: React.FC = () => {
  const [filterStatus, setFilterStatus] = useState<ConflictFilterStatus>('all');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [page, setPage] = useState<number>(1);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);

  const { data, isLoading, isError, refetch, isFetching, isPlaceholderData } = useQuery({
    placeholderData: keepPreviousData,
    queryKey: ['admin', 'payment-conflicts', { filterStatus, search: searchTerm, page }],
    queryFn: () =>
      ordersApi.listPaymentConflicts({
        filterStatus,
        search: searchTerm.trim() || undefined,
        page,
        limit: 15,
      }),
  });

  const totalCount = data?.metrics?.total ?? data?.total ?? 0;
  const items = data?.data || [];
  const pendingReviewCount = data?.metrics?.pendingReview ?? items.filter((i) => i.authoritativeStatus === 'pending_review').length;
  const refundPendingCount = data?.metrics?.refundPending ?? items.filter((i) => i.authoritativeStatus === 'refund_pending').length;
  const refundFailedCount = data?.metrics?.refundFailed ?? items.filter((i) => i.authoritativeStatus === 'refund_failed').length;
  const refundCompletedCount = data?.metrics?.refundCompleted ?? items.filter((i) => i.authoritativeStatus === 'refund_completed').length;

  const summary: [label: string, count: number][] = [
    ['Total Records', totalCount],
    ['To review', pendingReviewCount],
    ['Refunds in progress', refundPendingCount],
    ['Refunds failed', refundFailedCount],
    ['Refunds completed', refundCompletedCount],
  ];

  return (
    <div className="space-y-3">
      <h2 className="sr-only">Payment Conflict Queue</h2>
      <dl className="admin-panel grid grid-cols-2 gap-x-4 gap-y-3 px-4 py-3 sm:grid-cols-5">
        {summary.map(([label, count]) => (
          <div key={label}>
            <dt className="text-xs text-[#5F6E66]">{label}</dt>
            <dd className={`text-lg font-bold ${label === 'Refunds failed' && count > 0 ? 'text-[#8A2318]' : ''}`}>{data ? count : '—'}</dd>
          </div>
        ))}
      </dl>

      <div className="flex flex-wrap items-center gap-2">
        <FilterTabs label="Status" tabs={STATUS_TABS} value={filterStatus} onChange={(value) => { setFilterStatus(value); setPage(1); }} />
        <SearchBox label="Search conflicts" placeholder="Search order, customer, payment ID" value={searchTerm} onChange={(value) => { setSearchTerm(value); setPage(1); }} />
        <span className="ml-auto"><RefreshButton busy={isFetching} onClick={() => refetch()} /></span>
      </div>

      <div className="admin-panel overflow-hidden">
        {isError && !data ? <ErrorNote onRetry={() => refetch()}>Payment conflicts did not load.</ErrorNote>
          : isLoading ? <LoadingNote>Loading payment conflicts…</LoadingNote>
            : items.length === 0 ? (
              <EmptyNote title="No payment conflicts in this view">{filterStatus === 'all' && !searchTerm.trim() ? 'A conflict appears here when a customer pays for an order while another one is still active.' : 'Try another status or clear the search.'}</EmptyNote>
            ) : (
              <div className={`overflow-x-auto ${isPlaceholderData ? 'opacity-60' : ''}`} aria-busy={isPlaceholderData}>
                <table className="w-full text-left">
                  <thead>
                    <tr><th>Order</th><th>Customer</th><th>Restaurant</th><th className="num">Paid</th><th>Payment ID</th><th>Status</th><th><span className="sr-only">Action</span></th></tr>
                  </thead>
                  <tbody>
                    {items.map((row) => (
                      <tr key={row.orderId} className="cursor-pointer" onClick={() => setSelectedOrderId(row.orderId)}>
                        <td><div className="font-bold">#{row.orderNumber}</div><div className="text-xs text-[#5F6E66]">{ist(row.conflictDetails?.detectedAt || row.createdAt)}</div></td>
                        <td><div>{row.customer.name}</div><div className="text-xs text-[#5F6E66]">{row.customer.phone}</div></td>
                        <td><div>{row.restaurant.name}</div><div className="text-xs text-[#5F6E66]">{row.restaurant.outletName}</div></td>
                        <td className="num font-bold">{money(row.payment?.amount ?? row.totalPayable)}</td>
                        <td><div className="break-all">{row.payment?.providerPaymentId || '—'}</div>{row.payment?.provider && <div className="text-xs text-[#5F6E66]">{sentence(row.payment.provider)}</div>}</td>
                        <td><ConflictStatusBadge status={row.authoritativeStatus} /></td>
                        <td className="text-right"><button type="button" className="admin-control admin-small" onClick={(e) => { e.stopPropagation(); setSelectedOrderId(row.orderId); }}>Review</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
        {data && data.totalPages > 1 && <Pager page={page} totalPages={data.totalPages} count={`${data.total} conflicts`} onPage={setPage} />}
      </div>

      <PaymentConflictDrawer orderId={selectedOrderId} onClose={() => setSelectedOrderId(null)} onRefundApproved={() => refetch()} />
    </div>
  );
};
