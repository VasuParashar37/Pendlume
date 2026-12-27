import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { execFileSync } from 'node:child_process';
import { PrismaClient } from '@prisma/client';
import { createApiKey } from '../apps/api/dist/modules/api-keys.js';

if (existsSync('.env')) {
  console.log('Existing .env preserved. See README for manual setup.');
  process.exit(0);
}

const template = readFileSync('.env.example', 'utf8');
const { DATABASE_URL } = parseEnv(template);
if (new URL(DATABASE_URL).hostname !== '127.0.0.1') {
  throw new Error('Demo setup requires a local database.');
}
execFileSync(
  process.execPath,
  [process.env.npm_execpath, 'exec', 'prisma', 'migrate', 'deploy'],
  {
    env: { ...process.env, DATABASE_URL },
    stdio: 'inherit',
  },
);

const db = new PrismaClient({ datasourceUrl: DATABASE_URL });
const key = createApiKey();
const externalId = 'demo-user';
try {
  const tenant = await db.tenant.create({
    data: {
      name: 'Pendlume demo',
      slug: 'demo-' + randomUUID(),
      apiKeys: {
        create: { name: 'Demo', prefix: key.prefix, keyHash: key.keyHash },
      },
      users: { create: { externalId, email: 'demo@example.com' } },
    },
    include: { users: true },
  });
  const values = {
    BROWSER_TOKEN_SECRET: randomBytes(32).toString('hex'),
    ADMIN_SETUP_SECRET: randomBytes(32).toString('hex'),
    PENDLUME_SERVER_API_KEY: key.secret,
    PENDLUME_DEMO_USER_ID: tenant.users[0].id,
    PENDLUME_DEMO_EXTERNAL_ID: externalId,
  };
  let config = template.replace('HOST=0.0.0.0', 'HOST=127.0.0.1');
  for (const [name, value] of Object.entries(values)) {
    config = config.replace(
      new RegExp('^' + name + '=$', 'm'),
      name + '=' + value,
    );
  }
  writeFileSync('.env', config, { flag: 'wx', mode: 0o600 });
  console.log(
    'Demo configured. Run pnpm start, pnpm worker and pnpm demo in separate terminals.',
  );
} finally {
  await db.$disconnect();
}
