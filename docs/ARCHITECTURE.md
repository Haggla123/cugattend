# CUG Attend — Architecture & Engineering Design

## Repository Structure (Modular Monolith)

```text
cugattend/
  apps/
    web/                Next.js 16 + TypeScript + Tailwind CSS v4 (42 Stitch screens)
    api/                NestJS 11 + TypeScript + Prisma + Redis + Socket.IO + Swagger
  packages/
    shared/             Shared domain types, attendance statuses & Haversine geofence logic
  infrastructure/
    docker-compose.yml  PostgreSQL 16, Redis 7, SeaweedFS S3-compatible object storage
    seaweedfs-s3.json   Private S3 credentials for selfie storage
  docs/
    ARCHITECTURE.md     System architecture, ORM choice, security & workflow invariants
    SETUP.md            Local setup, migrations, seeding, and verification commands
```

## ORM Choice: Prisma vs TypeORM

CUG Attend uses **Prisma ORM** consistently across `apps/api`:
1. **Strict schema-to-TypeScript generation**: Every enum (`AttendanceStatus`, `VerificationState`, `DeviceStatus`, `ReplacementStatus`), unique constraint (`@@unique([sessionId, studentId])`), and relation is statically checked at build time.
2. **Atomic multi-table transactions**: Device replacement swaps (`completePendingReplacement`) and check-in evidence + attendance recording execute inside `prisma.$transaction(...)` with `P2002` unique constraint enforcement preventing duplicate attendance.
3. **Deterministic migrations**: Versioned SQL migrations under `apps/api/prisma/migrations/` match PostgreSQL constraints cleanly.

## Official QR-First Student Workflow

1. Student scans the lecturer's rotating QR code with their smartphone camera.
2. QR opens `/check-in/[sessionToken]` directly (`GET /api/qr/:token/validate`, no personal data).
3. Student enters university Student ID (`POST /api/check-in/:token/eligibility`).
4. Backend checks student status, course registration, duplicate check, and active WebAuthn credential/device.
5. Student authenticates with their registered WebAuthn passkey (`POST /api/check-in/:token/webauthn/options` + `@simplewebauthn/browser` `startAuthentication`).
6. Browser requests a single GPS reading (no continuous tracking) and evaluates venue geofence & accuracy.
7. Student captures a live selfie (`getUserMedia`) and previews/retakes it.
8. Backend validates the WebAuthn assertion (single-use Redis challenge + monotonic counter), evaluates location, stores the selfie privately in S3-compatible storage, and atomically records `CheckInAttempt` + `AttendanceRecord` (`PRESENT` / `LATE`) or queues `PENDING_REVIEW` when manual verification is requested.
9. System displays the final attendance confirmation receipt and emits real-time Socket.IO updates to the lecturer's console.

## Attendance & Verification Rules

- Final attendance statuses are strictly `PRESENT`, `LATE`, `ABSENT`, and `EXCUSED`.
- During an `OPEN` session, students who have not checked in appear as **Not Checked In**, never `ABSENT`.
- `ABSENT` records are generated only when the session closes (`POST /api/sessions/:id/close`).
- `PENDING_REVIEW` and `REJECTED` are stored as `VerificationState` on `CheckInAttempt`, never as final `AttendanceStatus`.
- Duplicate attendance is prevented by `@@unique([sessionId, studentId])` on `AttendanceRecord`.
- Manual overrides (`POST /api/attendance/records/:id/correct`) require permission, a non-empty reason, and write to `AuditLog`.

## Device Registration & Replacement

- Uses WebAuthn (`@simplewebauthn/server` & `@simplewebauthn/browser`), never custom password/biometric storage or browser fingerprinting.
- Passkeys may be synchronised across devices by OS providers; WebAuthn proves possession of a registered credential rather than a unique physical handset.
- Normal replacements keep the previous device `ACTIVE` until the new WebAuthn registration succeeds, then activate the new device and revoke the old credential in one transaction.
- `LOST_COMPROMISED` replacements and ICT emergency revocations (`POST /api/devices/:id/emergency-revoke`) invalidate the credential immediately.

## Future MIS Integration Boundary

The initial release operates standalone using CSV/Excel imports (`apps/api/src/imports/`) for students, lecturers, courses, and registrations. Future MIS synchronization can plug into the same `Student`, `Lecturer`, `Course`, and `CourseRegistration` services without altering attendance or WebAuthn verification modules.
