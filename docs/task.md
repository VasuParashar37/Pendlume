You are working on my existing project: Pendlume.

PHASES 1–6 ARE COMPLETE AND VERIFIED.

Implement ONLY PHASE 7:
REACT SDK + EMBEDDABLE NOTIFICATION BELL + DEMO APP + SECURE BROWSER AUTHENTICATION.

IMPORTANT:
- Inspect the existing repository before changing anything.
- Preserve all Phase 1–6 functionality.
- Reuse existing API, auth, SSE, notification, preference, and TypeScript patterns.
- Do not rewrite working backend code unnecessarily.
- Keep this phase small, clean, production-conscious, and easy to explain in an SDE interview.
- Do NOT implement Phase 8+ features.
- Do NOT expose server API keys to browser code.
- Do NOT add AI, dashboard, push notifications, webhooks, Kafka, microservices, or Kubernetes.

==================================================
CURRENT PROJECT
==================================================

Pendlume is a multi-tenant notification infrastructure platform.

Current architecture:

Client App
    ↓
Pendlume API
    ↓
PostgreSQL
    ├── Redis Pub/Sub → SSE
    └── Delivery → BullMQ → Worker → Email

Completed:

PHASE 1:
- Node.js
- TypeScript
- Fastify
- PostgreSQL
- Prisma
- Redis
- Docker Compose
- tests/tooling

PHASE 2:
- Tenant
- API keys
- Bearer authentication
- tenant isolation

PHASE 3:
- User
- Notification
- Inbox
- unread count
- read/unread
- read-all
- archive
- pagination
- idempotency

PHASE 4:
- Redis Pub/Sub
- SSE
- tenant/user scoped realtime events
- heartbeat
- disconnect cleanup

PHASE 5:
- Delivery
- BullMQ
- email queue
- worker
- mock email provider
- retries
- failed jobs
- delivery status

PHASE 6:
- Preference
- DND
- DigestPreference
- email suppression
- timezone-aware DND

Current SSE endpoint:

GET /v1/inbox/stream?userId=<user-id>

Current SSE authentication uses the server Bearer API key.

IMPORTANT:
That server API key MUST NOT be exposed to a browser.

==================================================
PHASE 7 GOAL
==================================================

Turn Pendlume into a usable React client product.

Build:

1. Browser-safe authentication/token flow
2. React SDK
3. NotificationBell component
4. Notification inbox UI
5. Real-time SSE integration
6. Demo React application

Desired developer experience:

Customer backend:
    ↓
uses secret server API key
    ↓
requests short-lived user token
    ↓
returns token to customer's frontend
    ↓
Pendlume React SDK
    ↓
SSE + inbox APIs
    ↓
NotificationBell

The customer browser should NEVER know the server API key.

==================================================
1. BROWSER AUTHENTICATION DESIGN
==================================================

Introduce a short-lived signed user token specifically for browser usage.

Purpose:

Allow the browser SDK to authenticate as:

tenant + user

without receiving the tenant's server API key.

The token should contain at minimum:

- tenantId
- userId
- issued-at
- expiration

Use a secure signing secret stored ONLY on the server.

Do NOT use the existing server API-key secret as the browser token itself.

Do NOT expose signing secrets to frontend code.

Use a standard signed token approach already compatible with the project's dependencies/patterns.

If adding a JWT library is appropriate, use a well-maintained package.

Keep the implementation simple.

==================================================
2. TOKEN LIFETIME
==================================================

Use a short expiration.

For example:

15 minutes

or another reasonable short lifetime.

Make it configurable through environment variables if useful.

Example:

BROWSER_TOKEN_TTL=15m

Do not create refresh tokens in this phase.

The SDK can reconnect/obtain a fresh token through the customer's backend when necessary.

==================================================
3. TOKEN GENERATION ENDPOINT
==================================================

Add an authenticated server-to-server endpoint.

For example:

POST /v1/auth/user-token

Request:

{
  "userId": "user_123"
}

Authentication:

Authorization: Bearer <SERVER_API_KEY>

Flow:

server API key
    ↓
resolve tenant
    ↓
verify user belongs to tenant
    ↓
generate short-lived browser token
    ↓
return token

Response:

{
  "token": "...",
  "expiresAt": "..."
}

IMPORTANT:

- Never accept tenantId as authorization.
- tenant comes from the authenticated API key.
- user must belong to that tenant.
- never expose server API key in response.
- token must be scoped to exactly one tenant/user.

==================================================
4. BROWSER TOKEN AUTHENTICATION
==================================================

