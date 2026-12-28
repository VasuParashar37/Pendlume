import { afterEach, describe, it, expect, vi } from 'vitest';
import webpush from 'web-push';
import { period } from './scheduler.js';
import { render } from './routes/console.js';
import { brief } from './modules/brief.js';
import { pushDevice, webEndpoint } from './delivery/providers.js';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
describe('workflows and delivery timing', () => {
  it('expands a variable once without treating its contents as markup', () => {
    expect(render('Hi {{ name }} · {{name}}', { name: '{{other}}' })).toBe(
      'Hi {{other}} · {{other}}',
    );
    expect(() => render('{{constructor}}', {})).toThrow('Missing variable');
  });
  it('uses recipient time and a stable Monday key across the new year', () => {
    const now = new Date('2026-12-31T21:00:00Z');
    expect(period(now, 'Asia/Kolkata', '02:31', false)).toBeNull();
    expect(period(now, 'Asia/Kolkata', '02:30', false)).toBe('2027-01-01');
    expect(period(now, 'Asia/Kolkata', '02:30', true)).toBe('W2026-12-28');
  });
  it('uses one key for the repeated local hour after DST ends', () => {
    for (const time of ['05:30', '06:30'])
      expect(
        period(
          new Date('2026-11-01T' + time + ':00Z'),
          'America/New_York',
          '01:00',
          false,
        ),
      ).toBe('2026-11-01');
  });
});
describe('optional providers', () => {
  const device = {
    id: '1',
    userId: '2',
    auth: 'token',
    p256dh: 'public',
    endpoint: 'https://fcm.googleapis.com/test',
  };
  it('limits web endpoints to browser push services', () => {
    expect(webEndpoint(device.endpoint)).toBe(true);
    expect(webEndpoint('https://fcm.googleapis.com.other.test/path')).toBe(
      false,
    );
    expect(webEndpoint('http://127.0.0.1/')).toBe(false);
  });
  it('submits browser notifications with VAPID settings', async () => {
    for (const key of [
      'VAPID_PUBLIC_KEY',
      'VAPID_PRIVATE_KEY',
      'VAPID_SUBJECT',
    ])
      vi.stubEnv(key, 'fixture');
    const send = vi
      .spyOn(webpush, 'sendNotification')
      .mockResolvedValue({ statusCode: 201, headers: {}, body: '' });
    await pushDevice({ ...device, channel: 'WEB_PUSH' }, 'Title', 'Message');
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ endpoint: device.endpoint }),
      JSON.stringify({ title: 'Title', body: 'Message' }),
      expect.objectContaining({ timeout: 10000 }),
    );
  });
  it('distinguishes accepted and rejected Expo tickets', async () => {
    const mock = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ data: { status: 'ok' } }))
      .mockResolvedValueOnce(Response.json({ data: { status: 'error' } }));
    vi.stubGlobal('fetch', mock);
    const mobile = {
      ...device,
      channel: 'MOBILE_PUSH' as const,
      endpoint: 'ExpoPushToken[example01]',
    };
    await pushDevice(mobile, 'Title', 'Message');
    expect(JSON.parse(mock.mock.calls[0]![1].body).to).toBe(mobile.endpoint);
    await expect(pushDevice(mobile, 'Title', 'Message')).rejects.toThrow(
      'rejected',
    );
  });
  it('keeps fallback analysis local', async () => {
    vi.stubEnv('AI_API_KEY', '');
    const network = vi.fn();
    vi.stubGlobal('fetch', network);
    expect(
      await brief([{ title: 'Critical', body: 'Payment overdue' }]),
    ).toMatchObject({
      source: 'Local rules',
      priority: 'URGENT',
      category: 'Billing',
    });
    expect(network).not.toHaveBeenCalled();
  });
  it('validates model output before returning suggestions', async () => {
    vi.stubEnv('AI_API_KEY', 'test');
    vi.stubEnv('AI_MODEL', 'test');
    const result = { priority: 'LOW', category: 'News', summary: 'One update' };
    const response = (value: unknown) =>
      Response.json({
        choices: [{ message: { content: JSON.stringify(value) } }],
      });
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(response(result))
        .mockResolvedValueOnce(response({})),
    );
    const items = [{ title: 'Product', body: 'New release' }];
    expect(await brief(items)).toEqual({ ...result, source: 'AI' });
    await expect(brief(items)).rejects.toThrow();
  });
});
