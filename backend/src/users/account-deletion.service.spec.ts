import 'reflect-metadata';
import { NotFoundException } from '@nestjs/common';
import * as schema from '../database/schema';
import { AccountDeletionService } from './account-deletion.service';

function setup(options: { activeOrder?: boolean; partner?: boolean; completed?: boolean; missing?: boolean } = {}) {
  const mutations: Array<{ kind: string; table: unknown; value?: any }> = [];
  const tx: any = {
    execute: jest.fn(),
    query: {
      users: { findFirst: jest.fn().mockResolvedValue(options.missing ? undefined : {
        id: 'u1', phone: '+919876543210', fullName: 'Private name', email: 'private@example.com',
      }) },
      userRoles: { findMany: jest.fn().mockResolvedValue([{ role: options.partner ? 'rider' : 'customer' }]) },
      riders: { findFirst: jest.fn() },
      restaurantApplications: { findFirst: jest.fn() },
      orders: { findFirst: jest.fn().mockResolvedValue(options.activeOrder ? { id: 'order1' } : undefined) },
      accountDeletionRequests: { findFirst: jest.fn().mockResolvedValue(options.completed ? { status: 'completed' } : undefined) },
    },
    insert: (table: unknown) => ({ values: (value: any) => {
      mutations.push({ kind: 'insert', table, value });
      return { onConflictDoNothing: jest.fn() };
    } }),
    update: (table: unknown) => ({ set: (value: any) => ({ where: async () => {
      mutations.push({ kind: 'update', table, value });
    } }) }),
    delete: (table: unknown) => ({ where: async () => { mutations.push({ kind: 'delete', table }); } }),
  };
  const db: any = { transaction: (fn: any) => fn(tx) };
  return { service: new AccountDeletionService(db), tx, mutations };
}

describe('Account deletion', () => {
  it('removes customer identity and saved data, revokes sessions and preserves transaction records', async () => {
    const { service, mutations } = setup();
    await expect(service.requestDeletion('u1')).resolves.toMatchObject({ status: 'completed' });
    const removed = mutations.filter((m) => m.kind === 'delete').map((m) => m.table);
    expect(removed).toEqual(expect.arrayContaining([
      schema.userSessions, schema.userDeviceTokens, schema.customerAddresses,
      schema.customerCarts, schema.customerEatListItems, schema.customerFavoriteOutlets,
      schema.orderFeedback, schema.phoneOtpChallenges,
    ]));
    expect(removed).not.toContain(schema.orders);
    expect(removed).not.toContain(schema.payments);
    expect(mutations).toContainEqual(expect.objectContaining({ table: schema.users, value: expect.objectContaining({
      phone: null, email: null, googleId: null, fullName: 'Deleted account',
    }) }));
    expect(mutations).toContainEqual(expect.objectContaining({ table: schema.orders, value: expect.objectContaining({
      deliveryAddressSnapshot: { deleted: true }, deliveryLatitude: '0', deliveryLongitude: '0',
    }) }));
    const audit = mutations.find((m) => m.table === schema.auditLogs);
    expect(JSON.stringify(audit?.value)).not.toMatch(/Private name|private@example|9876543210/);
  });

  it('keeps delivery contact data while orders are outstanding and persists the deletion request', async () => {
    const { service, mutations } = setup({ activeOrder: true });
    await expect(service.requestDeletion('u1')).resolves.toMatchObject({ status: 'awaiting_orders' });
    expect(mutations.some((m) => m.kind === 'delete' && m.table === schema.customerAddresses)).toBe(false);
    expect(mutations).toContainEqual(expect.objectContaining({ table: schema.accountDeletionRequests,
      value: expect.objectContaining({ status: 'awaiting_orders', completedAt: null }) }));
    expect(mutations.some((m) => m.kind === 'delete' && m.table === schema.userSessions)).toBe(true);
  });

  it('can finish the queued deletion once orders are resolved', async () => {
    const { service, tx } = setup({ activeOrder: true });
    expect((await service.requestDeletion('u1')).status).toBe('awaiting_orders');
    tx.query.orders.findFirst.mockResolvedValue(undefined);
    expect((await service.requestDeletion('u1')).status).toBe('completed');
  });

  it('queues business/KYC records for review instead of deleting unsettled partner information', async () => {
    const { service, mutations } = setup({ partner: true });
    await expect(service.requestDeletion('u1')).resolves.toMatchObject({ status: 'manual_review' });
    expect(mutations.filter((m) => m.kind === 'delete').map((m) => m.table)).toEqual([
      schema.userSessions, schema.userDeviceTokens,
    ]);
  });

  it('does not repeat a completed deletion', async () => {
    const { service, mutations } = setup({ completed: true });
    await expect(service.requestDeletion('u1')).resolves.toMatchObject({ status: 'completed' });
    expect(mutations).toEqual([]);
  });

  it('rejects an unknown account without mutating data', async () => {
    const { service, mutations } = setup({ missing: true });
    await expect(service.requestDeletion('u1')).rejects.toThrow(NotFoundException);
    expect(mutations).toEqual([]);
  });
});
