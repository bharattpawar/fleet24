import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { and, desc, eq } from 'drizzle-orm';
import { DRIZZLE_CONNECTION } from '../database/database.constants';
import * as schema from '../database/schema';
import { CreateAddressDto, UpdateAddressDto } from './dto/address.dto';
import { isUsableLocation, withLocationStatus } from './address-location.util';
import { ServiceZonesService } from '../service-zones/service-zones.service';

@Injectable()
export class UsersService {
  constructor(
    @Inject(DRIZZLE_CONNECTION)
    private readonly db: NodePgDatabase<typeof schema>,
    private readonly serviceZones: ServiceZonesService,
  ) {}

  /** Adds needsLocationConfirmation, isServiceable and the containing zone name. */
  private async decorate<T extends { latitude: unknown; longitude: unknown }>(address: T) {
    const withStatus = withLocationStatus(address);
    if (withStatus.needsLocationConfirmation) {
      return { ...withStatus, isServiceable: false, serviceZoneName: null as string | null };
    }
    const { enforced, zone } = await this.serviceZones.locate(address.latitude, address.longitude);
    return { ...withStatus, isServiceable: !enforced || zone !== null, serviceZoneName: zone?.name ?? null };
  }

  async getNotificationSettings(userId: string) {
    const [row] = await this.db.select().from(schema.notificationOptOuts).where(eq(schema.notificationOptOuts.userId, userId));
    return { offers: !row };
  }

  async updateNotificationSettings(userId: string, offers: boolean) {
    if (offers) await this.db.delete(schema.notificationOptOuts).where(eq(schema.notificationOptOuts.userId, userId));
    else await this.db.insert(schema.notificationOptOuts).values({ userId }).onConflictDoNothing();
    return { offers };
  }

  async getAddresses(userId: string) {
    const rows = await this.db.query.customerAddresses.findMany({
      where: eq(schema.customerAddresses.userId, userId),
      orderBy: [desc(schema.customerAddresses.isDefault), desc(schema.customerAddresses.createdAt)],
    });
    return Promise.all(rows.map((row) => this.decorate(row)));
  }

  /**
   * Runs an address change as one transaction holding the customer's row lock (the same lock cart
   * and order creation take). Changing the default is "clear the old default, then set the new
   * one": without the lock two overlapping requests leave two defaults, and without the
   * transaction a failure in the second step leaves the customer with no default at all.
   * migration 0031 adds a unique index as the final guard against a second default.
   */
  private async withAddressLock<T>(userId: string, work: (tx: any) => Promise<T>): Promise<T> {
    try {
      return await this.db.transaction(async (tx) => {
        const [customer] = await tx
          .select({ id: schema.users.id })
          .from(schema.users)
          .where(eq(schema.users.id, userId))
          .for('update');
        if (!customer) {
          throw new NotFoundException('Account not found.');
        }
        return work(tx);
      });
    } catch (err: any) {
      if (err?.code === '23505' || err?.cause?.code === '23505') {
        throw new ConflictException('Your addresses were just updated by another request. Please try again.');
      }
      throw err;
    }
  }

  async createAddress(userId: string, dto: CreateAddressDto) {
    this.assertUsableLocation(dto.latitude, dto.longitude);

    const address = await this.withAddressLock(userId, async (tx) => {
      if (dto.isDefault) {
        await tx
          .update(schema.customerAddresses)
          .set({ isDefault: false, updatedAt: new Date() })
          .where(eq(schema.customerAddresses.userId, userId));
      }

      const [created] = await tx
        .insert(schema.customerAddresses)
        .values({
          userId,
          label: dto.label || 'Home',
          addressLine1: dto.addressLine1,
          addressLine2: dto.addressLine2 || null,
          landmark: dto.landmark || null,
          city: dto.city.trim(),
          postalCode: dto.postalCode,
          latitude: dto.latitude,
          longitude: dto.longitude,
          isDefault: dto.isDefault ?? false,
        })
        .returning();
      return created;
    });

    return this.decorate(address);
  }

  async updateAddress(userId: string, addressId: string, dto: UpdateAddressDto) {
    const hasLat = dto.latitude !== undefined;
    const hasLng = dto.longitude !== undefined;
    if (hasLat !== hasLng) {
      throw new BadRequestException('latitude and longitude must be updated together.');
    }
    if (hasLat) {
      this.assertUsableLocation(dto.latitude, dto.longitude);
    }

    const updated = await this.withAddressLock(userId, async (tx) => {
      const existing = await tx.query.customerAddresses.findFirst({
        where: and(
          eq(schema.customerAddresses.id, addressId),
          eq(schema.customerAddresses.userId, userId),
        ),
      });

      if (!existing) {
        throw new NotFoundException('Address not found.');
      }

      if (dto.isDefault) {
        await tx
          .update(schema.customerAddresses)
          .set({ isDefault: false, updatedAt: new Date() })
          .where(eq(schema.customerAddresses.userId, userId));
      }

      const patch: Partial<typeof schema.customerAddresses.$inferInsert> = { updatedAt: new Date() };
      if (dto.label !== undefined) patch.label = dto.label || 'Home';
      if (dto.addressLine1 !== undefined) patch.addressLine1 = dto.addressLine1;
      if (dto.addressLine2 !== undefined) patch.addressLine2 = dto.addressLine2 || null;
      if (dto.landmark !== undefined) patch.landmark = dto.landmark || null;
      if (dto.city !== undefined) patch.city = dto.city.trim();
      if (dto.postalCode !== undefined) patch.postalCode = dto.postalCode;
      if (hasLat) {
        patch.latitude = dto.latitude;
        patch.longitude = dto.longitude;
      }
      if (dto.isDefault !== undefined) patch.isDefault = dto.isDefault;

      const [row] = await tx
        .update(schema.customerAddresses)
        .set(patch)
        .where(
          and(
            eq(schema.customerAddresses.id, addressId),
            eq(schema.customerAddresses.userId, userId),
          ),
        )
        .returning();
      return row;
    });

    return this.decorate(updated);
  }

  private assertUsableLocation(latitude: unknown, longitude: unknown) {
    if (!isUsableLocation(latitude, longitude)) {
      throw new BadRequestException(
        'Please pin the delivery location on the map before saving this address.',
      );
    }
  }
}
