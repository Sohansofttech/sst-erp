-- Prepared additive migration for missing public."Staff" table (Issue C).
-- Do NOT execute without explicit production review.
-- Safe & idempotent: uses DO blocks for enums and IF NOT EXISTS for table/indexes.

DO $$ BEGIN
    CREATE TYPE "StaffEmploymentType" AS ENUM ('FULL_TIME', 'PART_TIME', 'VISITING', 'CONTRACT');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "StaffStatus" AS ENUM ('ACTIVE', 'ON_LEAVE', 'INACTIVE');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "Gender" AS ENUM ('MALE', 'FEMALE', 'OTHER');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

CREATE TABLE IF NOT EXISTS "Staff" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "institutionId" UUID NOT NULL,
    "userId" UUID,
    "staffEmployeeId" TEXT NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "departmentId" UUID NOT NULL,
    "designation" TEXT NOT NULL,
    "employmentType" "StaffEmploymentType" NOT NULL DEFAULT 'FULL_TIME',
    "qualification" TEXT,
    "joiningDate" TIMESTAMP(3),
    "gender" "Gender",
    "status" "StaffStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Staff_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "Staff_userId_key" ON "Staff"("userId");
CREATE UNIQUE INDEX IF NOT EXISTS "Staff_institutionId_staffEmployeeId_key" ON "Staff"("institutionId", "staffEmployeeId");
CREATE UNIQUE INDEX IF NOT EXISTS "Staff_institutionId_email_key" ON "Staff"("institutionId", "email");
CREATE UNIQUE INDEX IF NOT EXISTS "Staff_id_institutionId_key" ON "Staff"("id", "institutionId");
CREATE INDEX IF NOT EXISTS "Staff_institutionId_status_idx" ON "Staff"("institutionId", "status");
CREATE INDEX IF NOT EXISTS "Staff_departmentId_institutionId_idx" ON "Staff"("departmentId", "institutionId");

DO $$ BEGIN
    ALTER TABLE "Staff"
        ADD CONSTRAINT "Staff_institutionId_fkey"
        FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "Staff"
        ADD CONSTRAINT "Staff_userId_fkey"
        FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "Staff"
        ADD CONSTRAINT "Staff_departmentId_institutionId_fkey"
        FOREIGN KEY ("departmentId", "institutionId") REFERENCES "Department"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;
