import { apiRequest } from './client';

export const FEEDBACK_ISSUES = [
  { value: 'missing_items', label: 'Items missing' },
  { value: 'wrong_items', label: 'Wrong items' },
  { value: 'food_quality', label: 'Food quality' },
  { value: 'late_delivery', label: 'Late delivery' },
  { value: 'rider_behaviour', label: 'Delivery partner behaviour' },
  { value: 'payment', label: 'Payment or refund' },
  { value: 'other', label: 'Something else' },
] as const;

export type FeedbackIssue = (typeof FEEDBACK_ISSUES)[number]['value'];

export interface OrderFeedback {
  orderId: string;
  foodRating: number;
  deliveryRating: number | null;
  comment: string | null;
  issueType: FeedbackIssue | null;
  issueStatus: 'open' | 'resolved' | null;
  resolutionNote: string | null;
  createdAt: string;
}

export async function getOrderFeedback(orderId: string): Promise<OrderFeedback | null> {
  const res = await apiRequest<{ feedback: OrderFeedback | null }>(`/orders/${encodeURIComponent(orderId)}/feedback`);
  return res?.feedback ?? null;
}

export function submitOrderFeedback(
  orderId: string,
  body: { foodRating: number; deliveryRating?: number; comment?: string; issueType?: FeedbackIssue },
): Promise<OrderFeedback> {
  return apiRequest<OrderFeedback>(`/orders/${encodeURIComponent(orderId)}/feedback`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}
