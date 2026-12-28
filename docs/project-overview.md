# Pendlume — Project Overview

Pendlume is a notification infrastructure backend that applications can use to create notifications, maintain user inboxes, stream realtime updates, and process email delivery asynchronously. It supports multiple tenants, allowing each application or organization to manage its own users and notifications.

The TypeScript workspace includes a Fastify API, a delivery and scheduling worker, a developer console, a React SDK, a notification bell and a Vite demo. See the [local setup](../README.md) to run them together.

## Current capabilities

- **Tenant and API key management:** Create tenants and server API keys. Keys are stored as hashes, and authenticated application routes resolve tenant ownership from the key.
- **User management:** Register users using an external ID unique within their tenant, with optional email and name information.
- **Notifications:** Create and retrieve notifications with a title, body, optional category and action URL, and priority. Tenant-scoped idempotency keys prevent duplicate creation when requests are retried.
- **Inbox:** List notifications with cursor pagination and filters, count unread items, mark items read or unread, mark all read, and archive items.
- **Realtime updates:** Publish inbox changes through Redis Pub/Sub and forward them to authenticated clients using Server-Sent Events (SSE).
- **Asynchronous email:** Queue delivery work in BullMQ, track delivery status and attempts, and retry temporary failures. The current mock provider logs metadata without sending real email.
- **Preferences and do-not-disturb:** Store category and channel preferences and timezone-aware DND windows. Email delivery checks these settings before enqueueing and again before sending.
- **Digest settings:** Store daily or weekly email digest preferences. The worker groups eligible emails by local day or week.

## Architecture and notification flow

```mermaid
flowchart LR
  Client[Application backend] --> API[Fastify API]
  API --> DB[(PostgreSQL / Prisma)]
  API --> PubSub[Redis Pub/Sub]
  PubSub --> SSE[Authenticated SSE stream]
  API --> Queue[BullMQ / Redis]
  Queue --> Worker[Delivery worker]
  Worker --> DB
  Worker --> Provider[SMTP, web push, Expo or mock]
```

1. An application calls the API with a server API key and a tenant user's external ID.
2. The API validates the request and creates the notification and its email delivery record together in PostgreSQL.
3. Email preferences and DND determine whether immediate delivery is allowed. Suppressed email remains observable through its delivery record, while the notification stays in the inbox. A missing email address produces a failed delivery.
4. The API publishes a realtime event and queues eligible email delivery work without waiting for the email provider.
5. The worker loads current database records, checks preferences again, invokes the provider, and updates delivery status. Temporary failures can be retried for up to three total attempts.

PostgreSQL is the source of truth. Redis provides transient realtime transport and queue infrastructure through separate connections. A realtime publish failure does not undo a successful database write. Queue insertion is not atomic with the database transaction; enqueue failures are recorded as failed deliveries when possible, and there is no transactional outbox yet.

## Technology stack

| Area                      | Technology                                  |
| ------------------------- | ------------------------------------------- |
| Runtime and language      | Node.js 24, TypeScript                      |
| HTTP API                  | Fastify, Zod request validation             |
| Database                  | PostgreSQL, Prisma ORM and migrations       |
| Messaging and jobs        | Redis, ioredis, BullMQ                      |
| Realtime transport        | Server-Sent Events                          |
| Workspace and development | pnpm, tsx, Docker Compose                   |
| Verification              | Vitest, ESLint, Prettier, TypeScript checks |

## Repository structure

```text
apps/api/src/
  app.ts           Fastify application assembly
  index.ts         API entry point
  worker.ts        Worker entry point
  routes/          Tenant, auth, user, notification, inbox, and preference APIs
  plugins/         API key authentication
  modules/         API key and pagination helpers
  realtime/        Redis channels, events, publishing, and subscriptions
  queues/          BullMQ email queue integration
  delivery/        Email provider interface and worker processing
  preferences/     Preference validation and DND decisions
  *.test.ts        API, delivery, and preference tests
prisma/
  schema.prisma    Database models and constraints
  migrations/      Versioned database changes
docs/              Project documentation
docker-compose.yml Local PostgreSQL and Redis services
.env.example       Example development configuration
```

The main data models are `Tenant`, `ApiKey`, `User`, `Notification`, `Delivery`, `Preference`, and `DigestPreference`. Notifications belong to both a tenant and a user; delivery records track the outcome of each notification channel.

## API surface

| Route group                                        | Purpose                                                                      |
| -------------------------------------------------- | ---------------------------------------------------------------------------- |
| `/health`                                          | Basic API health response                                                    |
| `/v1/tenants` and `/v1/tenants/:tenantId/api-keys` | Provision tenants and server keys                                            |
| `/v1/auth/me`                                      | Inspect the authenticated tenant                                             |
| `/v1/users`                                        | Register tenant users                                                        |
| `/v1/notifications`                                | Create and retrieve notifications                                            |
| `/v1/inbox`                                        | List items, manage read/archive state, count unread items, and stream events |
| `/v1/deliveries/:id`                               | Inspect a delivery's status                                                  |
| `/v1/preferences`                                  | Manage channel/category rules, DND, and digest settings                      |

Provisioning requires a setup secret. Server keys authorize tenant operations. Signed 15-minute browser tokens grant inbox access for one user, including SSE and inbox actions.

## Local development

Install Node.js 24, pnpm 10 (the repository pins pnpm 10.12.1), and Docker with Compose. From the repository root, create `.env` from `.env.example` if it does not already exist, then run:

```sh
corepack pnpm install
docker compose up -d --wait
corepack pnpm exec prisma migrate deploy
corepack pnpm exec prisma generate
corepack pnpm dev
```

Start the worker in a separate terminal:

```sh
corepack pnpm dev:worker
```

The API defaults to `http://localhost:3000`, with a health endpoint at `/health`. Configuration includes `DATABASE_URL`, `REDIS_URL`, `HOST`, `PORT`, `NODE_ENV`, `EMAIL_PROVIDER`, and `EMAIL_FROM`. Email supports mock and SMTP providers.

Available verification commands are `corepack pnpm lint`, `corepack pnpm typecheck`, `corepack pnpm test`, `corepack pnpm format:check`, and `corepack pnpm build`. After building, use `corepack pnpm start` and `corepack pnpm worker` to run the compiled processes.

## Implementation boundaries

Each account owns one workspace. Push delivery requires subscriptions or Expo tokens. The worker records provider acceptance and retries transient failures. Database commits, queue insertion and provider delivery are separate operations. Monitor failed and pending records, particularly after outages. The dashboard shows recent activity and aggregate counts.

See the [README](../README.md) for endpoint details and development phases, and the [architecture notes](architecture.md) for additional implementation context.
