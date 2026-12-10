# CUG Attend — Local Setup & Runbook

## Prerequisites

- Node.js 22+ and npm 10+
- Docker & Docker Compose

## 1. Start Local Infrastructure (PostgreSQL, Redis, S3 Object Storage)

```bash
docker compose -f infrastructure/docker-compose.yml up -d
```

Services:
- **PostgreSQL 16**: `localhost:5432` (`cugattend` / `cugattend` / db `cugattend`)
- **Redis 7**: `localhost:6379`
- **SeaweedFS S3**: `localhost:9000` (private bucket `cugattend-selfies`)

## 2. Configure Environment Files

Create the local environment files if they do not exist:
- `apps/api/.env` (copy from `apps/api/.env.example`)
- `apps/web/.env.local` (copy from `apps/web/.env.example`)

## 3. Build Shared Package, Run Migrations & Seed Demo Data

```bash
npm run build:shared
npm run seed
```

`npm run seed` applies database migrations and then loads the demo data. It uses Prisma's seed command so `apps/api/.env` is loaded consistently.

## 4. Run Backend & Frontend

In separate terminals:

```bash
npm run dev:api   # NestJS API on http://localhost:4000/api (Swagger at http://localhost:4000/docs)
npm run dev:web   # Next.js frontend on http://localhost:3000
```

## 5. Open the app and sign in

Open `http://localhost:3000`. The root page redirects to the sign-in screen. Start both servers in separate terminals from the repository root:

```bash
npm run dev:api
npm run dev:web
```

There is no root `npm run dev` script; use the two commands above. The API is at `http://localhost:4000/api` and its Swagger page is `http://localhost:4000/docs`.

For local dashboard demo accounts, explicitly add `SEED_DEMO_STAFF_LOGINS=true` to `apps/api/.env` and run `npm run seed`. The seed output prints Admin, ICT Admin, and Lecturer credentials; the default password is `CUGdemo2026!` and can be changed with `CUG_DEMO_STAFF_PASSWORD`.

To seed those same accounts into the Render database from your local PowerShell terminal, run this from the repository root. Get the **External Database URL** from the Render PostgreSQL page; do not add it to a committed file or Vercel setting. This runs the complete seed against Render, including demo records, and sets all three demo staff accounts to the same password shown above:

```powershell
$previousDatabaseUrl = $env:DATABASE_URL
$previousNodeEnv = $env:NODE_ENV
$previousDemoFlag = $env:SEED_DEMO_STAFF_LOGINS
$renderDatabaseSecret = Read-Host 'Render External Database URL' -AsSecureString
$env:DATABASE_URL = [System.Net.NetworkCredential]::new('', $renderDatabaseSecret).Password
$env:NODE_ENV = 'development'
$env:SEED_DEMO_STAFF_LOGINS = 'true'
try {
  npm run seed
} finally {
  if ($null -eq $previousDatabaseUrl) { Remove-Item Env:DATABASE_URL -ErrorAction SilentlyContinue } else { $env:DATABASE_URL = $previousDatabaseUrl }
  if ($null -eq $previousNodeEnv) { Remove-Item Env:NODE_ENV -ErrorAction SilentlyContinue } else { $env:NODE_ENV = $previousNodeEnv }
  if ($null -eq $previousDemoFlag) { Remove-Item Env:SEED_DEMO_STAFF_LOGINS -ErrorAction SilentlyContinue } else { $env:SEED_DEMO_STAFF_LOGINS = $previousDemoFlag }
  Remove-Variable renderDatabaseSecret -ErrorAction SilentlyContinue
}
```

The temporary local `NODE_ENV=development` and explicit seed flag allow the opted-in demo logins for this one command; Render and Vercel continue to block demo passwords when seeding from their hosted environments. Running `npm run dev` does not seed data. Seed once with the command above, then the deployed Render API and Vercel frontend use those database accounts. Local development still uses the database URL in `apps/api/.env` unless you override it for the API process.

### Hosted setup (Render API + Vercel web)

Seed the database on the **Render API service** only. Do not run the seed as part of the Vercel web build. If the deployment is already running and you only need data, the local PowerShell command above lets you target Render through its external database URL. In the Render service Shell, from the repository root, run:

```bash
npm run seed
```