Add authentication support for browser-token requests.

The browser token must be accepted only for browser-safe operations.

It should allow:

- inbox retrieval
- unread count
- read
- unread
- read-all
- archive
- SSE stream

It must NOT allow:

- tenant creation
- API-key creation
- notification creation
- arbitrary admin operations
- delivery management
- other server-to-server functionality

Create a clear auth distinction:

SERVER API KEY
→ server/admin operations

BROWSER USER TOKEN
→ one specific user's client operations

Do not weaken existing API-key authentication.

==================================================
5. SSE AUTHENTICATION
==================================================

Update SSE authentication so browser clients can safely connect.

Current:

Authorization: Bearer <server API key>

Future browser flow:

Authorization: Bearer <short-lived user token>

The SSE endpoint should derive:

tenantId
userId

from the authenticated browser token.

Do NOT trust userId from the query string when using a browser token.

Preferred browser request:

GET /v1/inbox/stream

The authenticated token determines the user.

For backward compatibility, preserve the existing server-side API-key behavior if practical.

Do not break existing Phase 4 tests.

==================================================
6. BROWSER-TOKEN API AUTH
==================================================

Allow browser tokens to access only the required user-scoped endpoints.

Potentially:

GET /v1/inbox
GET /v1/inbox/unread-count
PATCH /v1/inbox/:id/read
PATCH /v1/inbox/:id/unread
POST /v1/inbox/read-all
PATCH /v1/inbox/:id/archive
GET /v1/inbox/stream

For all of these:

tenant/user scope must come from the authenticated token.

A browser token for:

Tenant A / User A

must NEVER access:

Tenant B
User B

or another user within Tenant A.

==================================================
7. SDK PACKAGE
==================================================

Build the React/browser SDK under:

packages/sdk/

Use TypeScript.

The SDK should provide a small public API.

Do not over-engineer it.

Suggested API:

createPendlumeClient({
  token,
  baseUrl
})

or:

<PendlumeProvider
  token={token}
  baseUrl="..."
>
  ...
</PendlumeProvider>

Choose the approach that best fits the existing monorepo.

The SDK should handle:

- API requests
- SSE connection
- notification state
- unread count
- read/unread
- archive
- read-all
- reconnect

==================================================
8. SDK STATE
==================================================

The client should maintain:

- notifications
- unreadCount
- connection status
- loading state
- error state

Possible connection states:

CONNECTING
CONNECTED
DISCONNECTED
ERROR

Keep state management simple.

Do not add Redux or another large state-management library.

React Context/hooks is sufficient.

==================================================
9. SDK API METHODS
==================================================

Expose simple methods such as:

getInbox()
getUnreadCount()
markAsRead(notificationId)
markAsUnread(notificationId)
markAllAsRead()
archive(notificationId)

And realtime connection handling.

If using React hooks, expose something like:

useNotifications()

The exact API can follow the repository's architecture.

Keep the public SDK surface small.

==================================================
10. REAL-TIME SSE
==================================================

The SDK should connect to:

GET /v1/inbox/stream

using the browser token.

Handle events:

notification.created
notification.read
notification.unread
notification.archived
notification.read_all

When an event arrives:

notification.created
→ add/update notification
→ update unread count

notification.read
→ update local notification
→ decrement/update unread count safely

notification.unread
→ update local state

notification.archived
→ update/remove from visible inbox

notification.read_all
→ mark local notifications as read
→ set unread count appropriately

Do not blindly increment/decrement counts if doing so could create incorrect state.

When uncertain, refetch unread count.

==================================================
11. SSE RECONNECT
==================================================

Implement basic reconnect behavior.

If SSE disconnects:

- update connection state
- retry after a small delay
- avoid aggressive infinite reconnect loops

Use a reasonable backoff.

Example:

1s
2s
4s
8s
maximum around 30s

Reset the retry delay after successful connection.

Clean up the EventSource when the React component/provider unmounts.

Do not create duplicate SSE connections.

==================================================
12. TOKEN EXPIRATION
==================================================

The SDK must recognize token expiration.

Do not attempt to refresh automatically because refresh-token infrastructure is NOT part of Phase 7.

When the token expires:

- stop/reconnect appropriately
- expose an authentication error/state
- allow the host application to provide a fresh token

Do not silently invent a token-refresh mechanism.

==================================================
13. NOTIFICATION BELL COMPONENT
==================================================

Build:

NotificationBell

under:

packages/ui/

It should be reusable.

Example:

<NotificationBell />

or:

<NotificationBell
  position="top-right"
/>

