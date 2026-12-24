import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { NotificationService } from '../riders/notification.service';
import { SendNotificationDto } from './admin-notifications.controller';
import { AdminNotificationsService, statusOf } from './admin-notifications.service';

const id = '7c1c3a52-6d0f-4d7e-9a77-0d2f0a3f9a11';
const message = { id, audience: 'customers', kind: 'offer', title: ' Diwali ', body: '20% off', link: 'home' };
const problems = (value: object) => validateSync(plainToInstance(SendNotificationDto, value)).map((e) => e.property);

describe('Admin notifications', () => {
  it('trims and checks what the admin wrote', () => {
    expect(problems(message)).toEqual([]);
    expect(plainToInstance(SendNotificationDto, message).title).toBe('Diwali');
    expect(problems({ ...message, title: '   ' })).toEqual(['title']);
    expect(problems({ ...message, body: 'x'.repeat(241) })).toEqual(['body']);
    expect(problems({ ...message, link: 'https://example.com' })).toEqual(['link']);
    expect(problems({ ...message, link: 'outlet' })).toEqual(['outletId']);
  });

  it('refuses offers and pages for riders and restaurants before looking anyone up', async () => {
    const service = new AdminNotificationsService({} as any, {} as any);
    await expect(service.send('admin', { ...message, audience: 'riders' } as any)).rejects.toThrow('only go to customers');
    await expect(service.send('admin', { ...message, audience: 'restaurants', kind: 'update', link: 'orders' } as any)).rejects.toThrow('Only customers');
  });

  it('tells a cut-off send from one still going', () => {
    const createdAt = new Date(0);
    expect(statusOf({ sent: 0, createdAt }, null, 60_000)).toBe('sending');
    expect(statusOf({ sent: 5, createdAt }, null, 20 * 60_000)).toBe('stopped');
    expect(statusOf({ sent: 5, createdAt }, createdAt)).toBe('sent');
    expect(statusOf({ sent: 0, createdAt }, createdAt)).toBe('failed');
  });

  it('sends each phone once, in groups of 100, and counts refusals', async () => {
    const original = global.fetch;
    const groups: any[][] = [];
    global.fetch = jest.fn(async (_url: any, init: any) => {
      const group = JSON.parse(init.body);
      groups.push(group);
      return { ok: true, json: async () => ({ data: group.map((_: any, i: number) => (i === 0 ? { status: 'error', details: { error: 'MessageRateExceeded' } } : { status: 'ok' })) }) } as any;
    });
    try {
      const push = new NotificationService({} as any);
      const progress: number[][] = [];
      const tokens = Array.from({ length: 150 }, (_, i) => `ExponentPushToken[t${i}]`);
      await push.broadcast([...tokens, tokens[0]], { title: 'T', body: 'B', data: { type: 'announcement' } }, async (sent, failed) => { progress.push([sent, failed]); });
      expect(groups.map((g) => g.length)).toEqual([100, 50]);
      expect(groups[0][0]).toMatchObject({ channelId: 'fleet24-news', ttl: 86400, data: { type: 'announcement' } });
      expect(progress).toEqual([[99, 1], [148, 2]]);
    } finally {
      global.fetch = original;
    }
  });
});
