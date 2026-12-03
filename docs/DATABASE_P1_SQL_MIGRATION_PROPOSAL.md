# SST-ERP Phase 2 (P1) SQL Migration & Pre-Check Proposal

> **STATUS: PROPOSAL ONLY — NOT EXECUTED**  
> Per Phase 2 safety rules, no production DDL/DML was executed, no `prisma migrate deploy` / `db push` / `migrate reset` was run, and no blind TEXT-to-UUID conversions or institution merges were performed.

---

## 1. Pre-Migration Orphan & Invalid-UUID Audit (Read-Only)

Run these read-only queries over `DIRECT_MIGRATION_URL` (port `5432`) before authoring or applying any FK or type-alignment DDL:

```sql
-- 1A. Count invalid (non-UUID) values in TEXT ID/FK columns (DB-003)
SELECT 'institutions.id' AS col, COUNT(*) AS invalid_cnt
FROM public.institutions
WHERE id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
UNION ALL
SELECT 'users.id', COUNT(*) FROM public.users
WHERE id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
UNION ALL
SELECT 'students.id', COUNT(*) FROM public.students
WHERE id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
UNION ALL
SELECT 'courses.id', COUNT(*) FROM public.courses
WHERE id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
UNION ALL
SELECT 'admission_applications.id', COUNT(*) FROM public.admission_applications
WHERE id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';

-- 1B. Check duplicate institutions across legacy "institutions" (59) and "Institution" (24) (DB-008)
SELECT i.id, i.code, i.slug, i.name,
       CASE WHEN pi.id IS NOT NULL THEN 'MATCHED_ID' ELSE 'MISSING_IN_INSTITUTION' END AS platform_status
FROM public.institutions i
LEFT JOIN public."Institution" pi ON pi.id::text = i.id::text
ORDER BY platform_status, i.name;

-- 1C. Check orphan rows before adding missing FKs (DB-016)
SELECT 'guardian_links.institutionId' AS fk, COUNT(*) AS orphan_cnt
FROM public.guardian_links gl
LEFT JOIN public.institutions i ON i.id::text = gl."institutionId"::text
WHERE i.id IS NULL
UNION ALL
SELECT 'teacher_portal_sessions.institution_id', COUNT(*)
FROM public.teacher_portal_sessions tps
LEFT JOIN public.institutions i ON i.id::text = tps.institution_id::text
WHERE i.id IS NULL;
```

---

## 2. DB-006: `Subject.course` Referential Action (`SetNull` -> `Restrict`)

Applied in `prisma/schema.prisma` (eliminates `npx prisma validate` warning on required `institutionId`).  
If a matching FK constraint exists on `subjects` / `"Subject"`, verify and update with:

```sql
-- Check existing FK delete_rule first
SELECT conname, confdeltype
FROM pg_constraint
WHERE conrelid = 'public.subjects'::regclass
  AND contype = 'f';
```

---

## 3. DB-013: Fix `"PlatformUser"` Reference in Future Baseline / Forward Migration

Do **not** rewrite `prisma/migrations/20261127_super_admin_mfa_and_rate_limit/migration.sql` in place.  
Instead, in the Phase 2 baseline / forward migration (after backing up `_prisma_migrations`):

```sql
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'PlatformAdminMfa_userId_fkey'
  ) THEN
    ALTER TABLE "PlatformAdminMfa"
      ADD CONSTRAINT "PlatformAdminMfa_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "User"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
```

---

## 4. DB-001 / DB-002 / DB-005 / DB-008 / DB-017 Staged Rollout Order

1. **Backup & Prerequisites:** Verify Supabase PITR + `pg_dump` + `DIRECT_MIGRATION_URL` (port `5432`).
2. **Data Reconciliation (Approval Required):** Reconcile `institutions` (`59`) ↔ `"Institution"` (`24`) and `users` (`231`) ↔ `"User"` (`32`) via verified IDs; inspect `otp_rate_limits` and `teacher_sessions` row counts before any deprecation.
3. **Missing Active Tables (`DB-001`):** Create `InstitutionStorageUsage` and `StorageUploadReservation` cleanly (or isolate unimplemented v2 models).
4. **Prisma `@@map` + View Retirement (`DB-002`):** Add `@@map("students")`, `@@map("courses")`, `@@map("subjects")`, `@@map("timetable_slots")`, `@@map("admission_applications")` together with local `erp_sst_test` migration and drop compatibility views only after verifying 0 dependent queries remain.
5. **FK & Delete Rules (`DB-016`, `DB-017`):** Add missing composite `[id, institutionId]` FKs and switch financial/academic history FKs from `CASCADE` to `RESTRICT` only after 1C orphan queries return `0`.
6. **Baseline `_prisma_migrations` (`DB-012`):** Establish one clean baseline migration after live schema parity is reached.

## Rollback Considerations

- All Phase 2 code/schema changes on `fix/database-p1-schema-reconciliation` are reversible via `git revert` (only `Subject.course` `onDelete: Restrict` in `prisma/schema.prisma`, plus docs and tests).
- No production DDL has been applied; production rollback is not yet needed.
