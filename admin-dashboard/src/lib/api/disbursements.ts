import { apiClient } from './client';

interface Page<T> {
  items: T[];
  pagination: { page: number; total: number; totalPages: number };
}

interface Filters {
  page: number;
  status?: string;
  from?: string;
  to?: string;
}

interface Disbursement {
  id: string;
  currency: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  approvedAt: string | null;
  providerTransferId: string | null;
  failureReason: string | null;
}

export interface Settlement extends Disbursement {
  restaurantId: string;
  restaurantName: string;
  periodStart: string;
  periodEnd: string;
  grossOrderAmount: string;
  commissionAmount: string;
  taxAmount: string;
  refundDeductions: string;
  netPayableAmount: string;
  settlementReference: string | null;
  settledAt: string | null;
}

export interface Payout extends Disbursement {
  riderId: string;
  riderName: string | null;
  amount: string;
  requestedAt: string;
  rejectedAt: string | null;
  rejectionReason: string | null;
  processedAt: string | null;
}

interface Balance {
  currency: string;
  availableBalance: string;
  totalEarned: string;
  totalWithdrawn: string;
  reservedPending: string;
}

interface Earning {
  id: string;
  orderId: string | null;
  entryType: string;
  amount: string;
  currency: string;
  createdAt: string;
}

const finance = '/admin/finance';

export const disbursementsApi = {
  settlements: async (params: Filters & { restaurantId?: string }) =>
    (await apiClient.get<Page<Settlement>>(`${finance}/restaurants/settlements`, { params })).data,
  payouts: async (params: Filters & { riderId?: string }) =>
    (await apiClient.get<Page<Payout>>(`${finance}/riders/payouts`, { params })).data,
  balance: async (riderId: string) =>
    (await apiClient.get<Balance>(`${finance}/riders/${riderId}/earnings-summary`)).data,
  earnings: async (riderId: string, page: number) =>
    (await apiClient.get<Page<Earning>>(`${finance}/riders/earnings`, { params: { riderId, page } })).data,

  approvePayout: async (payoutId: string) =>
    (await apiClient.post<Payout>(`${finance}/riders/payouts/${payoutId}/approve`)).data,
  rejectPayout: async (payoutId: string, rejectionReason: string) =>
    (await apiClient.post<Payout>(`${finance}/riders/payouts/${payoutId}/reject`, { rejectionReason })).data,
  /** Without manualReference the payout provider transfers the money; with it, records a payment already made. */
  processPayout: async (payoutId: string, manualReference?: string) =>
    (await apiClient.post<Payout>(`${finance}/riders/payouts/${payoutId}/process`, manualReference ? { manualReference } : {})).data,

  generateSettlement: async (body: { restaurantId: string; periodStart: string; periodEnd: string }) =>
    (await apiClient.post<Settlement>(`${finance}/restaurants/settlements/generate`, body)).data,
  approveSettlement: async (settlementId: string) =>
    (await apiClient.post<Settlement>(`${finance}/restaurants/settlements/${settlementId}/approve`)).data,
  processSettlement: async (settlementId: string, manualReference?: string) =>
    (await apiClient.post<Settlement>(`${finance}/restaurants/settlements/${settlementId}/process`, manualReference ? { manualReference } : {})).data,
};

/** Readable message from an API error. */
export function apiErrorMessage(error: unknown): string {
  const anyError = error as { response?: { data?: { message?: unknown; error?: { message?: unknown } } }; message?: string };
  const message = anyError?.response?.data?.message ?? anyError?.response?.data?.error?.message;
  if (Array.isArray(message)) return message.join(', ');
  if (typeof message === 'string') return message;
  return anyError?.message || 'Something went wrong. Please try again.';
}
