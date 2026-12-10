# CUG Attend — Catholic University of Ghana Attendance Management System

Complete full-stack modular monolith for verified campus attendance using rotating QR codes, WebAuthn device passkeys, venue GPS geofencing, and private S3 selfie evidence.

- `apps/web` — Next.js 16 + TypeScript + Tailwind CSS v4 frontend (all 42 approved Student, Lecturer, and ICT Directorate screens)
- `apps/api` — NestJS 11 + Prisma + PostgreSQL + Redis + SimpleWebAuthn + Socket.IO + S3 + Swagger API
- `packages/shared` — Shared domain types and geofence evaluation utilities
- `infrastructure` — Docker Compose (`postgres:16-alpine`, `redis:7-alpine`, `chrislusf/seaweedfs`)
- `docs` — Architecture & setup documentation

See [docs/SETUP.md](./docs/SETUP.md) for setup, seeded demo accounts, and test commands, and [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) for architectural decisions.
