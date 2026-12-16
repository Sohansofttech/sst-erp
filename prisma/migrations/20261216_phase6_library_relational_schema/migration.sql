-- Phase 6: Library Management (Relational Schema)
-- Creates library_policies, library_books, library_book_copies, library_issues, library_reservations
-- Purely additive, idempotent, and safe to re-run (IF NOT EXISTS guards, no DROP/DELETE/TRUNCATE).
-- Note: institutionId and userId-like columns use TEXT to match live legacy institutions/users tables.

CREATE TABLE IF NOT EXISTS "library_policies" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "divisionId" UUID,
  "studentMaxBooks" INTEGER NOT NULL DEFAULT 3,
  "studentLoanDays" INTEGER NOT NULL DEFAULT 14,
  "staffMaxBooks" INTEGER NOT NULL DEFAULT 5,
  "staffLoanDays" INTEGER NOT NULL DEFAULT 30,
  "maxRenewals" INTEGER NOT NULL DEFAULT 2,
  "renewalDays" INTEGER NOT NULL DEFAULT 7,
  "dailyOverdueFine" DECIMAL(10,2) NOT NULL DEFAULT 5.00,
  "graceDays" INTEGER NOT NULL DEFAULT 0,
  "lostBookFineMultiplier" DECIMAL(5,2) NOT NULL DEFAULT 1.00,
  "lostBookProcessingFee" DECIMAL(10,2) NOT NULL DEFAULT 100.00,
  "reservationExpiryHours" INTEGER NOT NULL DEFAULT 48,
  "allowSelfReservation" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "library_policies_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "library_policies_institutionId_divisionId_key"
  ON "library_policies"("institutionId", "divisionId");
CREATE UNIQUE INDEX IF NOT EXISTS "library_policies_institutionId_default_key"
  ON "library_policies"("institutionId") WHERE "divisionId" IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "library_policies_id_institutionId_key"
  ON "library_policies"("id", "institutionId");
CREATE INDEX IF NOT EXISTS "library_policies_institutionId_idx"
  ON "library_policies"("institutionId");

CREATE TABLE IF NOT EXISTS "library_books" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "divisionId" UUID,
  "title" TEXT NOT NULL,
  "isbn" TEXT NOT NULL,
  "author" TEXT NOT NULL,
  "category" TEXT NOT NULL DEFAULT 'General',
  "publisher" TEXT,
  "edition" TEXT,
  "publicationYear" INTEGER,
  "language" TEXT DEFAULT 'English',
  "callNumber" TEXT,
  "shelfLocation" TEXT,
  "price" DECIMAL(10,2),
  "description" TEXT,
  "totalCopies" INTEGER NOT NULL DEFAULT 1,
  "availableCopies" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "createdByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "library_books_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "library_books_id_institutionId_key"
  ON "library_books"("id", "institutionId");
CREATE UNIQUE INDEX IF NOT EXISTS "library_books_institutionId_isbn_key"
  ON "library_books"("institutionId", "isbn");
CREATE INDEX IF NOT EXISTS "library_books_institutionId_status_idx"
  ON "library_books"("institutionId", "status");
CREATE INDEX IF NOT EXISTS "library_books_institutionId_category_idx"
  ON "library_books"("institutionId", "category");
CREATE INDEX IF NOT EXISTS "library_books_institutionId_divisionId_idx"
  ON "library_books"("institutionId", "divisionId");

CREATE TABLE IF NOT EXISTS "library_book_copies" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "bookId" UUID NOT NULL,
  "accessionNumber" TEXT NOT NULL,
  "barcode" TEXT,
  "qrCode" TEXT,
  "condition" TEXT NOT NULL DEFAULT 'GOOD',
  "status" TEXT NOT NULL DEFAULT 'AVAILABLE',
  "rackLocation" TEXT,
  "acquiredAt" DATE,
  "notes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "library_book_copies_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "library_book_copies_bookId_institutionId_fkey"
    FOREIGN KEY ("bookId", "institutionId")
    REFERENCES "library_books"("id", "institutionId")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "library_book_copies_id_institutionId_key"
  ON "library_book_copies"("id", "institutionId");
CREATE UNIQUE INDEX IF NOT EXISTS "library_book_copies_institutionId_accessionNumber_key"
  ON "library_book_copies"("institutionId", "accessionNumber");
CREATE INDEX IF NOT EXISTS "library_book_copies_institutionId_bookId_status_idx"
  ON "library_book_copies"("institutionId", "bookId", "status");
CREATE INDEX IF NOT EXISTS "library_book_copies_institutionId_barcode_idx"
  ON "library_book_copies"("institutionId", "barcode");
