-- BLOCKED REVIEW DRAFT ONLY. Do not execute this draft.
-- Repository migration 10_multi_division_core documents TEXT legacy identifiers,
-- while the current Prisma schema declares some of those identifiers as UUID.
-- Actual target types, existing indexes, foreign keys, and identifier values have
-- not been verified. Revise this draft against an approved schema-only snapshot
-- and separately approve any migration before deployment.
-- The types below describe the current Prisma model, not verified production.
BEGIN;

DO $$
DECLARE
    mismatch TEXT;
BEGIN
    SELECT string_agg(format('%s.%s: expected %s, found %s',
        expected.table_name, expected.column_name, expected.column_type,
        COALESCE(format_type(a.atttypid, a.atttypmod), 'missing')), '; ')
    INTO mismatch
    FROM (VALUES
        ('student_import_records', 'id', 'uuid'),
        ('student_import_records', 'institutionId', 'uuid'),
        ('students', 'id', 'text'),
        ('students', 'institutionId', 'text'),
        ('academic_years', 'id', 'uuid'),
        ('academic_years', 'institutionId', 'uuid'),
        ('Class', 'id', 'uuid'),
        ('Class', 'institutionId', 'uuid'),
        ('fee_invoices', 'id', 'uuid'),
        ('fee_invoices', 'institutionId', 'text'),
        ('fee_invoices', 'studentId', 'text')
    ) AS expected(table_name, column_name, column_type)
    LEFT JOIN pg_attribute a
        ON a.attrelid = to_regclass(format('public.%I', expected.table_name))
        AND a.attname = expected.column_name AND NOT a.attisdropped
    WHERE format_type(a.atttypid, a.atttypmod) IS DISTINCT FROM expected.column_type;
    IF mismatch IS NOT NULL THEN
        RAISE EXCEPTION 'Student fee import schema preflight failed: %', mismatch;
    END IF;
END $$;

-- CreateTable
CREATE TABLE "student_import_fee_details" (
    "id" UUID NOT NULL,
    "institutionId" UUID NOT NULL,
    "studentImportRecordId" UUID NOT NULL,
    "sourceSheet" TEXT NOT NULL,
    "sourceRow" INTEGER NOT NULL,
    "academicYearId" UUID NOT NULL,
    "classId" UUID,
    "feeKey" TEXT NOT NULL,
    "totalAmount" DECIMAL(12,2) NOT NULL,
    "suppliedHistoricalPaid" DECIMAL(12,2),
    "suppliedBalance" DECIMAL(12,2),
    "dueDate" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "student_import_fee_details_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "student_import_fee_details_values_check" CHECK (
        "sourceRow" > 0 AND length(trim("sourceSheet")) > 0 AND length(trim("feeKey")) > 0
        AND "totalAmount" >= 0
        AND ("suppliedHistoricalPaid" IS NULL OR "suppliedHistoricalPaid" >= 0)
        AND ("suppliedBalance" IS NULL OR "suppliedBalance" >= 0)
    )
);

-- CreateTable
CREATE TABLE "student_fee_assignments" (
    "id" UUID NOT NULL,
    "institutionId" TEXT NOT NULL,
    "institutionUuid" UUID NOT NULL,
    "studentId" TEXT NOT NULL,
    "academicYearId" UUID NOT NULL,
    "classId" UUID,
    "invoiceId" UUID NOT NULL,
    "sourceFeeDetailId" UUID NOT NULL,
    "feeKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "student_fee_assignments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "student_fee_assignments_tenant_check" CHECK ("institutionId" = "institutionUuid"::TEXT),
    CONSTRAINT "student_fee_assignments_fee_key_check" CHECK (length(trim("feeKey")) > 0)
);

-- CreateTable
CREATE TABLE "student_fee_opening_balances" (
    "id" UUID NOT NULL,
    "institutionId" TEXT NOT NULL,
    "assignmentId" UUID NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "asOfDate" TIMESTAMP(3),
    "reviewedByUserId" TEXT NOT NULL,
    "reviewedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "student_fee_opening_balances_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "student_fee_opening_balances_amount_check" CHECK ("amount" >= 0),
    CONSTRAINT "student_fee_opening_balances_reviewer_check" CHECK (length(trim("reviewedByUserId")) > 0)
);