Keep props minimal.

Do not build a giant design system.

==================================================
14. BELL UI
==================================================

The component should provide:

🔔 bell icon

with:

- unread badge
- click opens inbox/popover
- click outside closes
- loading state
- empty state
- error state

Example conceptual UI:

┌───────────────────────────────┐
│ 🔔 3                          │
└───────────────────────────────┘

Click:

┌──────────────────────────────────┐
│ Notifications              3     │
├──────────────────────────────────┤
│ 🔵 Your report is ready          │
│    2 minutes ago                 │
│                                  │
│ 🟢 Payment successful             │
│    10 minutes ago                │
│                                  │
│    Mark all as read              │
└──────────────────────────────────┘

==================================================
15. NOTIFICATION ITEM
==================================================

Each notification should show:

- title
- body
- relative timestamp
- unread/read state
- optional category
- optional actionUrl

Clicking a notification:

- mark it read
- if actionUrl exists, navigate/open it appropriately

Do not execute arbitrary URLs unsafely.

Use normal browser navigation.

==================================================
16. INBOX BEHAVIOR
==================================================

The inbox should:

- load newest notifications
- show unread state
- support mark as read
- support mark as unread
- support archive
- support mark all as read
- display unread count

Use the existing backend pagination if needed.

Do not implement infinite scrolling unless it is simple and naturally fits.

A basic "Load more" is acceptable.

==================================================
17. STYLING
==================================================

Use the existing frontend stack/conventions.

If Tailwind is already configured, use Tailwind.

Otherwise use a minimal styling approach consistent with the repository.

Do not add a large UI framework.

The component should be reasonably polished but simple.

Focus on functionality.

==================================================
18. DEMO APPLICATION
==================================================

Build/update:

apps/demo/

The demo should demonstrate the entire system.

It should contain:

- a simple app page
- NotificationBell
- notification list/state
- unread badge
- connection status if useful
- buttons/actions for testing

The demo should make the project visually demonstrable.

==================================================
19. DEMO AUTH FLOW
==================================================

Because server API keys must not be exposed:

The demo should use a small server-side mechanism to obtain the browser token.

Preferred flow:

Demo server
    ↓
server API key from environment
    ↓
POST /v1/auth/user-token
    ↓
short-lived browser token
    ↓
React app
    ↓
SDK

The secret API key must remain in server-side environment variables.

Never put it in:

- Vite client environment
- React source
- browser localStorage
- browser sessionStorage
- URL
- query parameter

==================================================
20. DEMO CONFIGURATION
==================================================

Provide safe environment examples.

For example:

Server-side:

PENDLUME_SERVER_API_KEY=...

Browser-safe:

PENDLUME_BROWSER_TOKEN=...

But preferably obtain the token dynamically through the demo backend rather than hardcoding it into the frontend.

Document clearly which environment variables are server-only.

==================================================
21. CORS
==================================================

If the demo runs on a different origin from the API:

Configure CORS safely.

Do NOT use unrestricted:

Access-Control-Allow-Origin: *

if credentials/secrets are involved.

Use explicit development origin(s).

Do not weaken API security globally just to make the demo work.

==================================================
22. SECURITY REQUIREMENTS
==================================================

MANDATORY:

Never expose:

- server API keys
- API-key hashes
- JWT signing secret
- Redis credentials
- provider credentials

to browser code.

Browser token must be:

- short-lived
- user-scoped
- tenant-scoped
- limited to user-safe endpoints

Validate token expiration.

Validate tenant/user relationship.

Prevent cross-user access.

Prevent cross-tenant access.

Do not trust userId supplied by browser when token already identifies the user.

==================================================
23. BACKEND COMPATIBILITY
==================================================

Do not break existing endpoints.

Existing server API-key clients must continue working.

Existing Phase 4 SSE tests must continue working.

Existing Phase 5 delivery tests must continue working.

Existing Phase 6 preference/DND tests must continue working.

All existing tests must pass.

==================================================
24. TESTING
==================================================

Add Phase 7 tests.

BACKEND AUTH:

1. Valid server API key can generate browser token.

2. Invalid server API key cannot generate browser token.

3. User from another tenant cannot be tokenized.

4. Browser token contains correct tenant/user scope.

5. Expired browser token is rejected.

6. Browser token cannot access admin endpoints.

7. Browser token can access allowed inbox endpoints.

8. Browser token cannot access another user's inbox.

SSE:

9. Browser token can connect to SSE.

10. Browser token receives notification.created.

11. Browser token receives read/unread/archive events.

