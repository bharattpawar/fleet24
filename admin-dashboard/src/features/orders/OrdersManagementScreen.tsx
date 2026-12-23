import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ordersApi } from '@/lib/api/orders';
import { VerticalBadge, VerticalFilter, verticalParam, type VerticalFilterValue } from '@/components/vertical/Vertical';
import { EmptyNote, ErrorNote, FilterTabs, LoadingNote, Pager, RefreshButton, SearchBox } from '@/components/ui/ListTools';
import { money } from '@/lib/format';
import { OrderStatusBadge } from './components/OrderStatusBadge';
import { OrderDetailDrawer } from './components/OrderDetailDrawer';

const STATUS_TABS = [
  { label: 'All Orders', value: 'all' },
  { label: 'In Kitchen', value: 'preparing' },
  { label: 'Ready for Pickup', value: 'ready_for_pickup' },
  { label: 'Out for Delivery', value: 'out_for_delivery' },
  { label: 'Delivered', value: 'delivered' },
  { label: 'Cancelled', value: 'cancelled' },
];

export const OrdersManagementScreen: React.FC = () => {
  const [params] = useSearchParams();
  const customerId = params.get('customerId') || undefined;
  const search = params.get('search') || '';
  return <OrdersList key={`${customerId ?? 'all'}:${search}`} customerId={customerId} initialSearch={search} />;
};

function OrdersList({ customerId, initialSearch = '' }: { customerId?: string; initialSearch?: string }) {
  const [selectedStatus, setSelectedStatus] = useState<string>('all');
  const [vertical, setVertical] = useState<VerticalFilterValue>('all');
  const [searchTerm, setSearchTerm] = useState<string>(initialSearch);
  const [page, setPage] = useState<number>(1);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);

  const { data, isLoading, isError, refetch, isFetching, isPlaceholderData } = useQuery({
    queryKey: ['admin', 'orders', { status: selectedStatus, vertical, search: searchTerm, page, customerId }],
    // Order statuses change every few minutes: keep the list current without manual refresh.
    refetchInterval: 20000,
    refetchOnWindowFocus: true,
    // The old rows stay, dimmed, while a new filter or page loads.
    placeholderData: keepPreviousData,
    queryFn: () =>
      ordersApi.listOrders({
        orderStatus: selectedStatus === 'all' ? undefined : selectedStatus,
        search: searchTerm.trim() || undefined,
        customerId,
        vertical: verticalParam(vertical),
        page,
        limit: 15,
      }),
  });
  const filtered = selectedStatus !== 'all' || vertical !== 'all' || Boolean(searchTerm.trim());

  return (
    <div className="space-y-3">
      <h2 className="sr-only">Global Order Management</h2>
      {customerId && <p className="text-sm">Showing orders for the selected customer · <Link className="underline" to={`/customers?record=${customerId}`}>Customer profile</Link> · <Link className="underline" to="/orders">All customers</Link></p>}
      <div className="flex flex-wrap items-center gap-2">
        <FilterTabs label="Order status" tabs={STATUS_TABS} value={selectedStatus} onChange={value => { setSelectedStatus(value); setPage(1); }} />
        <VerticalFilter value={vertical} onChange={value => { setVertical(value); setPage(1); }} />
        <SearchBox label="Search orders" placeholder="Search order #, customer, outlet..." value={searchTerm} onChange={value => { setSearchTerm(value); setPage(1); }} />
        <span className="ml-auto"><RefreshButton label="Refresh" busy={isFetching} onClick={() => refetch()} /></span>
      </div>

      <div className="admin-panel overflow-hidden">
        {isError && !data ? (
          <ErrorNote onRetry={() => refetch()}>Orders did not load. Check the connection.</ErrorNote>
        ) : isLoading ? (
          <LoadingNote>Loading orders…</LoadingNote>
        ) : !data?.data?.length ? (
          <EmptyNote title={filtered ? 'No orders match these filters' : 'No orders yet'}>
            {filtered ? 'Try another status or clear the search.' : 'New orders appear here on their own.'}
          </EmptyNote>
        ) : (
          <div className={`overflow-x-auto ${isPlaceholderData ? 'opacity-60' : ''}`} aria-busy={isPlaceholderData}>
            <table className="w-full text-left">
              <thead>
                <tr>
                  <th>Order</th><th>Customer</th><th>Outlet</th><th>Amount</th>
                  <th>Order status</th><th>Delivery</th><th>Placed (IST)</th><th><span className="sr-only">Action</span></th>
                </tr>
              </thead>
              <tbody>
                {data.data.map((ord: any) => {
                  const orderId = ord.orderId || ord.id;
                  const rider = ord.delivery?.rider?.name || ord.delivery?.riderName;
                  const placed = new Date(ord.createdAt);
                  return (
                    <tr key={orderId} onClick={() => setSelectedOrderId(orderId)} className="cursor-pointer">
                      <td>
                        <div className="font-bold whitespace-nowrap">#{ord.orderNumber}</div>
                        <VerticalBadge vertical={ord.vertical} />
                      </td>
                      <td>
                        <div className="font-semibold">{ord.customer?.fullName || ord.customer?.name || 'Name not given'}</div>
                        <div className="text-xs text-[#5F6E66]">{ord.customer?.phone}</div>
                      </td>
                      <td>
                        <div className="font-semibold">{ord.restaurant?.name}</div>
                        <div className="text-xs text-[#5F6E66]">{ord.restaurant?.outletName}</div>
                      </td>
                      <td>
                        <div className="font-bold">{money(ord.totalPayable)}</div>
                        {ord.payment && <OrderStatusBadge type="payment" status={ord.payment.status} />}
                      </td>
                      <td><OrderStatusBadge type="order" status={ord.orderStatus || ord.status} /></td>
                      <td>
                        {ord.delivery ? <OrderStatusBadge type="delivery" status={ord.delivery.status} /> : '—'}
                        {rider && <div className="mt-0.5 text-xs text-[#5F6E66]">{rider}</div>}
                      </td>
                      <td className="whitespace-nowrap">
                        <div>{placed.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' })}</div>
                        <div className="text-xs text-[#5F6E66]">{placed.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}</div>
                      </td>
                      <td className="text-right">
                        <button type="button" className="admin-control admin-small" aria-label={`Manage order ${ord.orderNumber}`} onClick={event => { event.stopPropagation(); setSelectedOrderId(orderId); }}>Manage</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {data && data.totalPages > 1 && <Pager page={page} totalPages={data.totalPages} count={`${data.total} orders`} onPage={setPage} />}
      </div>

      {selectedOrderId && <OrderDetailDrawer orderId={selectedOrderId} onClose={() => setSelectedOrderId(null)} />}
    </div>
  );
}
