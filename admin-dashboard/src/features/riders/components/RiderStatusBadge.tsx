import React from 'react';
import { CheckCircle2, XCircle, Clock } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import type { RiderVerificationStatus, RiderAvailabilityStatus } from '@/types/riders';

interface RiderStatusBadgeProps {
  type: 'verification' | 'availability' | 'suspension';
  status: RiderVerificationStatus | RiderAvailabilityStatus | boolean;
}

export const RiderStatusBadge: React.FC<RiderStatusBadgeProps> = ({ type, status }) => {
  if (type === 'suspension') {
    return status === true
      ? <Badge tone="bad"><XCircle size={12} aria-hidden="true" /> SUSPENDED</Badge>
      : <Badge tone="good"><CheckCircle2 size={12} aria-hidden="true" /> ACTIVE</Badge>;
  }

  if (type === 'verification') {
    if (status === 'approved') return <Badge tone="good"><CheckCircle2 size={12} aria-hidden="true" /> APPROVED</Badge>;
    if (status === 'rejected') return <Badge tone="bad"><XCircle size={12} aria-hidden="true" /> REJECTED</Badge>;
    return <Badge tone="wait"><Clock size={12} aria-hidden="true" /> PENDING KYC</Badge>;
  }

  if (status === 'available') return <Badge tone="good">AVAILABLE</Badge>;
  if (status === 'busy') return <Badge tone="info">ON DELIVERY</Badge>;
  return <Badge>OFFLINE</Badge>;
};
