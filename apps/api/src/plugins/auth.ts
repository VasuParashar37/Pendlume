import fp from 'fastify-plugin';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import type { PrismaClient, Tenant } from '@prisma/client';
import { hashApiKey } from '../modules/api-keys.js';
import {
  verifyBrowserToken,
  type BrowserIdentity,
} from '../modules/browser-token.js';

declare module 'fastify' {
  interface FastifyRequest {
    tenant: Tenant;
    browserIdentity: BrowserIdentity | null;
  }
}

type AuthDependencies = { prisma: PrismaClient };

const authPlugin: FastifyPluginAsync<AuthDependencies> = async (
  app,
  { prisma },
) => {
  app.decorateRequest('tenant');
  app.decorateRequest('browserIdentity', null);
  app.decorate(
    'authenticate',
    async function authenticate(request: FastifyRequest) {
      const header = request.headers.authorization;
      const [scheme, secret] = header?.split(' ') ?? [];
      if (scheme !== 'Bearer' || !secret) {
        throw app.httpErrors.unauthorized('Invalid or missing API key');
      }

      if (secret.startsWith('ps_')) {
        const session = await prisma.session.findUnique({
          where: { hash: hashApiKey(secret) },
          include: { member: { include: { tenant: true } } },
        });
        if (!session || session.expiresAt <= new Date())
          throw app.httpErrors.unauthorized('Session expired');
        request.tenant = session.member.tenant;
        return;
      }
      const apiKey = await prisma.apiKey.findUnique({
        where: { keyHash: hashApiKey(secret) },
        include: { tenant: true },
      });
      if (
        !apiKey ||
        apiKey.revokedAt ||
        (apiKey.expiresAt && apiKey.expiresAt <= new Date())
      ) {
        throw app.httpErrors.unauthorized('Invalid or missing API key');
      }

      request.tenant = apiKey.tenant;
      await prisma.apiKey.update({
        where: { id: apiKey.id },
        data: { lastUsedAt: new Date() },
      });
    },
  );
  app.decorate(
    'authenticateInbox',
    async function authenticateInbox(request: FastifyRequest) {
      const [scheme, token] = request.headers.authorization?.split(' ') ?? [];
      if (scheme !== 'Bearer' || !token)
        throw app.httpErrors.unauthorized('Invalid or missing token');
      if (token.startsWith('nfa_live_') || token.startsWith('ps_')) {
        await app.authenticate(request);
        return;
      }
      const identity = verifyBrowserToken(token);
      if (!identity)
        throw app.httpErrors.unauthorized('Invalid or expired browser token');
      const user = await prisma.user.findFirst({
        where: { id: identity.userId, tenantId: identity.tenantId },
        select: { id: true },
      });
      if (!user)
        throw app.httpErrors.unauthorized('Invalid browser token user');
      request.browserIdentity = identity;
      request.tenant = { id: identity.tenantId } as Tenant;
    },
  );
};

declare module 'fastify' {
  interface FastifyInstance {
    authenticate: (request: FastifyRequest) => Promise<void>;
    authenticateInbox: (request: FastifyRequest) => Promise<void>;
  }
}

export default fp(authPlugin);
