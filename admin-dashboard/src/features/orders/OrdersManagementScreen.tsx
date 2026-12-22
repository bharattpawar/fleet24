import { Link, useSearchParams } from 'react-router-dom';
import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ordersApi } from '@/lib/api/orders';
import { OrderStatusBadge } from './components/OrderStatusBadge';
import { VerticalBadge, VerticalFilter, verticalParam, type VerticalFilterValue } from '@/components/vertical/Vertical';
import { OrderDetailDrawer } from './components/OrderDetailDrawer';
import { 
  ShoppingBag, 
  Search, 
  RefreshCw, 
  ChevronRight, 
  Store, 
  User, 
  AlertCircle 
} from 'lucide-react';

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

  const { data, isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: ['admin', 'orders', { status: selectedStatus, vertical, search: searchTerm, page, customerId }],
    // Order statuses change every few minutes: keep the list current without manual refresh.
    refetchInterval: 20000,
    refetchOnWindowFocus: true,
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

  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 2,
    }).format(val);
  };

  const statusTabs = [
    { label: 'All Orders', value: 'all' },
    { label: 'In Kitchen', value: 'preparing' },
    { label: 'Ready for Pickup', value: 'ready_for_pickup' },
    { label: 'Out for Delivery', value: 'out_for_delivery' },
    { label: 'Delivered', value: 'delivered' },
    { label: 'Cancelled', value: 'cancelled' },
  ];

  return (
    <div className="max-w-7xl mx-auto space-y-4 pb-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-3 border-b border-[#E0E9E2]">
        <div>
          <h2 className="sr-only">
            Global Order Management
          </h2>
        </div>

        <button
          onClick={() => refetch()}
          disabled={isFetching}
          className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#EAF2EC] border border-[#24533F] text-xs font-medium text-[#24533F] hover:bg-[#EAF2EC] transition-colors disabled:opacity-50 cursor-pointer self-start md:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`} />
          <span>Refresh Orders</span>
        </button>
      </div>

      {customerId && <p className="text-sm">Showing orders for the selected customer · <Link className="underline" to={`/customers?record=${customerId}`}>Customer profile</Link> · <Link className="underline" to="/orders">All customers</Link></p>}
      {/* Filter Tabs & Search Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <VerticalFilter value={vertical} onChange={(v) => { setVertical(v); setPage(1); }} />
        {/* Status Tabs */}
        <div className="flex flex-wrap items-center bg-[#FFFFFF] border border-[#E0E9E2] rounded-lg p-1">
          {statusTabs.map((tab) => (
            <button
              key={tab.value}
              onClick={() => {
                setSelectedStatus(tab.value);
                setPage(1);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-all cursor-pointer ${
                selectedStatus === tab.value
                  ? 'bg-[#24533F] text-white shadow-sm font-semibold'
                  : 'text-slate-600 hover:text-[#17211B] hover:bg-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Search Input */}
        <div className="relative w-full lg:w-72">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-600" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setPage(1);
            }}
            placeholder="Search order #, customer, outlet..."
            className="w-full bg-[#FFFFFF] border border-[#E0E9E2] rounded-lg pl-9 pr-3 py-1.5 text-xs text-[#17211B] placeholder-slate-600 focus:outline-none focus:border-[#24533F]"
          />
        </div>
      </div>

      {/* Orders Directory Table */}
      {isError ? (
        <div className="p-8 rounded-xl bg-[#9A431F]/10 border border-[#9A431F]/30 text-center space-y-3">
          <AlertCircle className="w-8 h-8 text-[#9A431F] mx-auto" />
          <p className="text-sm font-semibold text-[#17211B]">
            Failed to retrieve orders directory from backend.
          </p>
          <button
            onClick={() => refetch()}
            className="px-4 py-1.5 rounded-lg bg-[#24533F] text-white text-xs font-bold hover:bg-[#24533F]/80 transition-colors cursor-pointer"
          >
            Retry Query
          </button>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[#E0E9E2] bg-[#FFFFFF]">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F5F8F5] border-b border-[#E0E9E2] text-[10px] tabular-nums  text-slate-600">
              <tr>
                <th className="px-5 py-3.5">Order Ref</th>
                <th className="px-5 py-3.5">Customer</th>
                <th className="px-5 py-3.5">Outlet / Shop</th>
                <th className="px-5 py-3.5">Amount</th>
                <th className="px-5 py-3.5">Payment</th>
                <th className="px-5 py-3.5">Lifecycle Status</th>
                <th className="px-5 py-3.5">Delivery Status</th>
                <th className="px-5 py-3.5">Placed (IST)</th>
                <th className="px-5 py-3.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E0E9E2]">
              {isLoading ? (
                <tr>
                  <td colSpan={9} className="px-5 py-12 text-center">
                    <span className="text-xs tabular-nums text-slate-600 animate-pulse">
                      Querying platform orders...
                    </span>
                  </td>
                </tr>
              ) : !data?.data || data.data.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-5 py-12 text-center text-slate-600">
                    <ShoppingBag className="w-6 h-6 text-slate-600 mx-auto mb-2" />
                    <span>No customer orders found matching this filter.</span>
                  </td>
                </tr>
              ) : (
                data.data.map((ord: any) => {
                  const placedTime = new Date(ord.createdAt);
                  const timeStr = placedTime.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' });
                  const dateStr = placedTime.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' });

                  const orderId = ord.orderId || ord.id;
                  const orderStatus = ord.orderStatus || ord.status;
                  const customerName = ord.customer?.fullName || ord.customer?.name || 'Customer';
                  const customerPhone = ord.customer?.phone || 'N/A';
                  const restaurantName = ord.restaurant?.name || (ord.vertical === 'grocery' ? 'Grocery shop' : 'Restaurant');
                  const outletName = ord.restaurant?.outletName || 'Main Outlet';

                  return (
                    <tr
                      key={orderId}
                      onClick={() => setSelectedOrderId(orderId)}
                      className="hover:bg-slate-50 transition-colors cursor-pointer group"
                    >
                      <td className="px-5 py-3.5 space-y-0.5">
                        <div className="font-bold text-[#17211B] group-hover:text-[#24533F] transition-colors tabular-nums">
                          #{ord.orderNumber}
                        </div>
                        <VerticalBadge vertical={ord.vertical} />
                        <div className="text-[10px] text-slate-600 tabular-nums">
                          {ord.itemCount || 1} items
                        </div>
                      </td>

                      <td className="px-5 py-3.5 space-y-0.5">
                        <div className="font-semibold text-[#17211B] flex items-center gap-1">
                          <User className="w-3 h-3 text-[#24533F]" />
                          <span>{customerName}</span>
                        </div>
                        <div className="text-[10px] tabular-nums text-slate-600">
                          {customerPhone}
                        </div>
                      </td>

                      <td className="px-5 py-3.5 space-y-0.5">
                        <div className="font-semibold text-[#17211B] flex items-center gap-1">
                          <Store className="w-3 h-3 text-[#24533F]" />
                          <span>{restaurantName}</span>
                        </div>
                        <div className="text-[10px] text-slate-600">
                          {outletName}
                        </div>
                      </td>

                      <td className="px-5 py-3.5 tabular-nums text-[11px] font-bold text-[#24533F]">
                        {formatCurrency(ord.totalPayable)}
                      </td>

                      <td className="px-5 py-3.5">
                        {ord.payment ? (
                          <OrderStatusBadge type="payment" status={ord.payment.status} />
                        ) : (
                          <span className="text-[10px] tabular-nums text-slate-600">PENDING</span>
                        )}
                      </td>

                      <td className="px-5 py-3.5">
                        <OrderStatusBadge type="order" status={orderStatus} />
                      </td>

                      <td className="px-5 py-3.5">
                        {ord.delivery ? (
                          <OrderStatusBadge type="delivery" status={ord.delivery.status} />
                        ) : (
                          <span className="text-[10px] tabular-nums text-amber-700">UNASSIGNED</span>
                        )}
                      </td>

                      <td className="px-5 py-3.5 tabular-nums text-[11px] text-slate-600">
                        <div>{timeStr}</div>
                        <div className="text-[10px] text-slate-600">{dateStr}</div>
                      </td>

                      <td className="px-5 py-3.5 text-right">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedOrderId(orderId);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#EAF2EC] hover:bg-[#24533F] text-[11px] font-semibold text-[#24533F] border border-[#24533F] transition-colors cursor-pointer"
                        >
                          <span>Manage</span>
                          <ChevronRight className="w-3 h-3" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>

          {/* Pagination Controls */}
          {data && data.totalPages > 1 && (
            <div className="p-4 bg-[#F5F8F5] border-t border-[#E0E9E2] flex items-center justify-between text-xs text-slate-600">
              <span>
                Page {data.page} of {data.totalPages} ({data.total} total orders)
              </span>
              <div className="flex items-center gap-2">
                <button
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="px-3 py-1 rounded bg-[#F5F8F5] border border-[#E0E9E2] disabled:opacity-30 cursor-pointer"
                >
                  Previous
                </button>
                <button
                  disabled={page >= data.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  className="px-3 py-1 rounded bg-[#F5F8F5] border border-[#E0E9E2] disabled:opacity-30 cursor-pointer"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Order Detail & Actions Drawer */}
      {selectedOrderId && (
        <OrderDetailDrawer
          orderId={selectedOrderId}
          onClose={() => setSelectedOrderId(null)}
        />
      )}
    </div>
  );
};

