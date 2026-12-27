# NotifAI

A notification infrastructure platform for applications. NotifAI provides a tenant-scoped API and an embeddable user inbox, built incrementally as a TypeScript modular monolith.

## Phase 7 browser SDK and demo

Browser clients use a signed 15-minute user token. A customer backend keeps its server API key private, calls `POST /v1/auth/user-token` with `{ "userId": "<NotifAI user UUID>" }`, and passes only the returned `token` to React. The API derives tenant and user from that token for inbox reads, inbox actions, and SSE. Server keys continue to work on existing routes. Browser tokens cannot create notifications or manage deliveries, tenants, or keys.

```tsx
import { NotifAIProvider } from '@notifai/sdk';
import { NotificationBell } from '@notifai/ui';

<NotifAIProvider token={token} baseUrl="https://your-notifai-api.example">
  <NotificationBell />
</NotifAIProvider>;
```

`useNotifications()` exposes notifications, unread count, connection status, loading/error state, pagination, and read/unread/archive/read-all actions. The SDK streams events over authenticated `fetch`, reconnects with backoff, and stops on token expiry. The host backend must supply a fresh token; no refresh token is stored by the SDK. The bell includes an unread badge, popover, item actions, and loading/empty/error states.

Set `BROWSER_TOKEN_SECRET` to a random server-only value of at least 32 bytes. Tenant and key provisioning now requires a separate `ADMIN_SETUP_SECRET` of at least 32 bytes in the `x-notifai-admin-secret` request header. Neither secret belongs in browser code.

The demo runs locally on `127.0.0.1:5173`. Its Vite development server reads `NOTIFAI_SERVER_API_KEY`, `NOTIFAI_DEMO_USER_ID`, and `NOTIFAI_DEMO_EXTERNAL_ID` from the repository root `.env`, exchanges the server key for a user token, and provides a server-side button action to create sample notifications. The frontend receives only the user token. Add those three values to `.env` after creating a tenant, key, and user, then run the API (`corepack pnpm dev`), optional email worker (`corepack pnpm dev:worker`), and demo (`corepack pnpm --filter @notifai/demo dev`) in separate terminals. Open `http://127.0.0.1:5173`, click the bell, then use **Send demo notification** to see the unread badge and inbox update through SSE.

For a fresh local setup, copy `.env.example` to `.env`, replace `BROWSER_TOKEN_SECRET` and `ADMIN_SETUP_SECRET` with separate random strings of at least 32 bytes, start PostgreSQL and Redis with `docker compose up -d --wait`, and run `corepack pnpm exec prisma migrate deploy` followed by `corepack pnpm exec prisma generate`. Start the API, then create a tenant and initial key in a terminal:

```sh
curl -X POST http://127.0.0.1:3000/v1/tenants -H "x-notifai-admin-secret: $ADMIN_SETUP_SECRET" -H 'Content-Type: application/json' -d '{"name":"Demo","slug":"demo"}'
curl -X POST http://127.0.0.1:3000/v1/tenants/TENANT_UUID/api-keys -H "x-notifai-admin-secret: $ADMIN_SETUP_SECRET" -H 'Content-Type: application/json' -d '{"name":"Demo backend"}'
curl -X POST http://127.0.0.1:3000/v1/users -H "Authorization: Bearer $NOTIFAI_SERVER_API_KEY" -H 'Content-Type: application/json' -d '{"externalId":"demo-user","email":"demo@example.com"}'
```

Replace `TENANT_UUID` with the first response's `id`; put the second response's one-time `secret` in `NOTIFAI_SERVER_API_KEY` in `.env`. Put the user response's `id` in `NOTIFAI_DEMO_USER_ID` and `demo-user` in `NOTIFAI_DEMO_EXTERNAL_ID`. Export `ADMIN_SETUP_SECRET` and `NOTIFAI_SERVER_API_KEY` in the terminal before running these `curl` commands. Restart the demo server after editing `.env`. Keep this development server bound to localhost; its helper routes are for a local demo, not public hosting.

Use `corepack pnpm build`, `corepack pnpm --filter @notifai/sdk build`, `corepack pnpm --filter @notifai/ui build`, and `corepack pnpm --filter @notifai/demo build` to build the packages. The demo's token and notification helper routes are development-only; the production build is static and requires the host application to supply a token and API connection.

## Architecture

```mermaid
flowchart LR
  Client[Client application] --> API[Fastify API]
  API --> PG[(PostgreSQL via Prisma)]
  API --> Redis[(Redis Pub/Sub)]
  Redis --> SSE[SSE client]
```

Tenant context comes from the authenticated server API key. User external IDs are unique inside a tenant. Notifications have both tenant and user ownership, and database constraints enforce tenant-scoped idempotency.

## Phase 3 API

All routes below require `Authorization: Bearer <server-api-key>`.

| Method  | Endpoint                                                            | Purpose                                                        |
| ------- | ------------------------------------------------------------------- | -------------------------------------------------------------- |
| `POST`  | `/v1/users`                                                         | Create a tenant user by external ID                            |
| `POST`  | `/v1/notifications`                                                 | Create a notification for a tenant user                        |
| `GET`   | `/v1/notifications/:id`                                             | Retrieve a notification within the key's tenant                |
| `GET`   | `/v1/inbox?userId=...&cursor=...&limit=...&status=...&category=...` | List inbox items, newest first                                 |
| `GET`   | `/v1/inbox/unread-count?userId=...`                                 | Count non-archived unread items                                |
| `PATCH` | `/v1/inbox/:id/read`                                                | Mark an item read                                              |
| `PATCH` | `/v1/inbox/:id/unread`                                              | Mark an item unread                                            |
| `POST`  | `/v1/inbox/read-all`                                                | Mark a user's active unread items read (`{ "userId": "..." }`) |
| `PATCH` | `/v1/inbox/:id/archive`                                             | Archive an item                                                |