This applies migrations and seeds roles, permissions, courses, demo records, and the pending ICT Admin and Lecturer accounts. Production seeds do not set demo passwords. If the Render service uses `apps/api` as its root directory, run `npm run prisma:deploy` followed by `npm run prisma:seed` there instead. Re-running the seed preserves existing staff passwords and activation status. To avoid default demo passwords in production, only the local-terminal opt-in above activates those logins.

To create the first hosted Admin, set `BOOTSTRAP_ADMIN_EMAIL` to the intended administrator email, `BOOTSTRAP_ADMIN_MODE=invite`, and `APP_URL` to the Vercel site URL in the Render API environment. Then run `npm run bootstrap:admin` from the repository root (or `npm run bootstrap:admin` from `apps/api`). Open the one-time activation URL printed in the Render Shell and set the administrator's password. After signing in, open **Admin → Staff Accounts** and use **Invite** for the seeded ICT Admin and Lecturer accounts; each staff member sets their own password through the single-use link.

In Vercel, set `NEXT_PUBLIC_API_URL` to the Render API URL ending in `/api` and `NEXT_PUBLIC_SOCKET_URL` to the Render API origin. In Render, set `APP_URL`, `CORS_ORIGINS`, and `WEBAUTHN_ORIGINS` to the Vercel site URL, and set `WEBAUTHN_RP_ID` to that site's hostname. Keep `SEED_DEMO_STAFF_LOGINS` unset on both hosted services.

Students do not use passwords; student access requires a QR check-in or a registered-device passkey. Staff dashboards appear after signing in according to the account's role and permissions:
- ICT/Admin dashboard: `http://localhost:3000/admin`
- Lecturer dashboard: `http://localhost:3000/lecturer`
- Student history: `http://localhost:3000/student/history`
- Student device setup/status: `http://localhost:3000/student/device`

To try the student QR check-in screen, open the live demo URL below. In a real session, the lecturer projector displays the QR; the student scans it with their phone camera, which opens the check-in page. On a computer, the check-in page also accepts a pasted QR token/link. Device registration and check-in should be completed on the student's phone for passkey and camera access.

Demo Live QR Check-In URL: `http://localhost:3000/check-in/DEMO-CSC304-LIVE`
Demo Expired QR URL: `http://localhost:3000/check-in/DEMO-CSC304-EXPIRED`

## 6. Isolated QR Check-In Test Lab

The development seed creates the synthetic student `CUG-TEST-001` (CUG Attend Demo Student), enrolls them in `CUG-DEMO-QR`, and creates separate first-time and returning-student OPEN sessions at `CUG Attend Demo Test Venue`. The new sessions begin without attendance records or device bindings. Each seed run creates fresh sessions and ten-minute QR tokens; it closes prior test sessions and revokes their QR tokens without deleting their attendance history. The printed URLs include a full-screen QR display.

For an authenticated test console, set `NEXT_PUBLIC_ENABLE_TEST_LAB=true` in `apps/web/.env.local`, restart the web server, sign in as an ADMIN, then open `/admin/test-lab`. Use the two session buttons for fresh stage-specific sessions and QR codes. The reset controls affect only `CUG-TEST-001` and its `TEST ONLY` sessions and create audit entries. “Reset both” clears the test attendance evidence and device binding together; “Reset device” refuses to remove credentials already referenced by check-in evidence.

The check-in confirmation shows measured browser timings for QR validation, student lookup, passkey interaction, location permission, selfie capture, and attendance submission/evidence upload. The passkey and selfie timings include the time spent by the person completing those actions.

**Smartphone note:** `localhost` in a QR code refers to the phone itself, not the development computer. To complete WebAuthn, camera, and location checks from a phone, use a trusted HTTPS development hostname and configure `APP_URL`, `CORS_ORIGINS`, `WEBAUTHN_ORIGINS`, `WEBAUTHN_RP_ID`, `NEXT_PUBLIC_API_URL`, and `NEXT_PUBLIC_SOCKET_URL` for that host. Do not expose a development server publicly without restricting access.

## 7. Run Tests & Production Builds

```bash
npm run test:api   # Resets & seeds DB, runs 31 integration tests against Postgres + Redis + S3
npm run build      # Builds @cugattend/shared, @cugattend/api, and @cugattend/web
```
