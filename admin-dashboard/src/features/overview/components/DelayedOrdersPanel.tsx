import { Link } from 'react-router-dom';
import { Clock } from 'lucide-react';
import type { DelayedOrdersResponse } from '@/lib/api/dashboard';

interface Props {
  data?: DelayedOrdersResponse;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
}

const STATUS_LABEL: Record<string, string> = {
  placed: 'Waiting for restaurant',
  confirmed: 'Accepted',
  preparing: 'Preparing',
  ready_for_pickup: 'Ready for pickup',
  out_for_delivery: 'Out for delivery',
};

/** Live list of late orders, oldest first, so the admin can call the kitchen/rider or cancel. */
export function DelayedOrdersPanel({ data, isLoading, isError, onRetry }: Props) {
  if (isLoading) return null;
  if (isError) {
    return (
      <div className="admin-panel p-4 text-sm" role="alert">
        Could not check for delayed orders. <button className="admin-control" onClick={onRetry}>Retry</button>
      </div>
    );
  }
  if (!data) return null;
  if (data.items.length === 0) {
    return (
      <div className="admin-panel flex items-center gap-2 p-4 text-sm text-slate-600">
        <Clock className="h-4 w-4 text-[#24533F]" /> No delayed orders right now.
      </div>
    );
  }
  return (
    <section className="admin-panel border-l-4 border-l-red-600 p-4" aria-label="Delayed orders">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-bold text-red-700">
          <Clock className="h-4 w-4" /> {data.total} delayed {data.total === 1 ? 'order needs' : 'orders need'} attention
        </h2>
        <span className="text-xs text-slate-600">Updates every 30 seconds</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-[#E0E9E2] text-xs text-slate-600">
            <tr className="[&>th]:px-2 [&>th]:py-1">
              <th scope="col">Order</th>
              <th scope="col">Restaurant</th>
              <th scope="col">Stuck at</th>
              <th scope="col">Late by</th>
              <th scope="col">Problem</th>
              <th scope="col"><span className="sr-only">Action</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E0E9E2]">
            {data.items.map((o) => (
              <tr key={o.orderId} className="[&>td]:px-2 [&>td]:py-2">
                <td className="font-semibold tabular-nums">#{o.orderNumber}</td>
                <td>
                  {o.restaurantName}
                  <div className="text-xs text-slate-600">
                    {o.outletName}
                    {o.outletPhone && <> · <a className="underline" href={`tel:${o.outletPhone}`}>{o.outletPhone}</a></>}
                  </div>
                </td>
                <td>{STATUS_LABEL[o.status] ?? o.status}<div className="text-xs text-slate-600">{o.minutesInStatus} min</div></td>
                <td className="font-semibold text-red-700 tabular-nums">{Math.max(1, o.minutesInStatus - o.thresholdMinutes)} min</td>
                <td>{o.reason}</td>
                <td className="whitespace-nowrap">
                  <Link className="admin-control" to={`/orders?search=${encodeURIComponent(o.orderNumber)}`}>Open order</Link>
                  {o.status === 'ready_for_pickup' && (
                    <Link className="admin-control ml-2" to="/dispatch">Dispatch</Link>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
