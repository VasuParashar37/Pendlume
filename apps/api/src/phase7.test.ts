import { describe, expect, it } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { buildApp } from './app.js';
import { createApiKey } from './modules/api-keys.js';
import {
  issueBrowserToken,
  verifyBrowserToken,
} from './modules/browser-token.js';
import type { RealtimeListener } from './realtime/events.js';

const tenantId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const userId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const otherUserId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const secret = createApiKey();
process.env.BROWSER_TOKEN_SECRET =
  'phase-7-test-signing-secret-with-at-least-32-bytes';

function setup() {
  const prisma = {
    apiKey: {
      findUnique: async ({ where }: { where: { keyHash: string } }) =>
        where.keyHash === secret.keyHash
          ? {
              id: 'key',
              tenant: { id: tenantId },
              revokedAt: null,
              expiresAt: null,
            }
          : null,
      update: async () => ({}),
    },
    user: {
      findFirst: async ({
        where,
      }: {
        where: { id?: string; tenantId: string };
      }) =>
        where.tenantId === tenantId && where.id === userId
          ? { id: userId }
          : null,
    },
    notification: {
      findMany: async () => [],
      count: async () => 0,
      updateMany: async () => ({ count: 0 }),
    },
  } as unknown as PrismaClient;
  const realtime = {
    publish: async () => {},
    subscribe: async () => () => {},
    close: async () => {},
  };
  const queue = { enqueue: async () => {}, close: async () => {} };
  return buildApp(prisma, realtime, queue);
}
const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

describe('Phase 7 browser auth', () => {
  it('issues a tenant and user scoped token only with a valid server key', async () => {
    const app = setup();
    const request = (token: string, id = userId) =>
      app.inject({
        method: 'POST',
        url: '/v1/auth/user-token',
        headers: bearer(token),
        payload: { userId: id },
      });
    const good = await request(secret.secret);
    expect(good.statusCode).toBe(200);
    expect(verifyBrowserToken(good.json().token)).toMatchObject({
      tenantId,
      userId,
    });
    expect((await request('invalid')).statusCode).toBe(401);
    expect((await request(secret.secret, otherUserId)).statusCode).toBe(404);
    await app.close();
  });

  it('limits browser tokens to their inbox and rejects server routes', async () => {
    const app = setup();
    const token = issueBrowserToken(tenantId, userId).token;
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/v1/inbox',
          headers: bearer(token),
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/v1/inbox?userId=${otherUserId}`,
          headers: bearer(token),
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/v1/inbox/unread-count',
          headers: bearer(token),
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/v1/inbox/read-all',
          headers: bearer(token),
          payload: {},
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/v1/notifications',
          headers: bearer(token),
          payload: {},
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/v1/auth/user-token',
          headers: bearer(token),
          payload: { userId },
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/v1/tenants',
          headers: bearer(token),
          payload: { name: 'Bad', slug: 'bad' },
        })
      ).statusCode,
    ).toBe(401);
    await app.close();
  });

  it('rejects expired, modified, and other-tenant tokens', async () => {
    const app = setup();
    const token = issueBrowserToken(tenantId, userId).token;
    expect(verifyBrowserToken(token + 'a')).toBeNull();
    const expired = issueBrowserToken(tenantId, userId).token;
    const realNow = Date.now;
    Date.now = () => realNow() + 16 * 60 * 1000;
    try {
      expect(verifyBrowserToken(expired)).toBeNull();
    } finally {
      Date.now = realNow;
    }
    const foreign = issueBrowserToken(
      'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
      userId,
    ).token;
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/v1/inbox',
          headers: bearer(foreign),
        })
      ).statusCode,
    ).toBe(401);
    await app.close();
  });

  it('scopes browser mutations to the token user', async () => {
    let mutationWhere: Record<string, unknown> | null = null;
    const prisma = {
      apiKey: { findUnique: async () => null, update: async () => ({}) },
      user: { findFirst: async () => ({ id: userId }) },
      notification: {
        updateMany: async ({ where }: { where: Record<string, unknown> }) => {
          mutationWhere = where;
          return { count: 0 };
        },
      },
    } as unknown as PrismaClient;
    const app = buildApp(
      prisma,
      {
        publish: async () => {},
        subscribe: async () => () => {},
        close: async () => {},
      },
      { enqueue: async () => {}, close: async () => {} },
    );
    const id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
    const response = await app.inject({
      method: 'PATCH',
      url: `/v1/inbox/${id}/read`,
      headers: bearer(issueBrowserToken(tenantId, userId).token),
    });
    expect(response.statusCode).toBe(404);
    expect(mutationWhere).toMatchObject({ id, tenantId, userId });
    await app.close();
  });
});

describe('Phase 7 browser SSE', () => {
  it('streams only the token user and keeps server-key SSE compatible', async () => {
    const listeners = new Map<string, RealtimeListener>();
    const prisma = {
      apiKey: {
        findUnique: async ({ where }: { where: { keyHash: string } }) =>
          where.keyHash === secret.keyHash
            ? {
                id: 'key',
                tenant: { id: tenantId },
                revokedAt: null,
                expiresAt: null,
              }
            : null,
        update: async () => ({}),
      },
      user: {
        findFirst: async ({
          where,
        }: {
          where: { id: string; tenantId: string };
        }) =>
          where.tenantId === tenantId && where.id === userId
            ? { id: userId }
            : null,
      },
    } as unknown as PrismaClient;
    const realtime = {
      publish: async () => {},
      subscribe: async (
        tenant: string,
        user: string,
        listener: RealtimeListener,
      ) => {
        const key = `${tenant}:${user}`;
        listeners.set(key, listener);
        return () => {
          listeners.delete(key);
        };
      },
      close: async () => {},
    };
    const app = buildApp(prisma, realtime, {
      enqueue: async () => {},
      close: async () => {},
    });
    const address = await app.listen({ host: '127.0.0.1', port: 0 });
    try {
      const browserToken = issueBrowserToken(tenantId, userId).token;
      const denied = await fetch(
        address + `/v1/inbox/stream?userId=${otherUserId}`,
        { headers: bearer(browserToken) },
      );
      expect(denied.status).toBe(403);
      const browser = await fetch(address + '/v1/inbox/stream', {
        headers: bearer(browserToken),
      });
      expect(browser.status).toBe(200);
      expect(listeners.has(`${tenantId}:${userId}`)).toBe(true);
      const reader = browser.body!.getReader();
      await reader.read(); // connected frame
      listeners.get(`${tenantId}:${userId}`)!({
        type: 'notification.created',
        tenantId,
        userId,
        notificationId: 'one',
        timestamp: new Date().toISOString(),
      });
      expect(new TextDecoder().decode((await reader.read()).value)).toContain(
        'notification.created',
      );
      await reader.cancel();
      const server = await fetch(
        address + `/v1/inbox/stream?userId=${userId}`,
        { headers: bearer(secret.secret) },
      );
      expect(server.status).toBe(200);
      await server.body?.cancel();
    } finally {
      await app.close();
    }
  });
});
