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
import { AdminFeedbackQueryDto, ResolveFeedbackDto, SubmitFeedbackDto } from './feedback.dto';

const MIN_REVIEWS_FOR_RANKING = 3;

@Injectable()
export class FeedbackService {
  constructor(
    @Inject(DRIZZLE_CONNECTION)
    private readonly db: NodePgDatabase<typeof schema>,
  ) {}

  /** Customer rates a delivered order once (food, delivery) and can report a problem. */
  async submit(customerId: string, orderId: string, dto: SubmitFeedbackDto) {
    const order = await this.db.query.orders.findFirst({
      where: and(eq(schema.orders.id, orderId), eq(schema.orders.customerId, customerId)),
    });
    if (!order) throw new NotFoundException('Order not found.');
    if (order.status !== 'delivered') {
      throw new BadRequestException('You can rate an order after it is delivered.');
    }

    const [delivery] = await this.db
      .select({ riderId: schema.deliveries.riderId })
      .from(schema.deliveries)
      .where(eq(schema.deliveries.orderId, orderId))
      .limit(1);

    const comment = dto.comment?.trim() || null;
    const [row] = await this.db
      .insert(schema.orderFeedback)
      .values({
        orderId,
        customerId,
        outletId: order.outletId,
        riderId: delivery?.riderId ?? null,
        foodRating: dto.foodRating,
        deliveryRating: delivery?.riderId ? dto.deliveryRating ?? null : null,
        comment,
        issueType: dto.issueType ?? null,
        issueStatus: dto.issueType ? 'open' : null,
      })
      .onConflictDoNothing({ target: schema.orderFeedback.orderId })
      .returning();

    if (!row) throw new ConflictException('You have already rated this order.');
    return this.toCustomerView(row);
  }

  async getForCustomer(customerId: string, orderId: string) {
    const [row] = await this.db
      .select()
      .from(schema.orderFeedback)
      .where(and(eq(schema.orderFeedback.orderId, orderId), eq(schema.orderFeedback.customerId, customerId)))
      .limit(1);
    return { feedback: row ? this.toCustomerView(row) : null };
  }

  private toCustomerView(row: typeof schema.orderFeedback.$inferSelect) {
    return {
      orderId: row.orderId,
      foodRating: row.foodRating,
      deliveryRating: row.deliveryRating,
      comment: row.comment,
      issueType: row.issueType,
      issueStatus: row.issueStatus,
      resolutionNote: row.resolutionNote,
      createdAt: row.createdAt,
    };
  }

  /** Admin list with filters, newest first, joined with order/restaurant/rider/customer names. */
  async adminList(query: AdminFeedbackQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const f = schema.orderFeedback;
    const conditions = [
      query.issue === 'open' ? eq(f.issueStatus, 'open') : undefined,
      query.issue === 'resolved' ? eq(f.issueStatus, 'resolved') : undefined,
      query.issue === 'any' ? sql`${f.issueType} is not null` : undefined,
      query.issue === 'none' ? sql`${f.issueType} is null` : undefined,
      query.maxRating
        ? sql`(${f.foodRating} <= ${query.maxRating} or ${f.deliveryRating} <= ${query.maxRating})`
        : undefined,
      query.outletId ? eq(f.outletId, query.outletId) : undefined,
      query.riderId ? eq(f.riderId, query.riderId) : undefined,
    ].filter(Boolean);
    const where = conditions.length ? and(...(conditions as any[])) : undefined;

    const [rows, [{ total }]] = await Promise.all([
      this.db
        .select({
          feedback: f,
          orderNumber: schema.orders.orderNumber,
          orderTotal: schema.orders.totalPayable,
          restaurantName: schema.restaurants.name,
          outletName: schema.restaurantOutlets.name,
          riderName: schema.riders.fullName,
          customerName: schema.users.fullName,
          customerPhone: schema.users.phone,
        })
        .from(f)
        .innerJoin(schema.orders, eq(schema.orders.id, f.orderId))
        .innerJoin(schema.restaurantOutlets, eq(schema.restaurantOutlets.id, f.outletId))
        .innerJoin(schema.restaurants, eq(schema.restaurants.id, schema.restaurantOutlets.restaurantId))
        .leftJoin(schema.riders, eq(schema.riders.id, f.riderId))
        .leftJoin(schema.users, eq(schema.users.id, f.customerId))
        .where(where)
        .orderBy(desc(f.createdAt))
        .limit(limit)
        .offset((page - 1) * limit),
      this.db.select({ total: sql<number>`count(*)::int` }).from(f).where(where),
    ]);

    return {
      items: rows.map((r) => ({
        ...r.feedback,
        orderNumber: r.orderNumber,
        orderTotal: r.orderTotal,
        restaurantName: r.restaurantName,
        outletName: r.outletName,
        riderName: r.riderName,
        customerName: r.customerName,
        customerPhone: r.customerPhone,
      })),
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    };
  }

