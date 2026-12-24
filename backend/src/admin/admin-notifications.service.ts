import { BadRequestException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { DRIZZLE_CONNECTION } from '../database/database.constants';
import * as schema from '../database/schema';
import { NotificationService } from '../riders/notification.service';
import type { AudienceQueryDto, SendNotificationDto } from './admin-notifications.controller';
import { normalizePhone } from './admin-team.service';

const PAGE_SIZE = 20;
/** A send that has not finished after this long was cut off, for example by a server restart. */
const STUCK_AFTER_MS = 15 * 60 * 1000;

/** Messages admins write themselves. Order updates are sent by the order code, not from here. */
@Injectable()
export class AdminNotificationsService {
  private readonly logger = new Logger(AdminNotificationsService.name);

  constructor(
    @Inject(DRIZZLE_CONNECTION) private readonly db: NodePgDatabase<typeof schema>,
    private readonly push: NotificationService,
  ) {}

  async outlets() {
    const o = schema.restaurantOutlets;
    return this.db
      .select({ id: o.id, name: o.name, restaurantName: schema.restaurants.name })
      .from(o)
      .innerJoin(schema.restaurants, eq(schema.restaurants.id, o.restaurantId))
      .where(eq(o.isActive, true))
      .orderBy(schema.restaurants.name, o.name);
  }

  async audience(query: AudienceQueryDto) {
    const person = await this.findPerson(query);
    const devices = await this.devices(query, person?.id);
    return {
      people: new Set(devices.map((d) => d.userId)).size,
      devices: devices.length,
      personName: person?.fullName ?? null,
    };
  }

  async send(adminUserId: string, dto: SendNotificationDto) {
    const forCustomers = dto.audience === 'customers';
    if (!forCustomers && dto.kind === 'offer') throw new BadRequestException('Offers can only go to customers.');
    if (!forCustomers && dto.link !== 'home') throw new BadRequestException('Only customers can be sent to a page.');
    if (dto.link === 'outlet') {
      const [outlet] = await this.db
        .select({ id: schema.restaurantOutlets.id })
        .from(schema.restaurantOutlets)
        .where(and(eq(schema.restaurantOutlets.id, dto.outletId!), eq(schema.restaurantOutlets.isActive, true)));
      if (!outlet) throw new BadRequestException('Choose a restaurant that is active.');
    }

    const person = await this.findPerson(dto);
    const devices = await this.devices(dto, person?.id);
    if (devices.length === 0) {
      throw new BadRequestException('Nobody here can get this: no phone has the app signed in with notifications allowed.');
    }

    const created = await this.db.transaction(async (tx) => {
      const rows = await tx
        .insert(schema.adminNotifications)
        .values({
          id: dto.id,
          audience: dto.audience,
          kind: dto.kind,
          targetUserId: person?.id ?? null,
          toOnePerson: Boolean(person),
          title: dto.title,
          body: dto.body,
          link: dto.link,
          linkOutletId: dto.link === 'outlet' ? dto.outletId : null,
          devices: devices.length,
          createdBy: adminUserId,
        })
        .onConflictDoNothing()
        .returning({ id: schema.adminNotifications.id });
      if (rows.length === 0) return false;
      await tx.insert(schema.auditLogs).values({
        action: 'notification_sent',
        entityType: 'notification',
        entityId: dto.id,
        performedByUserId: adminUserId,
        details: { audience: dto.audience, kind: dto.kind, onePerson: Boolean(person), title: dto.title, devices: devices.length },
      });
      return true;
    });

    // The admin does not wait for thousands of phones; the history shows the progress.
    if (created) void this.deliver(dto, devices.map((d) => d.token));
    return { id: dto.id, devices: devices.length, alreadySent: !created };
  }

  async history(page: number) {
    const n = schema.adminNotifications;
    const target = alias(schema.users, 'target');
    const [rows, [{ total }]] = await Promise.all([
      this.db
        .select({
          id: n.id, audience: n.audience, kind: n.kind, toOnePerson: n.toOnePerson, targetName: target.fullName,
          title: n.title, body: n.body, link: n.link, outletName: schema.restaurantOutlets.name,
          devices: n.devices, sent: n.sent, failed: n.failed, createdAt: n.createdAt, finishedAt: n.finishedAt,
          sentBy: schema.users.fullName,
        })
        .from(n)
        .leftJoin(schema.users, eq(schema.users.id, n.createdBy))
        .leftJoin(target, eq(target.id, n.targetUserId))
        .leftJoin(schema.restaurantOutlets, eq(schema.restaurantOutlets.id, n.linkOutletId))
        .orderBy(desc(n.createdAt))
        .limit(PAGE_SIZE)
        .offset((page - 1) * PAGE_SIZE),
      this.db.select({ total: sql<number>`count(*)::int` }).from(n),
    ]);
    return {
      items: rows.map(({ finishedAt, ...row }) => ({ ...row, status: statusOf(row, finishedAt) })),
      pagination: { page, total, totalPages: Math.max(1, Math.ceil(total / PAGE_SIZE)) },
    };
  }

  private async deliver(dto: SendNotificationDto, tokens: string[]) {
    const save = (values: Partial<typeof schema.adminNotifications.$inferInsert>) =>
      this.db.update(schema.adminNotifications).set(values).where(eq(schema.adminNotifications.id, dto.id));
    try {
      await this.push.broadcast(
        tokens,
        {
          title: dto.title,
          body: dto.body,
          data: { type: 'announcement', link: dto.link, ...(dto.link === 'outlet' ? { outletId: dto.outletId! } : {}) },
        },
        async (sent, failed) => { await save({ sent, failed }); },
      );
      await save({ finishedAt: new Date() });
    } catch (err) {
      this.logger.error(`Admin notification ${dto.id} stopped: ${err instanceof Error ? err.message : err}`);
    }
  }

  /** The one person a message is for, or nothing when it is for everyone. */
  private async findPerson(query: AudienceQueryDto) {
    if (query.phone === undefined) return undefined;
    const phone = normalizePhone(query.phone);
    const person = phone && (await this.db.query.users.findFirst({ where: eq(schema.users.phone, phone) }));
    if (!person) throw new NotFoundException('No account has this phone number.');
    return person;
  }

  private devices(query: AudienceQueryDto, userId?: string): Promise<{ token: string; userId: string }[]> {
    const u = schema.users;
    const only = userId ? eq(u.id, userId) : undefined;
    if (query.audience === 'riders') {
      const t = schema.riderDeviceTokens;
      return this.db
        .select({ token: t.token, userId: u.id })
        .from(t)
        .innerJoin(schema.riders, eq(schema.riders.id, t.riderId))
        .innerJoin(u, eq(u.id, schema.riders.userId))
        .where(and(eq(u.isActive, true), only));
    }
    const t = schema.userDeviceTokens;
    const o = schema.notificationOptOuts;
    return this.db
      .select({ token: t.token, userId: u.id })
      .from(t)
      .innerJoin(u, eq(u.id, t.userId))
      .leftJoin(o, eq(o.userId, u.id))
      .where(and(
        eq(u.isActive, true),
        eq(t.appRole, query.audience === 'customers' ? 'customer' : 'restaurant_staff'),
        query.kind === 'offer' ? isNull(o.userId) : undefined,
        only,
      ));
  }
}

export function statusOf(row: { sent: number; createdAt: Date }, finishedAt: Date | null, now = Date.now()) {
  if (finishedAt) return row.sent > 0 ? 'sent' : 'failed';
  return now - row.createdAt.getTime() > STUCK_AFTER_MS ? 'stopped' : 'sending';
}
