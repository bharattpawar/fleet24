import React from 'react';
import { Link } from 'react-router-dom';
import { money } from '@/lib/format';
import type { OverviewMetricsResponse } from '@/types/dashboard';

interface CriticalAlertsProps {
  overview?: OverviewMetricsResponse;
}

export const CriticalAlerts: React.FC<CriticalAlertsProps> = ({ overview }) => {
  if (!overview) return null;

  const alerts: Array<{
    id: string;
    level: 'warning' | 'urgent';
    title: string;
    description: string;
    href: string;
    action: string;
  }> = [];

  // Check unassigned deliveries
  if (overview.deliveries.unassignedDeliveries > 0) {
    alerts.push({
      id: 'unassigned_deliveries',
      href: '/dispatch', action: 'Open dispatch',
      level: 'urgent',
      title: `${overview.deliveries.unassignedDeliveries} ${overview.deliveries.unassignedDeliveries === 1 ? 'delivery has' : 'deliveries have'} no rider`,
      description: 'Customers are waiting. Assign a rider.',
    });
  }

  // Check awaiting rider assignment in orders
  if (overview.orders.awaitingRiderAssignment > 0 && overview.deliveries.unassignedDeliveries === 0) {
    alerts.push({
      id: 'awaiting_assignment',
      href: '/dispatch', action: 'Assign a rider',
      level: 'warning',
      title: `${overview.orders.awaitingRiderAssignment} ${overview.orders.awaitingRiderAssignment === 1 ? 'order is' : 'orders are'} waiting for a rider`,
      description: 'The kitchen has accepted, but no rider is found yet.',
    });
  }

  // Check pending refunds
  if (overview.financials.pendingRefundAmount > 0) {
    alerts.push({
      id: 'pending_refunds',
      href: '/finance/refunds', action: 'Review refunds',
      level: 'warning',
      title: `${money(overview.financials.pendingRefundAmount)} in pending refunds`,
      description: 'Waiting for the payment gateway.',
    });
  }

  // Check pending rider verifications
  if (overview.riders.pendingVerification > 0) {
    alerts.push({
      id: 'pending_kyc',
      href: '/riders', action: 'Review riders',
      level: 'warning',
      title: `${overview.riders.pendingVerification} rider ${overview.riders.pendingVerification === 1 ? 'application' : 'applications'} to check`,
      description: 'Check the licence and vehicle details.',
    });
  }

  // Check expired assignment offers
  if (overview.deliveries.expiredOffers > 0) {
    alerts.push({
      id: 'expired_offers',
      href: '/dispatch', action: 'Review dispatch',
      level: 'warning',
      title: `${overview.deliveries.expiredOffers} delivery ${overview.deliveries.expiredOffers === 1 ? 'offer' : 'offers'} expired`,
      description: 'No rider accepted in time, in the selected period.',
    });
  }

  if (alerts.length === 0) {
    return null;
  }

  return (
    <section className="admin-panel overflow-hidden" aria-label="Operations needing attention">
      <h2 className="px-4 py-3 text-sm font-bold">Needs attention ({alerts.length})</h2>
      <ul className="divide-y divide-[#E0E9E2] border-t border-[#E0E9E2]">
        {alerts.map((alert) => (
          <li key={alert.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2 text-sm">
            <div>
              <span className={`font-semibold ${alert.level === 'urgent' ? 'text-[#8A2318]' : ''}`}>{alert.title}</span>
              <span className="block text-xs text-[#5F6E66]">{alert.description}</span>
            </div>
            <Link to={alert.href} className="admin-control admin-small">{alert.action}</Link>
          </li>
        ))}
      </ul>
    </section>
  );
};