`POST /v1/notifications` accepts `externalUserId`, `title`, and `body`; it may also include `category`, `actionUrl`, `priority`, and `idempotencyKey`. Reusing an idempotency key within the same tenant returns the original notification. PostgreSQL's `(tenantId, idempotencyKey)` unique constraint handles simultaneous retries; the same key can be used by another tenant.

Inbox pagination uses an opaque cursor containing `createdAt` and `id`, ordered newest first. Use the returned `nextCursor` for the next request; it is `null` when no more items remain. Archived notifications are excluded by default.

Invalid request data returns `400`, missing or invalid API keys return `401`, duplicate user external IDs return `409`, and resources outside the authenticated tenant return `404`.

## Setup and verification

Prerequisites: Node.js 20+, Corepack/pnpm 10, and PostgreSQL (Docker Compose is available for local services).

```powershell
Copy-Item .env.example .env
corepack pnpm install
docker compose up -d --wait
corepack pnpm exec prisma migrate deploy
corepack pnpm exec prisma generate
corepack pnpm format:check
corepack pnpm lint
corepack pnpm typecheck
corepack pnpm test
corepack pnpm build
corepack pnpm start
```

The API listens on `http://localhost:3000`; `GET /health` returns `{ "status": "ok" }`. Phase 3 tests use Fastify's in-process `inject` API and Vitest. Stop the API with Ctrl+C and services with `docker compose down`.

## Phase 4 realtime

After a successful PostgreSQL write, the API publishes a small event to Redis Pub/Sub; an authenticated SSE stream forwards events to connected consumers. PostgreSQL remains the source of truth, Redis is transient transport, and a Redis publish failure is logged without failing the successful API write.

GET /v1/inbox/stream?userId=<user-id> requires the existing Bearer server API key and verifies that user belongs to the key's tenant. Events: notification.created, notification.read, notification.unread, notification.archived, and notification.read_all. Channels use notifai:{tenantId}:user:{userId}. The stream sends heartbeat comments and removes subscriptions on disconnect.

Native browser EventSource does not support custom Authorization headers. Never put a server key in browser code or the stream URL. A future browser SDK should use a short-lived signed token scoped to tenant, user, and expiry.

## Earlier phases and next work

Phase 1 established the workspace, API shell, Prisma, PostgreSQL, and Redis Compose services. Phase 2 added tenants and hashed server API keys. Phase 3 adds tenant users, notifications, inbox actions, pagination, and idempotency. Phase 4 adds Redis Pub/Sub and authenticated SSE realtime delivery.

## Phase 5 async email delivery

A notification and its EMAIL Delivery row are created together in PostgreSQL. If the user has no email, the delivery is recorded as FAILED with a reason and no job is queued. Otherwise the API enqueues only deliveryId and notificationId in the notification-email BullMQ queue and returns without waiting for email sending.

The worker loads current notification and user data from PostgreSQL, then uses the EmailProvider interface. The local mock provider logs metadata only; it sends no real email. BullMQ retries temporary errors up to three attempts with exponential backoff starting at one second. Permanent provider errors stop retries. Final failed jobs remain in BullMQ for inspection, and Delivery records FAILED with the final error. Delivery status can be read at GET /v1/deliveries/:id by an API key belonging to the notification's tenant.

PostgreSQL remains the source of truth; Redis carries both Phase 4 Pub/Sub messages and Phase 5 BullMQ jobs using separate connections. If job enqueueing fails, the notification remains created and its delivery is recorded as FAILED when possible. There is no transactional outbox in this phase.

For local development, run the API and worker in separate VS Code terminals: corepack pnpm dev and corepack pnpm dev:worker. Build and run the worker with corepack pnpm build and corepack pnpm worker. Configure EMAIL_PROVIDER=mock and EMAIL_FROM in .env; no email credentials are needed.

## Phase 6 preferences, DND, and digest foundation

Preferences are stored per user and category. Missing channel preferences default to enabled for IN_APP and EMAIL; explicit rows override that default. Categories are free-form strings, with uncategorized notifications evaluated as `default`. Preferences are accessed only after verifying the user belongs to the API key tenant.

`PUT /v1/preferences` updates one `{ userId, category, channel, enabled }` rule; `GET /v1/preferences?userId=...` lists stored rules and effective defaults. Disabling EMAIL suppresses only the external email attempt. The notification remains in PostgreSQL, inbox, and realtime flow; its EMAIL Delivery is marked `SUPPRESSED` with a reason and is not queued.

DND can be configured with `PUT /v1/preferences/dnd` and read with `GET /v1/preferences/dnd?userId=...`. Its `enabled`, `startTime`, `endTime`, and IANA `timezone` settings support windows crossing midnight. DND never deletes inbox notifications. While active, immediate email is suppressed and recorded; this phase does not schedule a later send. The worker checks preferences and DND again immediately before sending, so settings changed after enqueueing are respected.

Digest configuration uses `PUT /v1/preferences/digest` and `GET /v1/preferences/digest?userId=...`; it stores enabled, DAILY/WEEKLY frequency, EMAIL channel, preferred local time, and timezone. Digest generation, scheduling, and sending are not implemented yet.

Delivery decision flow: Notification ? preference check ? DND check ? Delivery/BullMQ when allowed ? worker rechecks ? email. PostgreSQL remains authoritative; `SUPPRESSED` is a terminal observable result for this phase.
