import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildApp } from './app.js';
import { config } from './config.js';

const app = buildApp();

const root = fileURLToPath(new URL('../../demo/dist/', import.meta.url));
if (existsSync(root)) {
  app.register(fastifyStatic, { root, index: 'console.html' });
}
try {
  await app.listen({ host: config.HOST, port: config.PORT });
} catch (error) {
  app.log.error(error, 'Failed to start API');
  process.exitCode = 1;
}
