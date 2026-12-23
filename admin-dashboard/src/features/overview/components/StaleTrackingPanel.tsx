import React from 'react';
import { Link } from 'react-router-dom';
import { WifiOff } from 'lucide-react';
import { ErrorNote } from '@/components/ui/ListTools';
import { sentence } from '@/lib/format';
import type { StaleTrackingResponse } from '@/types/staleTracking';

interface StaleTrackingPanelProps {
  data?: StaleTrackingResponse;
  isError?: boolean;
  onRetry?: () => void;
}

const STATUS_LABELS: Record<string, string> = {
  picked_up: 'Picked up, on the way',
  arrived_customer: 'At the customer',
};

/**
 * Support alert: a rider is holding food but tracking has gone quiet. Nothing is reassigned or
 * completed automatically after pickup, so a person has to call and resolve it.
 */
export const StaleTrackingPanel: React.FC<StaleTrackingPanelProps> = ({ data, isError, onRetry }) => {
  if (isError) return <div className="admin-panel"><ErrorNote onRetry={onRetry}>Could not check for silent riders.</ErrorNote></div>;
  if (!data || data.items.length === 0) return null;

  return (
    <section aria-label="Silent riders after pickup" className="admin-panel overflow-hidden">
      <div className="px-4 py-3">
        <h2 className="flex items-center gap-2 text-sm font-bold text-[#8A2318]">
          <WifiOff className="h-4 w-4" aria-hidden="true" />
          {data.items.length} picked-up {data.items.length === 1 ? 'delivery has' : 'deliveries have'} no live location
        </h2>
        <p className="mt-0.5 text-xs text-[#5F6E66]">
          No location for over {data.thresholdMinutes} minutes. Call the rider or customer; the order is not reassigned or completed automatically.
        </p>
      </div>
      <ul className="divide-y divide-[#E0E9E2] border-t border-[#E0E9E2]">
        {data.items.map((item) => (
          <li key={item.deliveryId} className="flex flex-wrap items-center gap-x-6 gap-y-1 px-4 py-2 text-sm">
            <span className="font-bold">#{item.orderNumber}</span>
            <span>{STATUS_LABELS[item.deliveryStatus] ?? sentence(item.deliveryStatus)}</span>
            <span>
              Last location: {item.lastLocationAt ? `${new Date(item.lastLocationAt).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' })} IST (${item.minutesSilent} min ago)` : 'never received'}
            </span>
            <span>
              {item.riderName ?? 'Rider'}
              {item.riderPhone ? <> · <a className="underline" href={`tel:${item.riderPhone}`}>{item.riderPhone}</a></> : null}
            </span>
            <Link to="/dispatch" className="admin-control admin-small ml-auto">Open dispatch</Link>
          </li>
        ))}
      </ul>
    </section>
  );
};
