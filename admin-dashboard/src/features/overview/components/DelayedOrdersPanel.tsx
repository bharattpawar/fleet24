import { Link } from 'react-router-dom';
import { Clock } from 'lucide-react';
import type { DelayedOrdersResponse } from '@/lib/api/dashboard';
import { ErrorNote } from '@/components/ui/ListTools';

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
      <div className="admin-panel"><ErrorNote onRetry={onRetry}>Could not check for delayed orders.</ErrorNote></div>
    );
  }
  if (!data) return null;
  if (data.items.length === 0) {
    return (
      <div className="admin-panel flex items-center gap-2 px-4 py-3 text-sm text-[#5F6E66]">
        <Clock className="h-4 w-4 text-[#24533F]" /> No delayed orders right now.
      </div>
    );
  }
  return (
    <section className="admin-panel overflow-hidden" aria-label="Delayed orders">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
        <h2 className="flex items-center gap-2 text-sm font-bold text-[#8A2318]">
          <Clock className="h-4 w-4" /> {data.total} delayed {data.total === 1 ? 'order needs' : 'orders need'} attention
        </h2>
        <span className="text-xs text-[#5F6E66]">Updates every 30 seconds</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left">
          <thead>
            <tr>
              <th scope="col">Order</th>
              <th scope="col">Restaurant</th>
              <th scope="col">Stuck at</th>
              <th scope="col" className="num">Late by</th>
              <th scope="col">Problem</th>
              <th scope="col"><span className="sr-only">Action</span></th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((o) => (
              <tr key={o.orderId}>
                <td className="font-semibold tabular-nums">#{o.orderNumber}</td>
                <td>
                  {o.restaurantName}
                  <div className="text-xs text-[#5F6E66]">
                    {o.outletName}
                    {o.outletPhone && <> · <a className="underline" href={`tel:${o.outletPhone}`}>{o.outletPhone}</a></>}
                  </div>
                </td>
                <td>{STATUS_LABEL[o.status] ?? o.status}<div className="text-xs text-[#5F6E66]">{o.minutesInStatus} min</div></td>
                <td className="num font-semibold text-[#8A2318]">{Math.max(1, o.minutesInStatus - o.thresholdMinutes)} min</td>
                <td>{o.reason}</td>
                <td className="whitespace-nowrap text-right">
                  <Link className="admin-control admin-small" to={`/orders?search=${encodeURIComponent(o.orderNumber)}`}>Open order</Link>
                  {o.status === 'ready_for_pickup' && (
                    <Link className="admin-control admin-small ml-2" to="/dispatch">Dispatch</Link>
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
