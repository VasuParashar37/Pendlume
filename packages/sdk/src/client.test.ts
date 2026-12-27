import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPendlumeClient } from './index.js';

afterEach(() => vi.unstubAllGlobals());

describe('Pendlume client', () => {
  it('uses only the browser token for inbox and mutation requests', async () => {
    const fetcher = vi.fn(async (...args: [string, RequestInit?]) => {
      void args;
      return {
        ok: true,
        json: async () => ({ items: [], nextCursor: null, count: 2 }),
      };
    });
    vi.stubGlobal('fetch', fetcher);
    const client = createPendlumeClient({
      token: 'browser-token',
      baseUrl: 'https://api.example.com/',
    });
    await client.getInbox();
    await client.getUnreadCount();
    await client.markAsRead('one');
    await client.markAsUnread('one');
    await client.markAllAsRead();
    await client.archive('one');
    expect(fetcher).toHaveBeenCalledTimes(6);
    expect(fetcher.mock.calls.map((call) => call[0])).toEqual([
      'https://api.example.com/v1/inbox',
      'https://api.example.com/v1/inbox/unread-count',
      'https://api.example.com/v1/inbox/one/read',
      'https://api.example.com/v1/inbox/one/unread',
      'https://api.example.com/v1/inbox/read-all',
      'https://api.example.com/v1/inbox/one/archive',
    ]);
    for (const [, options] of fetcher.mock.calls)
      expect(new Headers(options?.headers).get('Authorization')).toBe(
        'Bearer browser-token',
      );
  });
});
