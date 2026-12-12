import React from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Clock, ShieldAlert } from 'lucide-react';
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
      title: `${overview.deliveries.unassignedDeliveries} Unassigned Deliveries`,
      description: 'Active customer orders currently have no rider assigned. Dispatch matching required.',
    });
  }

  // Check awaiting rider assignment in orders
  if (overview.orders.awaitingRiderAssignment > 0 && overview.deliveries.unassignedDeliveries === 0) {
    alerts.push({
      id: 'awaiting_assignment',
      href: '/dispatch', action: 'Assign a rider',
      level: 'warning',
      title: `${overview.orders.awaitingRiderAssignment} Orders Awaiting Rider`,
      description: 'Orders are confirmed/preparing in kitchens without active rider offers.',
    });
  }

  // Check pending refunds
  if (overview.financials.pendingRefundAmount > 0) {
    alerts.push({
      id: 'pending_refunds',
      href: '/finance/refunds', action: 'Review refunds',
      level: 'warning',
      title: `₹ ${overview.financials.pendingRefundAmount.toFixed(2)} In Pending Refunds`,
      description: 'Customer refunds awaiting gateway reconciliation or banking gateway approval.',
    });
  }

  // Check pending rider verifications
  if (overview.riders.pendingVerification > 0) {
    alerts.push({
      id: 'pending_kyc',
      href: '/riders', action: 'Review riders',
      level: 'warning',
      title: `${overview.riders.pendingVerification} Rider KYC Applications Pending`,
      description: 'New delivery fleet partners awaiting driving license and vehicle document verification.',
    });
  }

  // Check suspended riders
  if (overview.riders.suspendedRiders > 0) {
    alerts.push({
      id: 'suspended_riders',
      href: '/riders', action: 'View fleet',
      level: 'warning',
      title: `${overview.riders.suspendedRiders} Suspended Riders in Fleet`,
      description: 'Rider accounts blocked from receiving dispatch assignment due to policy violations.',
    });
  }

  // Check expired assignment offers
  if (overview.deliveries.expiredOffers > 0) {
    alerts.push({
      id: 'expired_offers',
      href: '/dispatch', action: 'Review dispatch',
      level: 'warning',
      title: `${overview.deliveries.expiredOffers} Delivery Offers Expired Unaccepted`,
      description: 'Dispatched broadcast offers expired without rider acceptance during this period.',
    });
  }

  if (alerts.length === 0) {
    return null;
  }

  return (
    <section className="space-y-4 rounded-3xl border border-[#DCE7DE] bg-[#EDF4ED] p-5" aria-label="Operations needing attention">
      <div className="flex items-center gap-2">
        <ShieldAlert className="w-4 h-4 text-[#9A431F]" />
        <h2 className="text-xs font-bold  text-[#171A21]">
          Needs attention ({alerts.length})
        </h2>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {alerts.map((alert) => (
          <Link
            key={alert.id}
            to={alert.href}
            className={`p-4 rounded-xl border flex items-start gap-3 ${
              alert.level === 'urgent'
                ? 'bg-[#9A431F]/15 border-[#9A431F]/40 text-[#171A21]'
                : 'bg-[#F5F6F8] border-[#E3E7EC] text-[#171A21]'
            }`}
          >
            <div className="p-1.5 rounded-lg bg-[#F5F6F8] text-[#9A431F] shrink-0 mt-0.5">
              {alert.level === 'urgent' ? (
                <AlertTriangle className="w-4 h-4" />
              ) : (
                <Clock className="w-4 h-4" />
              )}
            </div>

            <div className="space-y-1">
              <h3 className="text-xs font-bold text-[#171A21]">{alert.title}</h3>
              <p className="text-[11px] text-slate-600 leading-relaxed">
                {alert.description}
              </p>
              <span className="inline-flex min-h-9 items-center text-xs font-bold text-[#24533F] underline underline-offset-4">{alert.action} →</span>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
};
