# CUG Attend — Backend

NestJS + TypeScript + PostgreSQL (Prisma) + Redis + WebAuthn (SimpleWebAuthn) + Socket.IO + Swagger + Jest.

Modular monolith. All routes are prefixed with `/api` (see `API_PREFIX`). Swagger UI: `http://localhost:4000/docs`.

## Quick start

```bash
cd backend
cp .env.example .env          # adjust secrets for anything beyond local dev
docker compose up -d          # PostgreSQL 16 + Redis 7
npm install
npx prisma migrate deploy     # apply migrations
npm run prisma:seed           # roles, permissions, demo data
npm run start:dev             # http://localhost:4000/api
```

The seed creates role/permission definitions and demo attendance data only.
It does not create a usable staff password. Provision the first super
administrator at deployment with `npm run bootstrap:admin` after migrations
and seeding. Set `BOOTSTRAP_ADMIN_EMAIL` and `BOOTSTRAP_ADMIN_PASSWORD`
(12+ characters, mixed case, number and symbol), or set
`BOOTSTRAP_ADMIN_MODE=invite` to print a one-time activation URL for controlled
delivery. The bootstrap operation is audited. Configure `SMTP_HOST`,
`SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`, and `APP_URL` for email;
without SMTP the backend returns a clearly marked development invitation
preview and does not report email as delivered.

## Tests

```bash
npm test        # jest — resets + reseeds the DB (needs docker compose up -d)
```

The suite (`test/app.e2e-spec.ts`, 28 tests) covers login/RBAC, WebAuthn
registration & authentication (challenges, replay, expiry, revocation),
device binding/replacement/emergency revocation, the full check-in
pipeline, duplicate attendance, manual corrections, and audit records.
SimpleWebAuthn's *cryptographic* verify functions are mocked — no
authenticator hardware is required; everything else runs against real
Postgres + Redis.

## Architecture

```
src/
  auth/            JWT login (bcrypt), /auth/me
  users/ roles/    User accounts, RBAC (Role → Permission)
  students/ lecturers/
  departments/ courses/ registrations/
  campuses/ venues/
  devices/         Binding authorisations, replacement requests,
                   emergency revocation (ICT_ADMIN only)
  webauthn/        Registration & authentication ceremonies
                   (@simplewebauthn/server — no hand-rolled crypto)
  attendance/      Sessions, QR tokens, check-in pipeline,
                   attendance records, corrections, reports
  location/        Haversine verification signal (not proof of presence)
  storage/         Private object storage for selfie binaries
                   (Postgres stores references + metadata only)
  notifications/   In-app notifications
  realtime/        Socket.IO gateway (JWT handshake, authorised rooms)
  audit/           Append-only audit log
  prisma/ redis/   Infrastructure modules (global)
  common/          Guards (JWT, permissions), decorators, crypto utils
```

## API overview

| Area | Endpoints |
|------|-----------|
| Auth | `POST /auth/login`, `GET /auth/me` |
| Users/Roles | `GET|POST /users`, `PATCH /users/:id`, `GET /roles`, `GET /roles/permissions`, `POST /roles`, `PATCH /roles/:id/permissions` |
| People | `GET|POST /students`, `GET /students/me`, `PATCH /students/:id`; same shape for `/lecturers` |
| Org | `GET|POST /campuses`, `GET|POST /departments`, `GET|POST /venues`, `GET|POST /courses` |
| Registrations | `GET|POST /registrations`, `PATCH|DELETE /registrations/:id`, `GET /registrations/mine` |
| Sessions | `GET|POST /sessions`, `GET|PATCH /sessions/:id`, `POST /sessions/:id/open|close|cancel`, `POST /sessions/:id/qr`, `GET /sessions/:id/qr`, `POST /qr-tokens/:id/revoke` |
| Check-in | `GET /qr/:token/validate`, `POST /check-in/:token` |
| Records | `GET /attendance/records`, `GET /attendance/mine`, `GET /attendance/sessions/:id/summary`, `POST /attendance/records/:id/correct` |
| Devices | `POST /devices/authorizations`, `GET /devices/authorizations`, `GET /devices`, `GET /devices/mine`, `POST /devices/replacement-requests`, `POST /devices/replacement-requests/in-person`, `GET /devices/replacement-requests`, `POST /devices/replacement-requests/:id/approve|reject`, `POST /devices/:id/emergency-revoke` |
| WebAuthn | `POST /webauthn/register/options`, `POST /webauthn/register/verify`, `POST /webauthn/authenticate/options`, `POST /webauthn/authenticate/verify`, `GET /webauthn/status` |
| Reports | `GET /reports/attendance`, `GET /reports/students/:studentId` |
| Notifications | `GET /notifications`, `GET /notifications/unread-count`, `POST /notifications/read-all`, `POST /notifications/:id/read` |
| Audit | `GET /audit-logs` |

