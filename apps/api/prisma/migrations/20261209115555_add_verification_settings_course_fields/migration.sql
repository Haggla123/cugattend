-- CreateEnum
CREATE TYPE "VerificationState" AS ENUM ('VERIFIED', 'PENDING_REVIEW', 'REJECTED');

-- AlterEnum
ALTER TYPE "CheckInResult" ADD VALUE 'PENDING_REVIEW';

-- AlterTable
ALTER TABLE "AttendanceSession" ADD COLUMN     "allowManualVerification" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "qrRefreshSeconds" INTEGER NOT NULL DEFAULT 30,
ADD COLUMN     "requirePasskey" BOOLEAN NOT NULL DEFAULT true,
ALTER COLUMN "lateAfterMinutes" SET DEFAULT 15;

-- AlterTable
ALTER TABLE "CheckInAttempt" ADD COLUMN     "manualVerificationRequested" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "reviewNote" TEXT,
ADD COLUMN     "reviewedAt" TIMESTAMP(3),
ADD COLUMN     "reviewedById" TEXT,
ADD COLUMN     "verificationState" "VerificationState" NOT NULL DEFAULT 'VERIFIED';

-- AlterTable
ALTER TABLE "Course" ADD COLUMN     "lecturerId" TEXT,
ADD COLUMN     "section" TEXT DEFAULT 'Section A';

-- AlterTable
ALTER TABLE "Student" ADD COLUMN     "program" TEXT;

-- AlterTable
ALTER TABLE "StudentDevice" ADD COLUMN     "backupState" TEXT,
ADD COLUMN     "deviceLabel" TEXT;

-- AlterTable
ALTER TABLE "Venue" ADD COLUMN     "calibrationStatus" TEXT NOT NULL DEFAULT 'DEMO_PLACEHOLDER',
ADD COLUMN     "maxAccuracyMeters" INTEGER NOT NULL DEFAULT 80;

-- CreateTable
CREATE TABLE "SystemSetting" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "defaultQrRefreshSeconds" INTEGER NOT NULL DEFAULT 30,
    "defaultGeoRadiusMeters" INTEGER NOT NULL DEFAULT 45,
    "defaultLateAfterMinutes" INTEGER NOT NULL DEFAULT 15,
    "semesterReplacementLimit" INTEGER NOT NULL DEFAULT 2,
    "enforceWebAuthnPasskey" BOOLEAN NOT NULL DEFAULT true,
    "examEligibilityThresholdPct" INTEGER NOT NULL DEFAULT 75,
    "activeSemester" TEXT NOT NULL DEFAULT '2026/2027-SEM1',
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SystemSetting_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CheckInAttempt_verificationState_idx" ON "CheckInAttempt"("verificationState");

-- CreateIndex
CREATE INDEX "Course_lecturerId_idx" ON "Course"("lecturerId");

-- AddForeignKey
ALTER TABLE "Course" ADD CONSTRAINT "Course_lecturerId_fkey" FOREIGN KEY ("lecturerId") REFERENCES "Lecturer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckInAttempt" ADD CONSTRAINT "CheckInAttempt_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
