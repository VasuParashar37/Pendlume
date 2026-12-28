import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import { randomBytes, randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { createApiKey, hashApiKey } from '../modules/api-keys.js';

const credentials = z.object({
  email: z.string().trim().email().max(254).toLowerCase(),
  password: z
    .string()
    .min(10)
    .refine((v) => Buffer.byteLength(v) <= 72, 'Password exceeds 72 bytes'),
});
const registration = credentials.extend({
  workspace: z.string().trim().min(1).max(80),
});
const keyFields = {
  id: true,
  name: true,
  prefix: true,
  createdAt: true,
  lastUsedAt: true,
  revokedAt: true,
  expiresAt: true,
};
export const accounts =
  (db: PrismaClient): FastifyPluginAsync =>
  async (app) => {
    const limited = {
      config: { rateLimit: { max: 12, timeWindow: '1 minute' } },
    };
    async function issue(memberId: string) {
      const token = 'ps_' + randomBytes(32).toString('base64url');
      const expiresAt = new Date(Date.now() + 8 * 3600000);
      await db.session.create({
        data: { hash: hashApiKey(token), memberId, expiresAt },
      });
      return { token, expiresAt };
    }
    app.post('/console/signup', limited, async (request) => {
      if (process.env.ALLOW_SIGNUP === 'false')
        throw app.httpErrors.forbidden('Signup closed');
      const { email, password, workspace } = registration.parse(request.body);
      const member = await db.member.create({
        data: {
          email,
          password: await bcrypt.hash(password, 12),
          tenant: { create: { name: workspace, slug: randomUUID() } },
        },
      });
      return issue(member.id);
    });
    app.post('/console/login', limited, async (request) => {
      const { email, password } = credentials.parse(request.body);
      const member = await db.member.findUnique({ where: { email } });
      if (!member || !(await bcrypt.compare(password, member.password)))
        throw app.httpErrors.unauthorized('Incorrect email or password');
      return issue(member.id);
    });
    const owner = async (req: FastifyRequest) => {
      if (!req.headers.authorization?.startsWith('Bearer ps_'))
        throw app.httpErrors.unauthorized();
      await app.authenticate(req);
    };
    app.post('/console/logout', { preHandler: owner }, async (req) => {
      await db.session.deleteMany({
        where: { hash: hashApiKey(req.headers.authorization!.slice(7)) },
      });
      return { ok: true };
    });
    app.get('/console/keys', { preHandler: owner }, (req) =>
      db.apiKey.findMany({
        where: { tenantId: req.tenant.id },
        select: keyFields,
        orderBy: { createdAt: 'desc' },
      }),
    );
    app.post('/console/keys', { preHandler: owner }, async (req) => {
      const { name } = z
        .object({ name: z.string().trim().min(1).max(80) })
        .parse(req.body);
      const { secret, prefix, keyHash } = createApiKey();
      await db.apiKey.create({
        data: { name, prefix, keyHash, tenantId: req.tenant.id },
      });
      return { secret };
    });
    app.delete('/console/keys/:id', { preHandler: owner }, async (req) => {
      const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
      return db.apiKey.updateMany({
        where: { id, tenantId: req.tenant.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    });
  };