-- CreateIndex
CREATE INDEX "student_import_fee_details_institutionId_academicYearId_idx" ON "student_import_fee_details"("institutionId", "academicYearId");

-- CreateIndex
CREATE UNIQUE INDEX "student_import_fee_details_id_institutionId_key" ON "student_import_fee_details"("id", "institutionId");

-- CreateIndex
CREATE UNIQUE INDEX "student_import_fee_details_studentImportRecordId_institutio_key" ON "student_import_fee_details"("studentImportRecordId", "institutionId");

-- CreateIndex
CREATE UNIQUE INDEX "student_fee_assignments_invoiceId_key" ON "student_fee_assignments"("invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "student_fee_assignments_sourceFeeDetailId_key" ON "student_fee_assignments"("sourceFeeDetailId");

-- CreateIndex
CREATE INDEX "student_fee_assignments_institutionId_academicYearId_classI_idx" ON "student_fee_assignments"("institutionId", "academicYearId", "classId");

-- CreateIndex
CREATE UNIQUE INDEX "student_fee_assignments_institutionId_studentId_academicYea_key" ON "student_fee_assignments"("institutionId", "studentId", "academicYearId", "feeKey");

-- CreateIndex
CREATE UNIQUE INDEX "student_fee_assignments_invoiceId_institutionId_studentId_key" ON "student_fee_assignments"("invoiceId", "institutionId", "studentId");

-- CreateIndex
CREATE UNIQUE INDEX "student_fee_assignments_sourceFeeDetailId_institutionUuid_key" ON "student_fee_assignments"("sourceFeeDetailId", "institutionUuid");

-- CreateIndex
CREATE UNIQUE INDEX "student_fee_assignments_id_institutionId_key" ON "student_fee_assignments"("id", "institutionId");

-- CreateIndex
CREATE UNIQUE INDEX "student_fee_opening_balances_assignmentId_key" ON "student_fee_opening_balances"("assignmentId");

-- CreateIndex
CREATE INDEX "student_fee_opening_balances_institutionId_idx" ON "student_fee_opening_balances"("institutionId");

-- CreateIndex
CREATE UNIQUE INDEX "student_fee_opening_balances_assignmentId_institutionId_key" ON "student_fee_opening_balances"("assignmentId", "institutionId");

-- CreateIndex
CREATE UNIQUE INDEX "fee_invoices_id_institutionId_studentId_key" ON "fee_invoices"("id", "institutionId", "studentId");

-- CreateIndex
CREATE UNIQUE INDEX "student_import_records_id_institutionId_key" ON "student_import_records"("id", "institutionId");

-- AddForeignKey
ALTER TABLE "student_import_fee_details" ADD CONSTRAINT "student_import_fee_details_studentImportRecordId_instituti_fkey" FOREIGN KEY ("studentImportRecordId", "institutionId") REFERENCES "student_import_records"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_fee_assignments" ADD CONSTRAINT "student_fee_assignments_studentId_institutionId_fkey" FOREIGN KEY ("studentId", "institutionId") REFERENCES "students"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_fee_assignments" ADD CONSTRAINT "student_fee_assignments_academicYearId_institutionUuid_fkey" FOREIGN KEY ("academicYearId", "institutionUuid") REFERENCES "academic_years"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_fee_assignments" ADD CONSTRAINT "student_fee_assignments_classId_institutionUuid_fkey" FOREIGN KEY ("classId", "institutionUuid") REFERENCES "Class"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_fee_assignments" ADD CONSTRAINT "student_fee_assignments_invoiceId_institutionId_studentId_fkey" FOREIGN KEY ("invoiceId", "institutionId", "studentId") REFERENCES "fee_invoices"("id", "institutionId", "studentId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_fee_assignments" ADD CONSTRAINT "student_fee_assignments_sourceFeeDetailId_institutionUuid_fkey" FOREIGN KEY ("sourceFeeDetailId", "institutionUuid") REFERENCES "student_import_fee_details"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_fee_opening_balances" ADD CONSTRAINT "student_fee_opening_balances_assignmentId_institutionId_fkey" FOREIGN KEY ("assignmentId", "institutionId") REFERENCES "student_fee_assignments"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE;

COMMIT;
