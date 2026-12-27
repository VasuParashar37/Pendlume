import type { FastifyPluginAsync } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { issueBrowserToken } from '../modules/browser-token.js';

export const authRoutes =
  (prisma: PrismaClient): FastifyPluginAsync =>
  async (app) => {
    app.get(
      '/v1/auth/me',
      { preHandler: app.authenticate },
      async (request) => ({
        tenant: request.tenant,
      }),
    );
    app.post(
      '/v1/auth/user-token',
      { preHandler: app.authenticate },
      async (request, reply) => {
        const parsed = z
          .object({ userId: z.string().uuid() })
          .strict()
          .safeParse(request.body);
        if (!parsed.success)
          return reply.code(400).send({ error: 'Invalid request' });
        const user = await prisma.user.findFirst({
          where: { id: parsed.data.userId, tenantId: request.tenant.id },
          select: { id: true },
        });
        if (!user) return reply.code(404).send({ error: 'User not found' });
        return issueBrowserToken(request.tenant.id, user.id);
      },
    );
  };
