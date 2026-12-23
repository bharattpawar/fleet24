import type { OverviewMetricsResponse } from '@/types/dashboard';
import { ErrorNote } from '@/components/ui/ListTools';

type Row = [label: string, value: number | undefined, watch?: boolean];

/** Counts of orders, riders and restaurants. A number that needs someone to look is shown in red when it is above 0. */
export function OperationalSnapshot({ data, isLoading, isError, onRetry }: {
  data?: OverviewMetricsResponse;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
}) {
  if (isError) return <div className="admin-panel"><ErrorNote onRetry={onRetry}>The counts did not load.</ErrorNote></div>;

  const { orders, riders, restaurants, deliveries } = data ?? {};
  const groups: { title: string; total: string; rows: Row[] }[] = [
    {
      title: 'Orders', total: orders ? `${orders.totalOrders} in period` : '',
      rows: [
        ['In the kitchen', orders?.processingOrders],
        ['Waiting for a rider', orders?.awaitingRiderAssignment, true],
        ['Delivered', orders?.completedOrders],
        ['Cancelled by customer', orders?.cancelledOrders],
        ['Rejected by kitchen', orders?.rejectedOrders],
      ],
    },
    {
      title: 'Riders', total: riders ? `${riders.totalRiders} registered` : '',
      rows: [
        ['Available', riders?.availableRiders],
        ['On a delivery', riders?.busyRiders],
        ['Offline', riders?.offlineRiders],
        ['KYC to check', riders?.pendingVerification, true],
        ['Suspended', riders?.suspendedRiders],
      ],
    },
    {
      title: 'Restaurants', total: restaurants ? `${restaurants.totalRestaurants} registered` : '',
      rows: [
        ['Active', restaurants?.activeRestaurants],
        ['Not active', restaurants?.inactiveRestaurants],
        ['Outlets', restaurants?.totalOutlets],
        ['Outlets accepting orders', restaurants?.acceptingOrdersOutlets],
        ['Deliveries on the way', deliveries?.activeDeliveries],
      ],
    },
  ];

  return (
    <section aria-label="Orders, riders and restaurants" className="grid gap-3 md:grid-cols-3">
      {groups.map((group) => (
        <div key={group.title} className="admin-panel p-4">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-sm font-bold">{group.title}</h2>
            <span className="text-xs text-[#5F6E66]">{group.total}</span>
          </div>
          <dl className="mt-2 divide-y divide-[#E0E9E2] text-sm">
            {group.rows.map(([label, value, watch]) => (
              <div key={label} className="flex justify-between gap-2 py-1.5">
                <dt className="text-[#5F6E66]">{label}</dt>
                <dd className={`font-semibold ${watch && value ? 'text-[#8A2318]' : ''}`}>{isLoading ? '…' : value ?? '—'}</dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </section>
  );
}
