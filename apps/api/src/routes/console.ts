import type { FastifyPluginAsync } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { webEndpoint } from '../delivery/providers.js';
import { brief } from '../modules/brief.js';
import { channelsSchema, createNotificationBody } from './notifications.js';

const text = z.string().trim().min(1);
const idParams = z.object({ id: z.string().uuid() });
const template = z.object({
  name: text.max(80),
  title: text.max(200),
  body: text.max(10000),
  category: text.max(100),
  priority: z.enum(['URGENT', 'IMPORTANT', 'LOW']),
  channels: channelsSchema,
  delayMinutes: z.number().int().min(0).max(525600),
});
const send = z.object({
  recipients: z.array(text.max(255)).min(1).max(100),
  requestId: text.max(100),
  workflowId: z.string().uuid().optional(),
  message: template.optional(),
  variables: z.record(z.string().max(500)).default({}),
  when: z.string().datetime().optional(),
});
const device = z.discriminatedUnion('channel', [
  z.object({
    channel: z.literal('WEB_PUSH'),
    endpoint: text.max(1500).refine(webEndpoint),
    auth: text.max(200),
    p256dh: text.max(200),
  }),
  z.object({
    channel: z.literal('MOBILE_PUSH'),
    endpoint: text.regex(/^(Exponent|Expo)PushToken\[[\w-]{8,200}\]$/),
  }),
]);
export function render(source: string, variables: Record<string, string>) {
  return source.replace(/{{\s*([\w]+)\s*}}/g, (_, key: string) => {
    if (!Object.hasOwn(variables, key))
      throw Object.assign(new Error('Missing variable ' + key), {
        statusCode: 400,
      });
    return variables[key]!;
  });
}
export const consoleRoutes =
  (db: PrismaClient): FastifyPluginAsync =>
  async (app) => {
    const auth = { preHandler: app.authenticate };
    app.get('/v1/overview', auth, async (req) => {
      const tenantId = req.tenant.id;
      const where = { tenantId };
      const start = new Date();
      start.setUTCHours(0, 0, 0, 0);
      start.setUTCDate(start.getUTCDate() - 6);
      const [
        users,
        workflows,
        tasks,
        events,
        counts,
        total,
        read,
        series,
        people,
      ] = await Promise.all([
        db.user.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          take: 500,
          include: {
            preferences: true,
            digestPreference: true,
            devices: { select: { channel: true, id: true } },
          },
        }),
        db.workflow.findMany({ where, orderBy: { updatedAt: 'desc' } }),
        db.dispatch.findMany({
          where: { tenantId, state: { not: 'SENT' } },
          orderBy: { dueAt: 'asc' },
          take: 200,
        }),
        db.notification.findMany({
          where,
          take: 100,
          orderBy: { createdAt: 'desc' },
          include: { user: { select: { externalId: true } }, deliveries: true },
        }),
        db.delivery.groupBy({
          by: ['status', 'channel'],
          where: { notification: where },
          _count: true,
        }),
        db.notification.count({ where }),
        db.notification.count({ where: { tenantId, readAt: { not: null } } }),
        db.$queryRaw<
          { day: string; total: number; read: number }[]
        >`SELECT to_char("createdAt",'YYYY-MM-DD') AS day, count(*)::int AS total, count("readAt")::int AS read FROM "Notification" WHERE "tenantId"=${tenantId}::uuid AND "createdAt">=${start} GROUP BY 1 ORDER BY 1`,
        db.user.count({ where }),
      ]);
      return {
        workspace: req.tenant.name,
        users,
        workflows,
        tasks,
        events,
        counts,
        total,
        read,
        series,
        people,
        provider: process.env.EMAIL_PROVIDER || 'mock',
        vapid: process.env.VAPID_PUBLIC_KEY || null,
        ai: Boolean(process.env.AI_API_KEY && process.env.AI_MODEL),
      };
    });
    app.post('/v1/workflows', auth, async (req) => {
      const { id, ...data } = template
        .extend({ id: z.string().uuid().optional() })
        .parse(req.body);
      const tenantId = req.tenant.id;
      if (!id) return db.workflow.create({ data: { ...data, tenantId } });
      return db.workflow.update({ where: { id, tenantId }, data });
    });
    app.delete('/v1/workflows/:id', auth, (req) =>
      db.workflow.deleteMany({
        where: { tenantId: req.tenant.id, ...idParams.parse(req.params) },
      }),
    );
    app.post('/v1/dispatch', auth, async (req) => {
      const input = send.parse(req.body);
      const tenantId = req.tenant.id;
      const workflow = input.workflowId
        ? await db.workflow.findFirst({
            where: { id: input.workflowId, tenantId },
          })
        : input.message;
      if (!workflow)
        throw app.httpErrors.badRequest(
          'Select a workflow or provide a message',
        );
      const recipients = [...new Set(input.recipients)];
      const users = await db.user.findMany({
        where: { tenantId, externalId: { in: recipients } },
      });
      if (users.length !== recipients.length)
        throw app.httpErrors.badRequest('Unknown recipient');
      const dueAt = new Date(
        (input.when ? Date.parse(input.when) : Date.now()) +
          workflow.delayMinutes * 60000,
      );
      const data = users.map((user) => {
        const variables = {
          ...input.variables,
          name: user.name || user.externalId,
          externalId: user.externalId,
        };
        const payload = createNotificationBody.parse({
          externalUserId: user.externalId,
          title: render(workflow.title, variables),
          body: render(workflow.body, variables),
          priority: workflow.priority,
          category: workflow.category,
          channels: workflow.channels,
        });
        return {
          tenantId,
          requestId: input.requestId + ':' + user.id,
          payload,
          dueAt,
        };
      });
      return db.dispatch.createMany({ data, skipDuplicates: true });
    });
    app.delete('/v1/dispatch/:id', auth, async (req) => {
      const result = await db.dispatch.deleteMany({
        where: {
          tenantId: req.tenant.id,
          ...idParams.parse(req.params),
          state: { in: ['QUEUED', 'FAILED'] },
        },
      });
      if (!result.count)
        throw app.httpErrors.conflict('Already processing or sent');
      return result;
    });
    app.post(
      '/v1/brief',
      { ...auth, config: { rateLimit: { max: 30, timeWindow: '1 minute' } } },
      async (req) => {
        const { items } = z
          .object({
            items: z
              .array(z.object({ title: text.max(200), body: text.max(10000) }))
              .min(1)
              .max(20),
          })
          .parse(req.body);
        try {
          return await brief(items);
        } catch {
          throw app.httpErrors.badGateway(
            'Unable to generate an AI suggestion',
          );
        }
      },
    );
    app.post(
      '/v1/devices',
      { preHandler: app.authenticateInbox },
      async (req) => {
        const data = device.parse(req.body);
        const userId =
          req.browserIdentity?.userId ??
          z.object({ userId: z.string().uuid() }).parse(req.body).userId;
        const user = await db.user.findFirst({
          where: { id: userId, tenantId: req.tenant.id },
        });
        if (!user) throw app.httpErrors.notFound();
        return db.device.upsert({
          where: { userId_endpoint: { userId, endpoint: data.endpoint } },
          create: { userId, ...data },
          update: data,
          select: { id: true, channel: true },
        });
      },
    );
    app.delete(
      '/v1/devices/:id',
      { preHandler: app.authenticateInbox },
      (req) =>
        db.device.deleteMany({
          where: {
            ...idParams.parse(req.params),
            user: { tenantId: req.tenant.id },
            ...(req.browserIdentity
              ? { userId: req.browserIdentity.userId }
              : {}),
          },
        }),
    );
  };
