import { startScheduler } from './scheduler.js';
import { createRealtimeService } from './realtime/pubsub.js';
import { createEmailQueue } from './queues/email.queue.js';
import Fastify from 'fastify';
import { config } from './config.js';
import { prisma } from './db.js';
import { mailer } from './delivery/providers.js';
import { createEmailWorker } from './delivery/email-worker.js';

const logger = Fastify({ logger: true }).log;
const emailProvider = mailer(logger);
const handle = createEmailWorker(
  config.REDIS_URL,
  prisma,
  emailProvider,
  logger,
  config.EMAIL_FROM,
);

const realtime = createRealtimeService(config.REDIS_URL, logger);
const queue = createEmailQueue(config.REDIS_URL, logger);
const stop = startScheduler(
  prisma,
  realtime,
  queue,
  emailProvider,
  config.EMAIL_FROM,
  logger,
);
logger.info('Delivery worker started');
let shuttingDown = false;
const shutdown = async () => {
  if (shuttingDown) return;
  shuttingDown = true;
  await stop();
  await Promise.all([handle.close(), queue.close(), realtime.close()]);
  await prisma.$disconnect();
  process.exit(0);
};
process.once('SIGINT', () => void shutdown());
process.once('SIGTERM', () => void shutdown());