  /**
   * Platform averages plus the lowest-rated restaurants and riders (min 3 ratings, last 30 days),
   * so the team sees where quality is slipping.
   */
  async adminSummary() {
    const f = schema.orderFeedback;
    const since = sql`now() - interval '30 days'`;
    const [overall] = await this.db
      .select({
        ratings: sql<number>`count(*)::int`,
        avgFood: sql<string | null>`round(avg(${f.foodRating}), 2)`,
        avgDelivery: sql<string | null>`round(avg(${f.deliveryRating}), 2)`,
        openIssues: sql<number>`count(*) filter (where ${f.issueStatus} = 'open')::int`,
        issues: sql<number>`count(*) filter (where ${f.issueType} is not null)::int`,
      })
      .from(f)
      .where(sql`${f.createdAt} >= ${since}`);

    const outlets = await this.db
      .select({
        outletId: f.outletId,
        restaurantName: schema.restaurants.name,
        outletName: schema.restaurantOutlets.name,
        ratings: sql<number>`count(*)::int`,
        avgFood: sql<string>`round(avg(${f.foodRating}), 2)`,
        issues: sql<number>`count(*) filter (where ${f.issueType} is not null)::int`,
      })
      .from(f)
      .innerJoin(schema.restaurantOutlets, eq(schema.restaurantOutlets.id, f.outletId))
      .innerJoin(schema.restaurants, eq(schema.restaurants.id, schema.restaurantOutlets.restaurantId))
      .where(sql`${f.createdAt} >= ${since}`)
      .groupBy(f.outletId, schema.restaurants.name, schema.restaurantOutlets.name)
      .having(sql`count(*) >= ${MIN_REVIEWS_FOR_RANKING}`)
      .orderBy(sql`avg(${f.foodRating}) asc`)
      .limit(10);

    const riders = await this.db
      .select({
        riderId: f.riderId,
        riderName: schema.riders.fullName,
        ratings: sql<number>`count(${f.deliveryRating})::int`,
        avgDelivery: sql<string>`round(avg(${f.deliveryRating}), 2)`,
        issues: sql<number>`count(*) filter (where ${f.issueType} in ('late_delivery', 'rider_behaviour'))::int`,
      })
      .from(f)
      .innerJoin(schema.riders, eq(schema.riders.id, f.riderId))
      .where(sql`${f.createdAt} >= ${since} and ${f.deliveryRating} is not null`)
      .groupBy(f.riderId, schema.riders.fullName)
      .having(sql`count(${f.deliveryRating}) >= ${MIN_REVIEWS_FOR_RANKING}`)
      .orderBy(sql`avg(${f.deliveryRating}) asc`)
      .limit(10);

    const toNum = (v: string | null) => (v === null || v === undefined ? null : Number(v));
    return {
      periodDays: 30,
      minRatingsForRanking: MIN_REVIEWS_FOR_RANKING,
      ratings: overall?.ratings ?? 0,
      averageFoodRating: toNum(overall?.avgFood ?? null),
      averageDeliveryRating: toNum(overall?.avgDelivery ?? null),
      complaints: overall?.issues ?? 0,
      openComplaints: overall?.openIssues ?? 0,
      lowestRatedOutlets: outlets.map((o) => ({ ...o, avgFood: Number(o.avgFood) })),
      lowestRatedRiders: riders.map((r) => ({ ...r, avgDelivery: Number(r.avgDelivery) })),
    };
  }

  /** Marks a complaint resolved, recording who resolved it and how. */
  async resolve(adminUserId: string, orderId: string, dto: ResolveFeedbackDto) {
    const note = dto.resolutionNote?.trim();
    if (!note) throw new BadRequestException('Write what was done to resolve the complaint.');
    const [row] = await this.db
      .update(schema.orderFeedback)
      .set({ issueStatus: 'resolved', resolutionNote: note, resolvedBy: adminUserId, resolvedAt: new Date() })
      .where(and(eq(schema.orderFeedback.orderId, orderId), eq(schema.orderFeedback.issueStatus, 'open')))
      .returning();
    if (!row) {
      const [existing] = await this.db
        .select({ issueStatus: schema.orderFeedback.issueStatus })
        .from(schema.orderFeedback)
        .where(eq(schema.orderFeedback.orderId, orderId))
        .limit(1);
      if (!existing) throw new NotFoundException('Feedback not found.');
      throw new ConflictException(
        existing.issueStatus === 'resolved' ? 'This complaint is already resolved.' : 'This feedback has no complaint to resolve.',
      );
    }
    await this.db.insert(schema.auditLogs).values({
      action: 'complaint_resolved',
      entityType: 'order',
      entityId: orderId,
      performedByUserId: adminUserId,
      details: { issueType: row.issueType, resolutionNote: note },
    });
    return row;
  }
}
