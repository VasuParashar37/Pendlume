import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

if (existsSync('.env')) {
  console.log('Using existing .env');
} else {
  const config = readFileSync('.env.example', 'utf8').replace(
    /^(BROWSER_TOKEN_SECRET|ADMIN_SETUP_SECRET)=$/gm,
    (_, name) => name + '=' + randomBytes(32).toString('hex'),
  );
  writeFileSync('.env', config, { flag: 'wx', mode: 0o600 });
  console.log('Created local .env with unique signing and setup secrets');
}
