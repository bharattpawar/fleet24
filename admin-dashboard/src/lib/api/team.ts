import { apiClient } from './client';

export interface AdminMember {
  userId: string;
  fullName: string | null;
  phone: string | null;
  email: string | null;
  isActive: boolean;
  adminSince: string;
}

export interface AuditLogEntry {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  details: Record<string, unknown> | null;
  createdAt: string;
  performedByUserId: string | null;
  performedByName: string | null;
  performedByEmail: string | null;
}

export const teamApi = {
  list: async () => (await apiClient.get<{ admins: AdminMember[] }>('/admin/team')).data,
  grant: async (body: { email?: string; phone?: string }) => (await apiClient.post('/admin/team', body)).data,
  revoke: async (userId: string) => (await apiClient.delete(`/admin/team/${userId}`)).data,
  auditLogs: async (params: { page: number; action?: string; entityType?: string; entityId?: string }) =>
    (await apiClient.get<{ items: AuditLogEntry[]; actions: string[]; pagination: { page: number; total: number; totalPages: number } }>('/admin/audit-logs', { params })).data,
};