Permissions are enforced by `PermissionsGuard` via `@RequirePermissions(...)`;
every mutating action writes an `AuditLog` row.

## Device binding workflow (ICT → student)

1. ICT admin: `POST /devices/authorizations { studentId }` → returns a
   single-use code (`XXXX-XXXX`, TTL `DEVICE_AUTH_CODE_TTL_SECONDS`).
   Only the SHA-256 hash is stored.
2. Student (logged in): `POST /webauthn/register/options { authorizationCode }`
   → pass the returned `PublicKeyCredentialCreationOptions` to
   `navigator.credentials.create()` via **@simplewebauthn/browser**.
3. Student: `POST /webauthn/register/verify { response, platform? }` →
   device is activated; all steps are audited.

Challenges live in Redis with TTL and are consumed atomically
(`GETDEL`) — single-use and replay-safe.

## Device replacement

- Student: `POST /devices/replacement-requests { type: NORMAL|LOST_COMPROMISED, reason }`.
- ICT in person: `POST /devices/replacement-requests/in-person { studentId, ... }`.
- ICT: `POST /devices/replacement-requests/:id/approve` → returns a fresh
  authorisation code. `LOST_COMPROMISED` revokes the old device+credential
  immediately; `NORMAL` keeps the old device active until the student
  completes the new WebAuthn registration, at which point the swap commits
  in one transaction.
- Emergency: `POST /devices/:id/emergency-revoke { reason }` revokes
  device + credential instantly and records actor + reason.

## Check-in pipeline (`POST /check-in/:token`)

Body: `{ response: AuthenticationResponseJSON, location?: {...}, selfie?: { dataBase64, mimeType, capturedAt? } }`

Server-side order: QR token → session OPEN → token expiry/revocation →
student status → course registration → duplicate guard → WebAuthn
assertion (challenge, credential, device, counter) → location signal →
selfie evidence (private storage, metadata only in Postgres) → attempt +
attendance record in one transaction → Socket.IO emit → authoritative
`{ result: PRESENT|LATE|FAILED, ... }`.

ABSENT records are created only when a session is closed, for enrolled
students with no record. Manual corrections require a reason and are
audited.

## Realtime (Socket.IO)

Connect with `{ auth: { token: <JWT> } }` (or `Authorization: Bearer`).
The server joins `user:{id}` automatically. Clients emit
`session:join { sessionId }` — permitted only for the session's lecturer or
ADMIN/ICT_ADMIN. Server events: `attendance:checkin`, `attendance:count`,
`session:status`.

## Frontend integration notes

- Base URL: `http://localhost:4000/api` (configure via env).
- Login → store `accessToken` (15 min JWT) → send `Authorization: Bearer`.
- Use `@simplewebauthn/browser`: `startRegistration(optionsJSON)` /
  `startAuthentication(optionsJSON)`; post the JSON responses back.
- QR scan → `GET /api/qr/{token}/validate` →
  `POST /api/webauthn/authenticate/options` → assertion →
  `POST /api/check-in/{token}`.
- Selfies: capture → base64 → include in check-in body only when the
  session requires it (`requireSelfie`).

## Environment

See `.env.example`. Key vars: `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`,
`WEBAUTHN_RP_ID`/`WEBAUTHN_ORIGINS` (must match the frontend origin),
`CORS_ORIGINS`, storage driver settings.

## Outstanding / notes

- WebAuthn attestation is `none` (privacy-preserving); user verification is
  `required`. Authenticator counters are enforced for clone detection.
- Location is a signal, not proof — `locationVerified` is stored on every
  attempt for audit.
- No facial recognition is implemented (requires university approval).
- Selfie storage ships with a local-disk driver; swap `StorageService` for
  an S3-compatible driver in production. The `storage/` directory is
  git-ignored and must never be publicly served.
- Rate limiting is global (300 req/min) with stricter limits on
  `/auth/login` and WebAuthn endpoints; backed by in-memory storage —
  swap to `@nest-lab/throttler-storage-redis` for multi-instance deploys.
