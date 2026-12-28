import type {
  DeliveryChannel,
  DeliveryStatus,
  PrismaClient,
} from '@prisma/client';
import type { FastifyBaseLogger, FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import type { RealtimeService } from '../realtime/events.js';
import { publishRealtimeSafely } from '../realtime/publish.js';
import type { EmailQueueService } from '../delivery/types.js';
import {
  isUserInDnd,
  shouldDeliverChannel,
} from '../preferences/preference.service.js';

export const channelsSchema = z
  .array(z.enum(['IN_APP', 'EMAIL', 'WEB_PUSH', 'MOBILE_PUSH']))
  .min(1)
  .max(4)
  .refine((values) => new Set(values).size === values.length);
export const createNotificationBody = z
  .object({
    externalUserId: z.string().trim().min(1).max(255),
    channels: channelsSchema.default(['IN_APP', 'EMAIL']),
    title: z.string().trim().min(1).max(200),
    body: z.string().trim().min(1).max(10000),
    category: z.string().trim().min(1).max(100).optional(),
    actionUrl: z.string().max(2048).optional(),
    priority: z.enum(['URGENT', 'IMPORTANT', 'LOW']).default('IMPORTANT'),
    idempotencyKey: z.string().trim().min(1).max(255).optional(),
  })
  .strict();
const notificationIdParams = z.object({ id: z.string().uuid() });

function isUniqueConflict(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'P2002'
  );
}

export const notificationRoutes =
  (
    prisma: PrismaClient,
    realtime: RealtimeService,
    emailQueue: EmailQueueService,
  ): FastifyPluginAsync =>
  async (app) => {
    app.post(
      '/v1/notifications',
      { preHandler: app.authenticate },
      async (request, reply) => {
        const parsed = createNotificationBody.safeParse(request.body);
        if (!parsed.success) {
          return reply.code(400).send({ error: 'Invalid request' });
        }
        const result = await dispatch(
          prisma,
          realtime,
          emailQueue,
          request.log,
          request.tenant.id,
          parsed.data,
        );
        if (!result) return reply.code(404).send({ error: 'User not found' });
        return reply.code(result.created ? 201 : 200).send(result.notification);
      },
    );

    app.get(
      '/v1/notifications/:id',
      { preHandler: app.authenticate },
      async (request, reply) => {
        const parsed = notificationIdParams.safeParse(request.params);
        if (!parsed.success) {
          return reply.code(400).send({ error: 'Invalid request' });
        }
        const notification = await prisma.notification.findFirst({
          where: { id: parsed.data.id, tenantId: request.tenant.id },
        });
        if (!notification)
          return reply.code(404).send({ error: 'Notification not found' });
        return notification;
      },
    );
  };

export async function dispatch(
  prisma: PrismaClient,
  realtime: RealtimeService,
  emailQueue: EmailQueueService,
  log: FastifyBaseLogger,
  tenantId: string,
  input: z.infer<typeof createNotificationBody>,
) {
  const { externalUserId, idempotencyKey, channels, ...fields } = input;
  const user = await prisma.user.findFirst({
    where: { tenantId, externalId: externalUserId },
    select: {
      digestPreference: { select: { enabled: true } },
      id: true,
      email: true,
      timezone: true,
      dndEnabled: true,
      dndStartTime: true,
      dndEndTime: true,
    },
  });
  if (!user) return null;

  if (idempotencyKey) {
    const existing = await prisma.notification.findFirst({
      where: { tenantId, idempotencyKey },
    });
    if (existing) return { notification: existing, created: false };
  }

  const category = fields.category ?? 'default';
  const allowed = (channel: 'IN_APP' | 'EMAIL' | 'WEB_PUSH' | 'MOBILE_PUSH') =>
    shouldDeliverChannel(prisma, {
      tenantId,
      userId: user.id,
      category,
      channel,
    });
  const visible = channels.includes('IN_APP') && (await allowed('IN_APP'));
  const deliveries: Array<{
    channel: DeliveryChannel;
    status: DeliveryStatus;
    error: string | null;
  }> = [];
  let digestPending = false;
  for (const channel of channels) {
    if (channel === 'IN_APP') continue;
    let error: string | null = null;
    let status: DeliveryStatus = 'PENDING';
    if (channel === 'EMAIL' && !user.email?.trim()) {
      error = 'User email is missing';
      status = 'FAILED';
    } else if (!(await allowed(channel))) {
      error =
        (channel === 'EMAIL' ? 'Email' : channel) +
        ' disabled by user preference';
      status = 'SUPPRESSED';
    } else if (
      channel === 'EMAIL' &&
      user.digestPreference?.enabled &&
      fields.priority !== 'URGENT'
    ) {
      digestPending = true;
      error = 'Waiting for digest';
    } else if (isUserInDnd(user)) {
      error = 'Suppressed by do-not-disturb schedule';
      status = 'SUPPRESSED';
    }
    deliveries.push({ channel, status, error });
  }
  let created;
  try {
    created = await prisma.notification.create({
      data: {
        tenantId,
        userId: user.id,
        title: fields.title,
        body: fields.body,
        priority: fields.priority,
        ...(fields.category !== undefined ? { category: fields.category } : {}),
        ...(fields.actionUrl !== undefined
          ? { actionUrl: fields.actionUrl }
          : {}),
        ...(idempotencyKey ? { idempotencyKey } : {}),
        visible,
        digestPending,
        deliveries: {
          create: deliveries.length === 1 ? deliveries[0]! : deliveries,
        },
      },
      include: { deliveries: true },
    });
  } catch (error) {
    if (idempotencyKey && isUniqueConflict(error)) {
      const existing = await prisma.notification.findFirst({
        where: { tenantId, idempotencyKey },
      });
      if (existing) return { notification: existing, created: false };
    }
    throw error;
  }

  const { deliveries: savedDeliveries, ...notification } = created;
  for (const delivery of savedDeliveries) {
    if (
      delivery.status !== 'PENDING' ||
      (digestPending && delivery.channel === 'EMAIL')
    )
      continue;
    try {
      await emailQueue.enqueue({
        deliveryId: delivery.id,
        notificationId: notification.id,
      });
    } catch (error) {
      log.error(
        {
          err: error,
          deliveryId: delivery.id,
          notificationId: notification.id,
        },
        'Delivery enqueue failed',
      );
      try {
        await prisma.delivery.update({
          where: { id: delivery.id },
          data: {
            status: 'FAILED',
            error:
              delivery.channel === 'EMAIL'
                ? 'Unable to enqueue email delivery'
                : 'Unable to enqueue push delivery',
          },
        });
      } catch (updateError) {
        log.error(
          { err: updateError, deliveryId: delivery.id },
          'Unable to record queue failure',
        );
      }
    }
  }
  if (visible)
    await publishRealtimeSafely(
      realtime,
      {
        type: 'notification.created',
        tenantId,
        userId: user.id,
        notificationId: notification.id,
        timestamp: new Date().toISOString(),
        data: {
          notification: {
            id: notification.id,
            title: notification.title,
            body: notification.body,
            category: notification.category,
            actionUrl: notification.actionUrl,
            priority: notification.priority,
            createdAt: notification.createdAt,
            readAt: notification.readAt,
            archivedAt: notification.archivedAt,
          },
        },
      },
      log,
    );
  return { notification, created: true };
}
