import { apiClient } from './client';

export const ISSUE_LABELS: Record<string, string> = {
  missing_items: 'Items missing',
  wrong_items: 'Wrong items',
  food_quality: 'Food quality',
  late_delivery: 'Late delivery',
  rider_behaviour: 'Rider behaviour',
  payment: 'Payment or refund',
  other: 'Something else',
};

export interface FeedbackRecord {
  orderId: string;
  orderNumber: string;
  orderTotal: string;
  customerId: string;
  customerName: string | null;
  customerPhone: string | null;
  outletId: string;
  restaurantName: string;
  outletName: string;
  riderId: string | null;
  riderName: string | null;
  foodRating: number;
  deliveryRating: number | null;
  comment: string | null;
  issueType: string | null;
  issueStatus: 'open' | 'resolved' | null;
  resolutionNote: string | null;
  resolvedAt: string | null;
  createdAt: string;
}

export interface FeedbackSummary {
  periodDays: number;
  minRatingsForRanking: number;
  ratings: number;
  averageFoodRating: number | null;
  averageDeliveryRating: number | null;
  complaints: number;
  openComplaints: number;
  lowestRatedOutlets: Array<{ outletId: string; restaurantName: string; outletName: string; ratings: number; avgFood: number; issues: number }>;
  lowestRatedRiders: Array<{ riderId: string; riderName: string | null; ratings: number; avgDelivery: number; issues: number }>;
}

export interface FeedbackFilters {
  page: number;
  issue?: 'open' | 'resolved' | 'any' | 'none';
  maxRating?: number;
  outletId?: string;
  riderId?: string;
}

export const feedbackApi = {
  list: async (params: FeedbackFilters) =>
    (await apiClient.get<{ items: FeedbackRecord[]; pagination: { page: number; total: number; totalPages: number } }>('/admin/feedback', { params })).data,
  summary: async () => (await apiClient.get<FeedbackSummary>('/admin/feedback/summary')).data,
  resolve: async (orderId: string, resolutionNote: string) =>
    (await apiClient.patch<FeedbackRecord>(`/admin/feedback/${orderId}/resolve`, { resolutionNote })).data,
};
