import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const root = 'http://127.0.0.1:3000';
function client(token) {
  return async (path, body, method = body ? 'POST' : 'GET', expected) => {
    const response = await fetch(root + path, {
      method,
      headers: {
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const data = await response.json();
    assert.ok(
      expected ? response.status === expected : response.ok,
      path + ' returned ' + response.status + ' ' + (data.error || ''),
    );
    return data;
  };
}
const register = async () =>
  client(
    (
      await client()('/console/signup', {
        workspace: 'Integration',
        password: randomUUID(),
        email: randomUUID() + '@example.com',
      })
    ).token,
  );
const a = await register(),
  b = await register();
const overview = () => a('/v1/overview');
assert.equal(
  (await overview()).provider,
  'mock',
  'Run this test with mock email only',
);
const user = await a('/v1/users', {
  externalId: 'test',
  email: 'test@example.com',
  name: 'Sam',
});
await b('/v1/auth/user-token', { userId: user.id }, 'POST', 404);
const { secret } = await a('/console/keys', { name: 'smoke' });
const server = client(secret);
await server('/console/keys', undefined, 'GET', 401);
const browser = client(
  (await server('/v1/auth/user-token', { userId: user.id })).token,
);
await browser('/v1/overview', undefined, 'GET', 401);
const flow = await a('/v1/workflows', {
  name: 'Invoice',
  title: 'Hello {{name}}',
  body: 'Order {{order}}',
  channels: ['IN_APP', 'EMAIL'],
  delayMinutes: 0,
  category: 'Billing',
  priority: 'IMPORTANT',
});
const job = {
  workflowId: flow.id,
  requestId: 'one',
  recipients: ['test'],
  variables: { order: '100' },
};
await b('/v1/dispatch', job, 'POST', 400);
await a('/v1/dispatch', { ...job, variables: {} }, 'POST', 400);
const replies = await Promise.all([
  a('/v1/dispatch', job),
  a('/v1/dispatch', job),
]);
assert.equal(replies[0].count + replies[1].count, 1);
await a('/v1/dispatch', {
  ...job,
  requestId: 'later',
  when: new Date(Date.now() + 120000).toISOString(),
});
const task = (await overview()).tasks.find((t) =>
  t.requestId.startsWith('later:'),
);
await b('/v1/dispatch/' + task.id, undefined, 'DELETE', 409);
await a('/v1/dispatch/' + task.id, undefined, 'DELETE');
for (let i = 0; i < 30; i++) {
  if ((await overview()).events[0]?.deliveries[0]?.status === 'DELIVERED')
    break;
  await delay(500);
}
const view = await overview();
assert.equal(view.events.length, 1);
assert.equal(view.events[0].deliveries[0].status, 'DELIVERED');
const item = (await browser('/v1/inbox')).items[0];
assert.equal(item.title, 'Hello Sam');
assert.equal(item.body, 'Order 100');
await browser('/v1/inbox/' + item.id + '/read', undefined, 'PATCH');
assert.equal((await overview()).read, 1);
await a(
  '/v1/preferences',
  { userId: user.id, channel: 'IN_APP', category: 'Updates', enabled: false },
  'PUT',
);
await server('/v1/notifications', {
  externalUserId: 'test',
  title: 'Private',
  body: 'test',
  category: 'Updates',
  channels: ['IN_APP'],
});
assert.equal((await browser('/v1/inbox')).items.length, 1);
await a(
  '/v1/preferences/digest',
  {
    userId: user.id,
    enabled: true,
    channel: 'EMAIL',
    frequency: 'DAILY',
    preferredTime: '00:00',
    timezone: 'UTC',
  },
  'PUT',
);
await server('/v1/notifications', {
  externalUserId: 'test',
  title: 'Daily report',
  body: 'test',
  channels: ['EMAIL'],
});
await a(
  '/console/keys/' + (await a('/console/keys'))[0].id,
  undefined,
  'DELETE',
);
await server('/v1/overview', undefined, 'GET', 401);
assert.equal((await b('/v1/overview')).total, 0);
await b('/console/logout', {});
await b('/v1/overview', undefined, 'GET', 401);
console.log(
  'Sessions, tenant isolation, key revocation, templating, concurrent dispatch, scheduling, mock delivery and inbox filtering passed',
);
for (let i = 0; i < 80; i++) {
  if ((await overview()).events[0]?.deliveries[0]?.status === 'DELIVERED')
    break;
  await delay(1000);
}
assert.equal((await overview()).events[0].deliveries[0].status, 'DELIVERED');
console.log('Digest sent');