12. Browser token cannot receive another user's events.

13. Existing server API-key SSE behavior still works if retained.

SDK:

14. SDK loads inbox.

15. SDK loads unread count.

16. markAsRead updates backend/local state.

17. markAsUnread works.

18. markAllAsRead works.

19. archive works.

20. SSE notification updates local state.

21. reconnect behavior does not create duplicate connections.

22. cleanup closes SSE connection.

UI:

23. NotificationBell renders.

24. unread badge renders.

25. clicking bell opens/closes inbox.

26. empty state works.

27. notification click marks read.

28. mark-all-as-read works.

Use mocked API/SSE where appropriate.

Do not make tests dependent on an actual browser service unless necessary.

==================================================
25. BUILD / PACKAGE TESTING
==================================================

Ensure:

- packages/sdk builds
- packages/ui builds
- apps/demo builds
- API still builds
- TypeScript strict checks pass
- lint passes
- tests pass

Use the existing monorepo package manager/workspace conventions.

Do not introduce unnecessary dependencies.

==================================================
26. DOCUMENTATION
==================================================

Update README/docs with:

1. Browser authentication architecture
2. How server API key differs from browser token
3. SDK usage
4. NotificationBell usage
5. SSE behavior
6. Demo setup

Show conceptual example:

Server:

server API key
    ↓
POST /v1/auth/user-token
    ↓
browser token

React:

<PendlumeProvider token={token}>
  <NotificationBell />
</PendlumeProvider>

Do not document real secrets.

==================================================
27. DO NOT IMPLEMENT
==================================================

DO NOT implement:

- Phase 8 dashboard
- developer portal
- API-key management UI
- analytics dashboard
- Phase 9 push notifications
- FCM
- web push
- SMS
- webhooks
- AI
- LLM
- RAG
- embeddings
- pgvector
- AI agents
- Kafka
- microservices
- Kubernetes
- refresh tokens
- complex OAuth
- advanced design system
- infinite scrolling if unnecessary
- production CDN/deployment setup

==================================================
28. DEFINITION OF DONE
==================================================

Phase 7 is complete when:

✓ Browser-safe user token exists
✓ token is short-lived
✓ token is tenant/user scoped
✓ server API key remains server-only
✓ browser token can access only user-safe endpoints
✓ SSE accepts browser token
✓ existing server authentication remains functional
✓ SDK package exists
✓ SDK can load inbox
✓ SDK can load unread count
✓ SDK supports read/unread/archive/read-all
✓ SDK handles SSE
✓ SDK handles reconnect
✓ SDK cleans up SSE connections
✓ NotificationBell exists
✓ unread badge works
✓ inbox/popover works
✓ notification actions work
✓ empty/loading/error states exist
✓ demo application works
✓ demo does not expose server API key
✓ cross-user access is blocked
✓ cross-tenant access is blocked
✓ Phase 1–6 tests still pass
✓ Phase 7 tests pass
✓ API builds
✓ SDK builds
✓ UI builds
✓ demo builds
✓ lint passes
✓ typecheck passes
✓ documentation updated
✓ no Phase 8+ features implemented

==================================================
29. FINAL RESPONSE
==================================================

After implementation, give me a concise report using EXACTLY:

1. PHASE 7 STATUS
   - Complete / incomplete

2. BROWSER AUTH
   - token mechanism
   - expiry
   - security scope

3. SDK
   - package
   - public API
   - SSE behavior

4. NOTIFICATION BELL
   - features
   - UI behavior

5. DEMO APP
   - what it demonstrates
   - how authentication works

6. BACKEND CHANGES
   - endpoints added/modified

7. SECURITY
   - server key handling
   - browser token isolation
   - tenant/user isolation

8. FILES CREATED/MODIFIED
   - path → purpose

9. TEST RESULTS
   - passed/failed
   - API build
   - SDK build
   - UI build
   - demo build
   - lint
   - typecheck

10. MANUAL VERIFICATION
   - easiest VS Code-based verification
   - no PowerShell-specific instructions
   - beginner-friendly
   - explain how to visually verify NotificationBell + realtime updates

11. ISSUES / WARNINGS
   - only actual issues

12. PHASE 8 READY?
   - yes/no
   - one sentence describing Phase 8

IMPORTANT:
- Implement the work; do not merely describe it.
- Inspect existing code first.
- Preserve Phase 1–6 behavior.
- Do not ask unnecessary questions.
- Do not repeat this prompt.
- Do not start Phase 8.
- Do not add AI.
- Keep implementation as small as possible while satisfying the requirements.