import { execSync } from 'child_process';
import { join } from 'path';

/**
 * Reset the database to a clean seeded state before the integration suite.
 * Requires the docker-compose Postgres + Redis to be running.
 */
export default async function globalSetup() {
  const cwd = join(__dirname, '..');
  execSync('npx prisma migrate reset --force --skip-seed', {
    cwd,
    stdio: 'inherit',
    env: { ...process.env },
  });
  execSync('npx ts-node prisma/seed.ts', {
    cwd,
    stdio: 'inherit',
    env: { ...process.env },
  });
}
