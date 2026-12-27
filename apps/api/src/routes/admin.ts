import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import type { PrismaClient } from '@prisma/client';
import { createApiKey } from '../modules/api-keys.js';
import { timingSafeEqual } from 'node:crypto';

const tenantInput = z.object({
  name: z.string().trim().min(1).max(100),
  slug: z
    .string()
    .regex(/^[a-z0-9-]+$/)
    .min(1)
    .max(63),
});
const keyInput = z.object({
  name: z.string().trim().min(1).max(100),
  expiresAt: z.coerce.date().optional(),
});

export const adminRoutes =
  (prisma: PrismaClient): FastifyPluginAsync =>
  async (app) => {
    const requireAdmin = async (request: import('fastify').FastifyRequest) => {
      const expected = process.env.ADMIN_SETUP_SECRET;
      const supplied =
        request.headers['x-pendlume-admin-secret'] ??
        request.headers['x-notifai-admin-secret'];
      if (
        !expected ||
        Buffer.byteLength(expected) < 32 ||
        typeof supplied !== 'string'
      )
        throw app.httpErrors.unauthorized('Admin setup authorization required');
      const a = Buffer.from(expected);
      const b = Buffer.from(supplied);
      if (a.length !== b.length || !timingSafeEqual(a, b))
        throw app.httpErrors.unauthorized('Admin setup authorization required');
    };
    app.post(
      '/v1/tenants',
      { preHandler: requireAdmin },
      async (request, reply) => {
        const parsed = tenantInput.safeParse(request.body);
        if (!parsed.success)
          return reply.code(400).send({ error: 'Invalid request' });
        try {
          const tenant = await prisma.tenant.create({
            data: parsed.data,
            select: {
              id: true,
              name: true,
              slug: true,
              createdAt: true,
              updatedAt: true,
            },
          });
          return reply.code(201).send(tenant);
        } catch {
          return reply.code(409).send({ error: 'Tenant slug already exists' });
        }
      },
    );

    app.post(
      '/v1/tenants/:tenantId/api-keys',
      { preHandler: requireAdmin },
      async (request, reply) => {
        const params = z
          .object({ tenantId: z.string().uuid() })
          .safeParse(request.params);
        const body = keyInput.safeParse(request.body);
        if (!params.success || !body.success)
          return reply.code(400).send({ error: 'Invalid request' });
        const generated = createApiKey();
        try {
          const key = await prisma.apiKey.create({
            data: {
              keyHash: generated.keyHash,
              prefix: generated.prefix,
              tenantId: params.data.tenantId,
              name: body.data.name,
              ...(body.data.expiresAt
                ? { expiresAt: body.data.expiresAt }
                : {}),
            },
            select: {
              id: true,
              tenantId: true,
              name: true,
              prefix: true,
              type: true,
              createdAt: true,
              expiresAt: true,
            },
          });
          return reply.code(201).send({ ...key, secret: generated.secret });
        } catch {
          return reply.code(404).send({ error: 'Tenant not found' });
        }
      },
    );
  };
