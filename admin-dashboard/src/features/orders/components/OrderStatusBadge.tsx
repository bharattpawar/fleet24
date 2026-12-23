import React from 'react';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import type { OrderStatus, PaymentStatus, DeliveryStatus } from '@/types/orders';

interface OrderStatusBadgeProps {
  type: 'order' | 'payment' | 'delivery';
  status: OrderStatus | PaymentStatus | DeliveryStatus;
}

type Look = [label: string, tone: BadgeTone];

const PAYMENT: Record<PaymentStatus, Look> = {
  pending: ['PENDING', 'none'],
  captured: ['PAID', 'good'],
  failed: ['FAILED', 'bad'],
  refunded: ['REFUNDED', 'none'],
  partially_refunded: ['PARTIAL REFUND', 'wait'],
  cancelled: ['CANCELLED', 'none'],
  expired: ['EXPIRED', 'none'],
};

const DELIVERY: Record<DeliveryStatus, Look> = {
  unassigned: ['UNASSIGNED', 'wait'],
  assigned: ['ASSIGNED', 'info'],
  accepted: ['ASSIGNED', 'info'],
  at_restaurant: ['ASSIGNED', 'info'],
  picked_up: ['IN TRANSIT', 'info'],
  arrived_customer: ['IN TRANSIT', 'info'],
  completed: ['DELIVERED', 'good'],
  cancelled: ['CANCELLED', 'none'],
};

const ORDER: Record<OrderStatus, Look> = {
  pending_payment: ['PENDING PAYMENT', 'none'],
  placed: ['PLACED', 'wait'],
  confirmed: ['CONFIRMED', 'info'],
  preparing: ['IN KITCHEN', 'info'],
  ready_for_pickup: ['READY AT OUTLET', 'info'],
  out_for_delivery: ['OUT FOR DELIVERY', 'info'],
  delivered: ['DELIVERED', 'good'],
  cancelled: ['CANCELLED', 'bad'],
  rejected: ['REJECTED BY OUTLET', 'bad'],
  payment_conflict: ['PAYMENT CONFLICT', 'wait'],
};

const LOOKS: Record<OrderStatusBadgeProps['type'], { looks: Record<string, Look>; other: Look }> = {
  payment: { looks: PAYMENT, other: PAYMENT.pending },
  delivery: { looks: DELIVERY, other: DELIVERY.unassigned },
  order: { looks: ORDER, other: ORDER.pending_payment },
};

export const OrderStatusBadge: React.FC<OrderStatusBadgeProps> = ({ type, status }) => {
  const { looks, other } = LOOKS[type];
  const [label, tone] = looks[status] ?? other;
  return <Badge tone={tone}>{label}</Badge>;
};
