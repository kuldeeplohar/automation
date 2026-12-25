# Automation Panel

A multi-tenant panel for publishing, scheduling, AI content and comment/message automation on Facebook Pages and Instagram professional accounts, using **only official Meta APIs** (Graph API on `graph.facebook.com`). Each user connects their **own** Meta Business app with a System User token ("bring your own app").

> Status: all 8 build phases are implemented and covered by automated tests (see [Build phases](#build-phases)). Real Meta, OpenAI, S3/R2 and SMTP accounts were **not** used: tests run against mocks. Check [Before going live](#before-going-live).

What this panel will never do: ask for Facebook or Instagram passwords, automate a browser, scrape, use private APIs, auto-like or auto-follow, send mass or cold DMs, post to Groups or personal profiles, or sell engagement.

## Contents

- [Stack](#stack) · [Local setup](#local-setup) · [Environment](#environment) · [Scripts](#scripts)
- [Architecture](#architecture) · [Worker](#worker) · [Testing](#testing)
- [Deployment](#deployment) · [Meta dashboard](#meta-dashboard) · [OpenAI](#openai)
- [Security notes](#security-notes) · [Key rotation](#key-rotation) · [Backup](#backup)
- [Build phases](#build-phases) · [Differences from the brief](#differences-from-the-brief) · [Before going live](#before-going-live)

## Stack

Next.js 16.4 (App Router, `proxy.ts`) · TypeScript strict · MongoDB replica set + Mongoose (repositories only) · Tailwind CSS 4 · Radix primitives (shadcn-style components) · React Hook Form + Zod · TanStack Query · Recharts · a MongoDB job collection and a separate worker process (no Redis) · S3 or Cloudflare R2 · sharp and ffprobe · official `openai` SDK (Responses API) · Vitest, MSW, mongodb-memory-server, Playwright + axe · Docker Compose.

## Local setup

Requirements: Node.js 22.12+ and a MongoDB **replica set** (transactions need one).

```bash
npm install
cp .env.example .env
npm run keys:generate -- 1        # paste the output into ENCRYPTION_KEYS
```

MongoDB, pick one:

- **MongoDB Atlas** (any tier is a replica set): put its connection string in `MONGODB_URI`.
- **No Docker or local MongoDB:** `npm run db:dev` starts a single-node replica set on `127.0.0.1:27018` with data in `~/.automation-dev-mongo` (or `DEV_MONGO_DBPATH`). Use `MONGODB_URI=mongodb://127.0.0.1:27018/automation?replicaSet=rs0`.
- **Docker:** `docker compose up -d mongo` (see [Deployment](#deployment)).
- **Your own mongod:** start it with `--replSet rs0` and run `rs.initiate()` once.

Then:

```bash
npm run db:migrate                                 # indexes + default plans
ADMIN_PASSWORD='…' npm run seed:admin -- --email you@example.com --name "Your Name"
npm run dev                                        # http://localhost:3000
npm run worker                                     # second terminal: publishing, webhooks, autopilot
```

In development:

- Without SMTP, set `MAIL_DEV_OUTBOX=true`: verification and reset emails are written to `.dev-mail/*.html` (never to logs).
- Without S3, media is stored on local disk (`DEV_MEDIA_DIR`, default `~/.automation-dev-media`) and served from `/api/media/local/…`. Meta cannot fetch `localhost`, so real publishing needs S3/R2 and a public `MEDIA_PUBLIC_URL` (or a tunnel).

## Environment

Every variable is validated at start-up (`src/shared/env.ts`); the app refuses to start if one is wrong. `.env.example` documents each one.

| Variable | Notes |
|---|---|
| `APP_URL` | Public URL, no trailing slash. **https in production.** Webhook and data-deletion URLs are built from it |
| `MONGODB_URI` | Replica set connection string |
| `ENCRYPTION_KEYS`, `ENCRYPTION_ACTIVE_KEY_VERSION` | AES-256-GCM keys, `v1:<base64>,v2:<base64>`. See [Key rotation](#key-rotation) |
| `META_GRAPH_VERSION` | Default `v26.0` (still supported; `v27.0` is the latest at the time of writing) |
| `OPENAI_API_KEY`, `OPENAI_BASE_URL` | Optional: an admin can store the key encrypted in Admin → AI instead |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | Required in production. For R2 set `S3_ENDPOINT=https://<account>.r2.cloudflarestorage.com`, `S3_REGION=auto` |
| `MEDIA_PUBLIC_URL` | https base URL Meta downloads media from (public bucket domain or CDN) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | Required in production |
| `TRUST_PROXY_HOPS` | Number of reverse proxies in front of the app (client IP for rate limits) |
| `LOG_LEVEL`, `NEXT_PUBLIC_APP_NAME` | |
| `FFPROBE_PATH`, `DEV_MEDIA_DIR`, `WORKER_ID`, `WORKER_CONCURRENCY` | Optional overrides |

## Scripts

| Script | What it does |
|---|---|
| `npm run dev` / `build` / `start` | Next.js |
| `npm run worker` | Job worker: publishing, webhook processing, autopilot (every 10 min), health checks (hourly) |
| `npm run typecheck` / `lint` / `test` | Checks. `npm run check` runs all of them plus the build |
| `npm run test:e2e` | Playwright end-to-end tests on desktop and phone (Meta and OpenAI mocked) |
| `npm run db:migrate` | Creates indexes and runs pending migrations (`src/server/migrations`) |
| `npm run seed:admin` | Creates an admin. The only way to create one; sign-up always creates `USER` |
| `npm run keys:generate -- <version>` | Prints a new 32-byte encryption key |
| `npm run keys:rotate` | Re-encrypts every stored secret with the active key |
| `npm run health:check` | Checks database and configuration from the command line |
| `npm run db:dev` | Development-only local replica set |

## Architecture

```
Route handler / Server Action -> Zod validation -> Service -> Repository interface -> Mongoose repository
```

```
src/
  app/              routes: (marketing) (auth) (user)/app (admin)/admin, api/
  modules/<name>/   domain/ schemas/ repositories/ services/ components/
                    auth users plans audit connections media posts jobs templates
                    ai settings inbox automations webhooks notifications analytics
  integrations/     meta/ (Graph client, publishers, messaging, webhooks) openai/ storage/ media/ mail/
  server/           composition root, session/actor helpers, action + route wrappers, migrations
  worker/           job runner entry point and handlers
  shared/           env, crypto, db, logger, errors, rate limiting, i18n, UI primitives
  scripts/          CLI: migrate, seed-admin, generate-key, rotate-keys, health-check, dev-mongo
```

Rules, enforced by ESLint (`eslint.config.mjs`):

- Mongoose is imported only by `*.model.ts`, `*.mongo.repository.ts`, `src/shared/db`, the composition root, migrations, scripts and the worker.
- Domain, schema, service and repository code cannot import Next.js, React or the app layer.
- Components get data and Server Actions as props; they never import services or repositories.
- `shared/` and `integrations/` cannot import modules.

Other conventions: tenant repository methods take `workspaceId` and filter by it; admin access uses separately named repositories (`AdminUserRepository`, `AdminConnectionRepository`, …) that never return secrets or message bodies; repositories return plain objects; multi-document writes go through `UnitOfWork`; lists use cursor pagination; every error leaves through `mapError` as `{ error: { code, message, fieldErrors?, requestId } }`.

Key behaviours:

- **Capability engine** (`connections/domain/capability.ts`): each feature per account is `AVAILABLE`, `MISSING_SCOPE`, `NEEDS_ADVANCED_ACCESS`, `UNVERIFIED` or `BLOCKED`, from token scopes, Page tasks, a read-only test and, for messaging, a live test from a person with no role on the app. Locked features are disabled in the UI and refused by services.
- **Never publish twice**: a target is claimed atomically; Instagram containers are polled to `FINISHED`; after an uncertain failure the target goes to `NEEDS_REVIEW` and the worker first looks for a matching live post before retrying.
- **Media rules** are versioned in `media/domain/media-rules.ts` and checked before scheduling.
- **Messaging policy** (`inbox/services/messaging-policy.service.ts`): 24-hour window, one private reply per comment within 7 days, opt-out words, no cold messages, human-agent tag only for human replies.
- **AI**: only brand facts and the brief are used, never invented offers or claims; output is moderated; usage is reserved before the call and refunded on failure.
- **Feature flags** (Admin → Flags) switch off publishing, the AI studio, autopilot or automations platform-wide.

## Worker

The worker (`src/worker/index.ts`) claims jobs from the `jobs` collection with a lease, retries with backoff, and moves jobs to `DEAD` after the last attempt (Admin → Jobs can requeue them). Run one or more workers next to the web app; jobs are claimed atomically, so several workers are safe. On `SIGTERM` the worker stops claiming and lets running jobs finish (allow ~40 s). Give each worker the same environment as the web app; `WORKER_CONCURRENCY` (default 2) sets jobs per process.

## Testing

- `npm test`: unit and integration tests against an in-memory MongoDB replica set. Meta and OpenAI are replaced by MSW handlers (`tests/support/fake-meta.ts`, `fake-openai.ts`); any request that is not mocked fails the test, so tests can never reach the real services.
- `npm run test:e2e`: `e2e/server.ts` starts an in-memory MongoDB, runs migrations, then starts the web app on port 3100 and the worker with `E2E_MOCKS=1`, which installs the same mocks inside both processes (refused when `NODE_ENV=production`). The test signs up, verifies email, connects Meta through the wizard, uploads an image, generates a post in the AI studio, publishes it and waits for the worker, on a desktop and a phone viewport, and runs axe (WCAG 2.2 AA) on key pages. First run: `npx playwright install chromium`.

## Deployment

### Docker Compose (single server)

```bash
cp .env.example .env              # APP_URL (https), ENCRYPTION_KEYS, SMTP_*, S3_*, MEDIA_PUBLIC_URL …
docker compose up -d --build      # mongo (replica set) -> migrate -> web + worker
docker compose run --rm -e ADMIN_PASSWORD='…' web npm run seed:admin -- --email you@example.com --name "You"
```

`MONGODB_URI` is set by the compose file. Put a TLS-terminating reverse proxy (Caddy, nginx, a load balancer) in front of port 3000 and set `TRUST_PROXY_HOPS=1`. Webhooks and Meta media downloads need a public https URL.

### Other hosts

One image (`Dockerfile`) runs everything: `npm start` (web), `npm run worker` (worker), `npm run db:migrate` (run once per release, before the new web version starts). On a platform such as Railway, Render, Fly.io or a VM:

1. MongoDB Atlas (replica set) or the compose `mongo` service with a volume and backups.
2. A web service (`npm start`, port 3000, health check `/api/health`) and a worker service (`npm run worker`, no port) with the same environment.
3. A release step that runs `npm run db:migrate`.
4. S3 or R2 bucket: private writes; public reads (or a CDN) for `MEDIA_PUBLIC_URL`; CORS allowing `PUT` from `APP_URL` for browser uploads.

Serverless hosts can run the web app, but the worker needs a long-running process.

## Meta dashboard

Each **user** does this in their own Business portfolio; the connection wizard shows the same steps, with the exact scopes and Page tasks for the features they pick.

1. **Create the app**: [developers.facebook.com](https://developers.facebook.com/apps) → Create app → type **Business**, owned by your Business portfolio. Note the App ID and App Secret (App settings → Basic).
2. **Privacy and data deletion**: in App settings → Basic, set the Privacy Policy URL (`<APP_URL>/privacy`) and the **Data deletion callback URL** the wizard shows (`<APP_URL>/api/meta/data-deletion/<key>`).
3. **System User**: business.facebook.com → Settings → Users → System users → add an Admin system user. Assign assets: the app, the Facebook Page (with the tasks the wizard lists) and the Instagram account.
4. **Token**: Generate new token → pick the app → expiry **Never** → tick the scopes the wizard lists → paste it into the wizard with the App ID and App Secret. The panel checks it with `debug_token` and stores it encrypted.
5. **Select accounts** and run the **capability test** in the wizard.
6. **Webhooks** (comments and messages): in the app dashboard → Webhooks → Page object → callback URL and verify token from the wizard → subscribe to the listed fields (or click "Configure my app automatically"). For Instagram, also subscribe the Instagram object. Then "Subscribe Pages" in the wizard.
7. **App Review**: features that act on people without a role on the app (messages, comments from the public, Instagram comment webhooks) need **Advanced Access** through App Review, and the app must be **Live**. The wizard shows a checklist per feature. After approval, confirm it in the capability table and run the live test.

The panel admin needs nothing in the Meta dashboard.

## OpenAI

Admin → AI: paste an OpenAI API key (stored encrypted; or set `OPENAI_API_KEY`), choose the text, bulk, image and moderation models (`omni-moderation-latest` for moderation), test the key and set monthly limits per plan in Admin → Plans. Costs are billed to that OpenAI account.

## Security notes

- Argon2id password hashes. Opaque 256-bit session tokens stored as SHA-256 hashes; cookie `__Host-session` (HttpOnly, Secure, SameSite=Lax) on https.
- Email must be verified before sign-in. Sign-up, resend and forgotten-password answer the same whether or not the email exists. Reset links: 1 hour, single use, sign out every session.
- Role checks in every service method; admins cannot see tokens, app secrets or private messages. Suspending a user signs them out at once.
- Rate limits (MongoDB fixed window) on auth, export, deletion, AI, uploads and connection tests.
- `proxy.ts` only redirects and sets the CSP nonce; every page, action and route checks the session and role itself. CSP with per-request script nonce, `frame-ancestors 'none'`, HSTS (production), nosniff, strict referrer, permissions policy. Server Actions get Next.js's origin check; mutating route handlers use `assertSameOrigin`.
- Meta calls go only to `graph.facebook.com` / `rupload.facebook.com` with `appsecret_proof`. Webhooks are verified with `X-Hub-Signature-256` (constant-time), capped at 1 MB and processed once. Data-deletion requests are verified with the app secret (`signed_request`).
- Secrets use AES-256-GCM (`src/shared/crypto/encryption.ts`) with a random IV, versioned keys and associated data binding each value to its record. Only the last 4 characters are ever shown.
- Logs are deep-redacted: passwords, tokens, secrets, cookies, signatures and message bodies, plus token-shaped strings in free text. Caller-supplied request ids are accepted only in a safe format.
- Users can download their data and delete their account (Settings), which removes all workspace data and stored media.

## Key rotation

1. `npm run keys:generate -- 2` and append it: `ENCRYPTION_KEYS=v1:…,v2:…`. New values are encrypted with the highest version (or `ENCRYPTION_ACTIVE_KEY_VERSION`).
2. Restart web and worker. Old values still decrypt with v1.
3. `npm run keys:rotate` re-encrypts app secrets, System User tokens, verify tokens, Page tokens and the OpenAI key with v2. It is safe to run again.
4. When it reports 0 values on a second run, remove v1 from `ENCRYPTION_KEYS` and restart.

Never lose a key that is still in use: values encrypted with it cannot be recovered. Keep keys in a secret manager, not in the repository.

## Backup

Use MongoDB Atlas backups or `mongodump --uri "$MONGODB_URI" --gzip --archive=backup-$(date +%F).gz` on a schedule (for Compose: `docker compose exec mongo mongodump --gzip --archive > backup.gz`), keep several days, and test restores with `mongorestore --gzip --archive=…`. Turn on versioning or lifecycle backups for the media bucket. Back up `ENCRYPTION_KEYS` separately and securely: a database backup is useless without the keys, and keys stored next to the backup weaken it.

## Build phases

1. **Foundation**: structure, env, database, repositories, auth, roles, app shell, theme. ✅
2. **Connections**: wizard, encrypted Meta secrets, capability engine, health checks. ✅
3. **Publishing**: media library, composer, validation, calendar, worker, Page and Instagram publishing. ✅
4. **AI**: studio, brand profile, template syntax, autopilot. ✅
5. **Messenger**: webhooks, inbox, automation rules, messaging policy. ✅
6. **Instagram** messages and comment automation behind capability locks. ✅
7. **Admin**: analytics, admin panel, notifications, plans, feature flags, announcements. ✅
8. **Hardening**: accessibility (axe, keyboard, `Ctrl/Cmd+K` command menu), security review, Playwright end-to-end tests, data-deletion callback, key rotation script, Docker, deployment guide. ✅

## Differences from the brief

- **Graph API version**: default `v26.0`, configurable; `v27.0` is newer and can be set in `META_GRAPH_VERSION`.
- **Instagram publishing limit**: Meta's docs give both 50 and 100 posts per 24 hours; the panel reads the account's real limit from the API and falls back to 50.
- **Data-deletion callback** is per connection (`/api/meta/data-deletion/<key>`), because each user's own app secret signs the request.
- **Advanced Access** cannot be read from the API, so the user confirms approval and a live test from a person with no role on the app proves it before messaging features unlock.
- **Media in development** uses local disk instead of S3; production requires S3/R2.
- **Admin creation** is only through `npm run seed:admin`, never through sign-up.

## Before going live

Not verified in this build (needs real accounts): publishing against a real Page and Instagram account, real webhooks and App Review, the OpenAI API with a real key, S3/R2 uploads and Meta downloading media, SMTP delivery, and the Docker images on a server. Recommended order: deploy with https → set SMTP and S3/R2 → create an admin → add the OpenAI key → connect one test Business app in Development mode with your own accounts → publish a test post → configure webhooks → submit App Review for the messaging features you need.

*Not affiliated with or endorsed by Meta Platforms, Inc.*
