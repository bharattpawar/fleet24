import { apiClient } from './client';

export type Audience = 'customers' | 'riders' | 'restaurants';
export type NotificationKind = 'offer' | 'update';
export type NotificationLink = 'home' | 'grocery' | 'orders' | 'outlet';

export interface AudienceQuery {
  audience: Audience;
  kind: NotificationKind;
  /** Only this person instead of everyone. */
  phone?: string;
}

export interface NotificationInput extends AudienceQuery {
  id: string;
  title: string;
  body: string;
  link: NotificationLink;
  outletId?: string;
}

export interface SentNotification {
  id: string;
  audience: Audience;
  kind: NotificationKind;
  toOnePerson: boolean;
  targetName: string | null;
  title: string;
  body: string;
  link: NotificationLink;
  outletName: string | null;
  devices: number;
  sent: number;
  failed: number;
  createdAt: string;
  sentBy: string | null;
  status: 'sending' | 'sent' | 'failed' | 'stopped';
}

export const notificationsApi = {
  history: async (page: number) =>
    (await apiClient.get<{ items: SentNotification[]; pagination: { page: number; total: number; totalPages: number } }>('/admin/notifications', { params: { page } })).data,
  outlets: async () => (await apiClient.get<{ id: string; name: string; restaurantName: string }[]>('/admin/notifications/outlets')).data,
  audience: async (params: AudienceQuery) =>
    (await apiClient.get<{ people: number; devices: number; personName: string | null }>('/admin/notifications/audience', { params })).data,
  send: async (input: NotificationInput) => (await apiClient.post<{ id: string; devices: number }>('/admin/notifications', input)).data,
};