CREATE INDEX IF NOT EXISTS "library_book_copies_institutionId_qrCode_idx"
  ON "library_book_copies"("institutionId", "qrCode");

CREATE TABLE IF NOT EXISTS "library_issues" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "bookId" UUID NOT NULL,
  "copyId" UUID,
  "borrowerUserId" TEXT NOT NULL,
  "borrowerRole" TEXT NOT NULL,
  "borrowerName" TEXT NOT NULL,
  "borrowerIdentifier" TEXT,
  "issueDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "dueDate" TIMESTAMP(3) NOT NULL,
  "returnDate" TIMESTAMP(3),
  "renewalCount" INTEGER NOT NULL DEFAULT 0,
  "lastRenewedAt" TIMESTAMP(3),
  "status" TEXT NOT NULL DEFAULT 'ISSUED',
  "fineAmount" DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  "finePaid" BOOLEAN NOT NULL DEFAULT false,
  "fineWaived" BOOLEAN NOT NULL DEFAULT false,
  "conditionOnReturn" TEXT,
  "lostOrDamagedReason" TEXT,
  "issuedByUserId" TEXT,
  "returnedByUserId" TEXT,
  "remarks" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "library_issues_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "library_issues_bookId_institutionId_fkey"
    FOREIGN KEY ("bookId", "institutionId")
    REFERENCES "library_books"("id", "institutionId")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "library_issues_copyId_institutionId_fkey"
    FOREIGN KEY ("copyId", "institutionId")
    REFERENCES "library_book_copies"("id", "institutionId")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "library_issues_id_institutionId_key"
  ON "library_issues"("id", "institutionId");
CREATE INDEX IF NOT EXISTS "library_issues_institutionId_status_dueDate_idx"
  ON "library_issues"("institutionId", "status", "dueDate");
CREATE INDEX IF NOT EXISTS "library_issues_institutionId_borrowerUserId_status_idx"
  ON "library_issues"("institutionId", "borrowerUserId", "status");
CREATE INDEX IF NOT EXISTS "library_issues_institutionId_bookId_status_idx"
  ON "library_issues"("institutionId", "bookId", "status");
CREATE INDEX IF NOT EXISTS "library_issues_institutionId_copyId_status_idx"
  ON "library_issues"("institutionId", "copyId", "status");

CREATE TABLE IF NOT EXISTS "library_reservations" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "bookId" UUID NOT NULL,
  "copyId" UUID,
  "requesterUserId" TEXT NOT NULL,
  "requesterRole" TEXT NOT NULL,
  "requesterName" TEXT NOT NULL,
  "requesterIdentifier" TEXT,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "queuePosition" INTEGER NOT NULL DEFAULT 1,
  "reservedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3),
  "fulfilledAt" TIMESTAMP(3),
  "cancelledAt" TIMESTAMP(3),
  "notes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "library_reservations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "library_reservations_bookId_institutionId_fkey"
    FOREIGN KEY ("bookId", "institutionId")
    REFERENCES "library_books"("id", "institutionId")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "library_reservations_copyId_institutionId_fkey"
    FOREIGN KEY ("copyId", "institutionId")
    REFERENCES "library_book_copies"("id", "institutionId")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "library_reservations_id_institutionId_key"
  ON "library_reservations"("id", "institutionId");
CREATE INDEX IF NOT EXISTS "library_reservations_institutionId_bookId_status_idx"
  ON "library_reservations"("institutionId", "bookId", "status");
CREATE INDEX IF NOT EXISTS "library_reservations_institutionId_requesterUserId_status_idx"
  ON "library_reservations"("institutionId", "requesterUserId", "status");

-- RLS, public API REVOKE, and runtime role GRANTs for all 5 library tables
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'library_policies',
    'library_books',
    'library_book_copies',
    'library_issues',
    'library_reservations'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC', t);

    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', t);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated', t);
    END IF;

    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_app_user') THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO erp_app_user', t);
      IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public' AND tablename = t AND policyname = 'tenant_isolation_erp_user'
      ) THEN
        EXECUTE format(
          'CREATE POLICY tenant_isolation_erp_user ON public.%I FOR ALL TO erp_app_user USING ("institutionId"::text = current_setting(''app.current_tenant_id'', true)) WITH CHECK ("institutionId"::text = current_setting(''app.current_tenant_id'', true))',
          t
        );
      END IF;
    END IF;

    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_super_admin') THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO erp_super_admin', t);
      IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public' AND tablename = t AND policyname = 'super_admin_platform_all'
      ) THEN
        EXECUTE format(
          'CREATE POLICY super_admin_platform_all ON public.%I FOR ALL TO erp_super_admin USING (true) WITH CHECK (true)',
          t
        );
      END IF;
    END IF;
  END LOOP;
END
$$;
