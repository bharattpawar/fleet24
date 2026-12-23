import React from 'react';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { sentence } from '@/lib/format';
import type { OrderStatus, PaymentStatus, DeliveryStatus } from '@/types/orders';

interface OrderStatusBadgeProps {
  type: 'order' | 'payment' | 'delivery';
  status: OrderStatus | PaymentStatus | DeliveryStatus;
}

type Look = [label: string, tone: BadgeTone];

const PAYMENT: Record<PaymentStatus, Look> = {
  pending: ['Pending', 'none'],
  captured: ['Paid', 'good'],
  failed: ['Failed', 'bad'],
  refunded: ['Refunded', 'none'],
  partially_refunded: ['Partial refund', 'wait'],
  cancelled: ['Cancelled', 'none'],
  expired: ['Expired', 'none'],
};

const DELIVERY: Record<DeliveryStatus, Look> = {
  unassigned: ['Unassigned', 'wait'],
  assigned: ['Assigned', 'info'],
  accepted: ['Assigned', 'info'],
  at_restaurant: ['Assigned', 'info'],
  picked_up: ['In transit', 'info'],
  arrived_customer: ['In transit', 'info'],
  completed: ['Delivered', 'good'],
  cancelled: ['Cancelled', 'none'],
};

const ORDER: Record<OrderStatus, Look> = {
  pending_payment: ['Pending payment', 'none'],
  placed: ['Placed', 'wait'],
  confirmed: ['Confirmed', 'info'],
  preparing: ['In kitchen', 'info'],
  ready_for_pickup: ['Ready at outlet', 'info'],
  out_for_delivery: ['Out for delivery', 'info'],
  delivered: ['Delivered', 'good'],
  cancelled: ['Cancelled', 'bad'],
  rejected: ['Rejected by outlet', 'bad'],
  payment_conflict: ['Payment conflict', 'wait'],
};

const LOOKS: Record<OrderStatusBadgeProps['type'], Record<string, Look>> = { payment: PAYMENT, delivery: DELIVERY, order: ORDER };

/** A status this list does not know is shown as the server names it, never as another status. */
export const OrderStatusBadge: React.FC<OrderStatusBadgeProps> = ({ type, status }) => {
  const [label, tone] = LOOKS[type][status] ?? [sentence(status), 'none'];
  return <Badge tone={tone}>{label}</Badge>;
};
