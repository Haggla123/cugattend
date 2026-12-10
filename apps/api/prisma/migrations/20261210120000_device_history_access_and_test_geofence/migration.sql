ALTER TABLE "CheckInAttempt"
ADD COLUMN "locationSimulated" BOOLEAN NOT NULL DEFAULT false;

UPDATE "User"
SET "tokenVersion" = "tokenVersion" + 1
WHERE "roleId" IN (
  SELECT "id" FROM "Role" WHERE "name" = 'STUDENT'
);
