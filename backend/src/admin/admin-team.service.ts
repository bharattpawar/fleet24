import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, desc, eq, sql } from 'drizzle-orm';
import { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { DRIZZLE_CONNECTION } from '../database/database.constants';
import * as schema from '../database/schema';

/** Who can use the admin dashboard, plus the audit trail of admin actions. */
@Injectable()
export class AdminTeamService {
  constructor(
    @Inject(DRIZZLE_CONNECTION)
    private readonly db: NodePgDatabase<typeof schema>,
  ) {}

  async listAdmins() {
    const rows = await this.db
      .select({
        userId: schema.users.id,
        fullName: schema.users.fullName,
        phone: schema.users.phone,
        email: schema.users.email,
        isActive: schema.users.isActive,
        adminSince: schema.userRoles.createdAt,
      })
      .from(schema.userRoles)
      .innerJoin(schema.users, eq(schema.users.id, schema.userRoles.userId))
      .where(eq(schema.userRoles.role, 'admin'))
      .orderBy(schema.userRoles.createdAt);
    return { admins: rows };
  }

  /**
   * Gives an existing account admin access. The person must have signed in once (customer app
   * or the admin login page) so the account exists. Access applies at their next sign-in or
   * within 15 minutes when their session refreshes.
   */
  async grantAdmin(actorUserId: string, input: { email?: string; phone?: string }) {
    const email = input.email?.trim().toLowerCase();
    const phone = normalizePhone(input.phone);
    if (!email && !phone) throw new BadRequestException('Enter an email address or a phone number.');

    const user = await this.db.query.users.findFirst({
      where: email ? sql`lower(${schema.users.email}) = ${email}` : eq(schema.users.phone, phone!),
    });
    if (!user) {
      throw new NotFoundException(
        'No account found. Ask the person to sign in once on the admin login page (or the customer app), then try again.',
      );
    }
    if (!user.isActive) throw new BadRequestException('This account is blocked. Unblock it first.');

    const inserted = await this.db
      .insert(schema.userRoles)
      .values({ userId: user.id, role: 'admin' })
      .onConflictDoNothing()
      .returning({ id: schema.userRoles.id });
    if (inserted.length === 0) throw new ConflictException('This person is already an admin.');

    await this.audit(actorUserId, 'admin_role_granted', user.id, { email: user.email, phone: user.phone });
    return { userId: user.id, fullName: user.fullName, email: user.email, phone: user.phone };
  }

  /** Removes admin access and signs the person out of every device. */
  async revokeAdmin(actorUserId: string, userId: string) {
    if (userId === actorUserId) throw new BadRequestException('You cannot remove your own admin access.');
    return this.db.transaction(async (tx) => {
      // Serialise concurrent removals so the last admin can never be removed.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('fleet24_admin_team'))`);
      const [{ count }] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(schema.userRoles)
        .where(eq(schema.userRoles.role, 'admin'));
      const removed = await tx
        .delete(schema.userRoles)
        .where(and(eq(schema.userRoles.userId, userId), eq(schema.userRoles.role, 'admin')))
        .returning({ id: schema.userRoles.id });
      if (removed.length === 0) throw new NotFoundException('This person is not an admin.');
      if (count <= 1) throw new BadRequestException('At least one admin must remain.');
      await tx
        .update(schema.userSessions)
        .set({ isRevoked: true })
        .where(eq(schema.userSessions.userId, userId));
      await tx.insert(schema.auditLogs).values({
        action: 'admin_role_revoked',
        entityType: 'user',
        entityId: userId,
        performedByUserId: actorUserId,
        details: {},
      });
      return { userId, revoked: true };
    });
  }

  async listAuditLogs(query: { page?: number; limit?: number; action?: string; entityType?: string; entityId?: string }) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 30));
    const a = schema.auditLogs;
    const conditions = [
      query.action ? eq(a.action, query.action) : undefined,
      query.entityType ? eq(a.entityType, query.entityType) : undefined,
      query.entityId ? eq(a.entityId, query.entityId) : undefined,
    ].filter(Boolean);
    const where = conditions.length ? and(...(conditions as any[])) : undefined;
    const [items, [{ total }], actions] = await Promise.all([
      this.db
        .select({
          id: a.id,
          action: a.action,
          entityType: a.entityType,
          entityId: a.entityId,
          details: a.details,
          createdAt: a.createdAt,
          performedByUserId: a.performedByUserId,
          performedByName: schema.users.fullName,
          performedByEmail: schema.users.email,
        })
        .from(a)
        .leftJoin(schema.users, eq(schema.users.id, a.performedByUserId))
        .where(where)
        .orderBy(desc(a.createdAt))
        .limit(limit)
        .offset((page - 1) * limit),
      this.db.select({ total: sql<number>`count(*)::int` }).from(a).where(where),
      this.db.selectDistinct({ action: a.action }).from(a).orderBy(a.action),
    ]);
    return {
      items,
      actions: actions.map((x) => x.action),
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    };
  }

  private async audit(actorUserId: string, action: string, entityId: string, details: Record<string, unknown>) {
    await this.db.insert(schema.auditLogs).values({
      action,
      entityType: 'user',
      entityId,
      performedByUserId: actorUserId,
      details,
    });
  }
}

/** Accepts "98765 43210", "+91 98765-43210" or "919876543210" and returns "+919876543210". */
export function normalizePhone(raw?: string): string | undefined {
  if (!raw?.trim()) return undefined;
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 12 && digits.startsWith('91')) return `+${digits}`;
  return raw.trim().startsWith('+') ? `+${digits}` : `+${digits}`;
}
