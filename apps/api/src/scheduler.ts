import type { PrismaClient } from '@prisma/client';
import type { FastifyBaseLogger } from 'fastify';
import { createNotificationBody, dispatch } from './routes/notifications.js';
import type { RealtimeService } from './realtime/events.js';
import type { EmailQueueService } from './delivery/types.js';
import {
  createEmailMessage,
  type EmailProvider,
} from './delivery/email-provider.js';
import { isUserInDnd } from './preferences/preference.service.js';

export function period(now: Date, zone: string, time: string, weekly: boolean) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const part = (type: string) => parts.find((p) => p.type === type)!.value;
  const day = [part('year'), part('month'), part('day')].join('-');
  if (part('hour') + ':' + part('minute') < time) return null;
  if (!weekly) return day;
  const monday = new Date(day);
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  return 'W' + monday.toISOString().slice(0, 10);
}

export async function deliverDigests(
  db: PrismaClient,
  provider: EmailProvider,
  from: string,
  log: FastifyBaseLogger,
) {
  const pending = await db.digestPreference.findMany({
    where: { user: { notifications: { some: { digestPending: true } } } },
    select: { id: true },
  });
  for (const { id } of pending) {
    try {
      await db.$transaction(
        async (tx) => {
          const locked = await tx.$queryRaw<
            { id: string }[]
          >`SELECT id FROM "DigestPreference" WHERE id=${id}::uuid FOR UPDATE SKIP LOCKED`;
          if (!locked.length) return;
          const pref = await tx.digestPreference.findUniqueOrThrow({
            where: { id },
            include: { user: { include: { preferences: true } } },
          });
          const user = pref.user;
          const now = new Date();
          const due = period(
            now,
            pref.timezone || 'UTC',
            pref.preferredTime,
            pref.frequency === 'WEEKLY',
          );
          if (
            pref.enabled &&
            (!due || due === pref.sentPeriod || isUserInDnd(user))
          )
            return;
          const items = await tx.notification.findMany({
            where: { userId: user.id, digestPending: true },
            orderBy: { createdAt: 'asc' },
            select: {
              id: true,
              title: true,
              body: true,
              category: true,
              archivedAt: true,
            },
            take: 100,
          });
          const allowed = items.filter(
            (n) =>
              pref.enabled &&
              user.email &&
              !n.archivedAt &&
              !user.preferences.some(
                (p) =>
                  p.channel === 'EMAIL' &&
                  !p.enabled &&
                  p.category === (n.category || 'default'),
              ),
          );
          const ids = items.map((n) => n.id);
          const chosen = allowed.map((n) => n.id);
          if (allowed.length && user.email) {
            await provider.sendEmail(
              createEmailMessage({
                to: user.email,
                from,
                title:
                  'Your ' +
                  pref.frequency.toLowerCase() +
                  ' digest · ' +
                  allowed.length +
                  (allowed.length === 1 ? ' update' : ' updates'),
                body: allowed
                  .map((n) => n.title + '\n' + n.body.slice(0, 400))
                  .join('\n\n'),
                actionUrl: null,
              }),
            );
            await tx.digestPreference.update({
              where: { id },
              data: { sentPeriod: due },
            });
            await tx.delivery.updateMany({
              where: { notificationId: { in: chosen }, channel: 'EMAIL' },
              data: {
                status: 'DELIVERED',
                deliveredAt: now,
                attempts: { increment: 1 },
                error: null,
              },
            });
          }
          await tx.delivery.updateMany({
            where: {
              notificationId: { in: ids, notIn: chosen },
              channel: 'EMAIL',
            },
            data: {
              status: 'SUPPRESSED',
              error: 'Digest excluded by user settings',
            },
          });
          await tx.notification.updateMany({
            where: { id: { in: ids } },
            data: { digestPending: false },
          });
        },
        { timeout: 45000 },
      );
    } catch {
      log.error({ id }, 'Digest attempt failed');
    }
  }
}

export function startScheduler(
  db: PrismaClient,
  realtime: RealtimeService,
  queue: EmailQueueService,
  provider: EmailProvider,
  from: string,
  log: FastifyBaseLogger,
) {
  let stopped = false;
  let nextMaintenance = 0;
  let timer: ReturnType<typeof setTimeout>;
  async function tick() {
    try {
      const now = new Date();
      const jobs = await db.dispatch.findMany({
        where: {
          dueAt: { lte: now },
          OR: [
            { state: 'QUEUED' },
            { state: 'PROCESSING', leaseUntil: { lte: now } },
          ],
        },
        orderBy: { dueAt: 'asc' },
        take: 100,
      });
      for (const job of jobs) {
        if (stopped) break;
        const claim = await db.dispatch.updateMany({
          where: { id: job.id, state: job.state, attempts: job.attempts },
          data: {
            state: 'PROCESSING',
            attempts: { increment: 1 },
            leaseUntil: new Date(Date.now() + 120000),
          },
        });
        if (!claim.count) continue;
        const where = { id: job.id, attempts: job.attempts + 1 };
        try {
          const input = createNotificationBody.parse(job.payload);
          const result = await dispatch(
            db,
            realtime,
            queue,
            log,
            job.tenantId,
            { ...input, idempotencyKey: 'dispatch:' + job.id },
          );
          if (!result) throw new Error('Missing recipient');
          await db.dispatch.updateMany({
            where,
            data: { state: 'SENT', error: null, leaseUntil: null },
          });
        } catch {
          await db.dispatch.updateMany({
            where,
            data: {
              state: job.attempts >= 2 ? 'FAILED' : 'QUEUED',
              error: 'Dispatch failed',
              dueAt: new Date(Date.now() + 30000),
              leaseUntil: null,
            },
          });
        }
      }
      if (Date.now() >= nextMaintenance) {
        nextMaintenance = Date.now() + 60000;
        await db.session.deleteMany({ where: { expiresAt: { lt: now } } });
        await deliverDigests(db, provider, from, log);
      }
    } catch (error) {
      log.error({ err: error }, 'Scheduler failed');
    }
    if (!stopped)
      timer = setTimeout(() => {
        running = tick();
      }, 2000);
  }
  let running = tick();
  return async () => {
    stopped = true;
    clearTimeout(timer);
    await running;
  };
}
