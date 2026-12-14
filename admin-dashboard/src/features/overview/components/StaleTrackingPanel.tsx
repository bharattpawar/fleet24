import React from 'react';
import { Link } from 'react-router-dom';
import { WifiOff } from 'lucide-react';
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
  if (isError) {
    return (
      <div role="alert" className="rounded-2xl border border-[#E3E7EC] bg-[#F5F6F8] p-4 text-xs text-slate-700">
        Could not check for silent riders.{' '}
        <button type="button" onClick={onRetry} className="font-bold underline">Try again</button>
      </div>
    );
  }
  if (!data || data.items.length === 0) return null;

  return (
    <section aria-label="Silent riders after pickup" className="rounded-3xl border border-[#9A431F]/40 bg-[#9A431F]/10 p-5">
      <div className="flex items-center gap-2">
        <WifiOff className="h-4 w-4 text-[#9A431F]" />
        <h2 className="text-xs font-bold text-[#171A21]">
          {data.items.length} picked-up {data.items.length === 1 ? 'delivery has' : 'deliveries have'} no live location
        </h2>
      </div>
      <p className="mt-1 text-[11px] text-slate-600">
        No location for over {data.thresholdMinutes} minutes. Call the rider or customer; the order is not reassigned or completed automatically.
      </p>
      <ul className="mt-3 space-y-2">
        {data.items.map((item) => (
          <li key={item.deliveryId} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E3E7EC] bg-white p-3 text-xs">
            <span className="font-bold">#{item.orderNumber}</span>
            <span>{STATUS_LABELS[item.deliveryStatus] ?? item.deliveryStatus}</span>
            <span>
              Last location: {item.lastLocationAt ? `${new Date(item.lastLocationAt).toLocaleTimeString()} (${item.minutesSilent} min ago)` : 'never received'}
            </span>
            <span>
              {item.riderName ?? 'Rider'}
              {item.riderPhone ? <> · <a className="underline" href={`tel:${item.riderPhone}`}>{item.riderPhone}</a></> : null}
            </span>
            <Link to="/dispatch" className="font-bold text-[#24533F] underline">Open dispatch →</Link>
          </li>
        ))}
      </ul>
    </section>
  );
};
