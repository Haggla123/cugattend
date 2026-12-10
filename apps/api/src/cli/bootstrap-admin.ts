import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { randomToken, sha256 } from '../common/utils/crypto';

const prisma = new PrismaClient();

function validateStrongPassword(pw: string): string | null {
  if (pw.length < 12) return 'BOOTSTRAP_ADMIN_PASSWORD must be at least 12 characters long.';
  if (!/[A-Z]/.test(pw)) return 'BOOTSTRAP_ADMIN_PASSWORD must include an uppercase letter.';
  if (!/[a-z]/.test(pw)) return 'BOOTSTRAP_ADMIN_PASSWORD must include a lowercase letter.';
  if (!/\d/.test(pw)) return 'BOOTSTRAP_ADMIN_PASSWORD must include a number.';
  if (!/[^A-Za-z0-9]/.test(pw)) return 'BOOTSTRAP_ADMIN_PASSWORD must include a special character.';
  return null;
}

async function main() {
  const email = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
  const fullName = process.env.BOOTSTRAP_ADMIN_NAME?.trim() || 'CUG Super Administrator';
  const staffNumber = (process.env.BOOTSTRAP_ADMIN_STAFF_ID?.trim() || 'ADM-0001').toUpperCase();
  const mode = (process.env.BOOTSTRAP_ADMIN_MODE?.trim() || 'password').toLowerCase();
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD;
  const appUrl = (process.env.APP_URL || process.env.FRONTEND_URL || 'http://localhost:3000').replace(
    /\/+$/,
    '',
  );

  if (!email || !email.includes('@')) {
    throw new Error(
      'BOOTSTRAP_ADMIN_EMAIL environment variable is required (e.g. super.admin@cug.edu.gh).',
    );
  }

  const adminRole = await prisma.role.findUnique({ where: { name: 'ADMIN' } });
  if (!adminRole) {
    throw new Error(
      'ADMIN role is not seeded yet. Run database migrations and seed roles/permissions first (npm run db:seed).',
    );
  }

  const existingAdmin = await prisma.user.findFirst({
    where: { roleId: adminRole.id },
    orderBy: { createdAt: 'asc' },
  });
  if (existingAdmin) {
    // A prior invite-mode bootstrap may have created the principal but failed
    // to deliver its activation URL. Rotate an invitation only when that
    // initial admin is still pending and has never set a password.
    if (existingAdmin.status === 'PENDING_ACTIVATION' && !existingAdmin.passwordHash) {
      const rawToken = randomToken(32);
      const expiresAt = new Date(Date.now() + 24 * 3600_000);
      const tokenHash = sha256(rawToken);
      await prisma.$transaction(async (tx) => {
        await tx.staffInvitation.updateMany({
          where: { userId: existingAdmin.id, acceptedAt: null, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        await tx.staffInvitation.create({
          data: {
            userId: existingAdmin.id,
            email: existingAdmin.email,
            tokenHash,
            expiresAt,
            deliveryStatus: 'BOOTSTRAP_CLI',
            deliveryNote: 'Reissued via deployment bootstrap CLI for pending initial administrator',
          },
        });
        await tx.auditLog.create({
          data: {
            actorId: existingAdmin.id,
            action: 'system.bootstrap_admin_invite_reissued',
            entityType: 'User',
            entityId: existingAdmin.id,
            metadata: {
              mode: 'invite',
              email: existingAdmin.email,
              staffNumber: existingAdmin.staffNumber,
              expiresAt: expiresAt.toISOString(),
            },
          },
        });
      });
      console.log('A fresh activation invitation was created for the existing pending initial administrator.');
      console.log(`  Email: ${existingAdmin.email}`);
      console.log(`  Activation URL (single-use, expires ${expiresAt.toISOString()}):`);
      console.log(`  ${appUrl}/activate-account?token=${encodeURIComponent(rawToken)}`);
      return;
    }

    console.log(`Bootstrap skipped: an ADMIN account already exists (${existingAdmin.email}, status ${existingAdmin.status}).`);
    return;
  }

  const existingEmail = await prisma.user.findUnique({ where: { email } });
  if (existingEmail) {
    throw new Error(`Cannot bootstrap: email ${email} is already registered.`);
  }

  if (mode === 'invite') {
    const rawToken = randomToken(32);
    const tokenHash = sha256(rawToken);
    const expiresAt = new Date(Date.now() + 24 * 3600_000);

    const created = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email,
          fullName,
          staffNumber,
          roleId: adminRole.id,
          status: 'PENDING_ACTIVATION',
          passwordHash: null,
        },
      });
      await tx.staffInvitation.create({
        data: {
          userId: user.id,
          email,
          tokenHash,
          expiresAt,
          deliveryStatus: 'BOOTSTRAP_CLI',
          deliveryNote: 'Generated via deployment bootstrap CLI',
        },
      });
      await tx.auditLog.create({
        data: {
          actorId: user.id,
          action: 'system.bootstrap_admin',
          entityType: 'User',
          entityId: user.id,
          metadata: {
            mode: 'invite',
            email,
            staffNumber,
            expiresAt: expiresAt.toISOString(),
          },
        },
      });
      return user;
    });

    // eslint-disable-next-line no-console
    console.log('Initial Super Administrator bootstrapped in invite activation mode.');
    // eslint-disable-next-line no-console
    console.log(`  User ID: ${created.id}`);
    // eslint-disable-next-line no-console
    console.log(`  Email: ${email}`);
    // eslint-disable-next-line no-console
    console.log(`  Activation URL (single-use, expires ${expiresAt.toISOString()}):`);
    // eslint-disable-next-line no-console
    console.log(`  ${appUrl}/activate-account?token=${encodeURIComponent(rawToken)}`);
    return;
  }

  if (!password) {
    throw new Error(
      'Set BOOTSTRAP_ADMIN_PASSWORD (strong 12+ char password) or set BOOTSTRAP_ADMIN_MODE=invite.',
    );
  }
  const pwErr = validateStrongPassword(password);
  if (pwErr) {
    throw new Error(pwErr);
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const created = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        email,
        fullName,
        staffNumber,
        roleId: adminRole.id,
        status: 'ACTIVE',
        passwordHash,
      },
    });
    await tx.auditLog.create({
      data: {
        actorId: user.id,
        action: 'system.bootstrap_admin',
        entityType: 'User',
        entityId: user.id,
        metadata: {
          mode: 'password',
          email,
          staffNumber,
        },
      },
    });
    return user;
  });

  // eslint-disable-next-line no-console
  console.log('Initial Super Administrator bootstrapped and audited.');
  // eslint-disable-next-line no-console
  console.log(`  User ID: ${created.id}`);
  // eslint-disable-next-line no-console
  console.log(`  Email: ${email}`);
}

main()
  .catch((err) => {
    console.error(`Bootstrap failed: ${(err as Error).message}`);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
