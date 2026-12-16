-- Rollback for Phase 6: drops only tables created by 20261216_phase6_library_relational_schema.

BEGIN;

DROP TABLE IF EXISTS "library_reservations";
DROP TABLE IF EXISTS "library_issues";
DROP TABLE IF EXISTS "library_book_copies";
DROP TABLE IF EXISTS "library_books";
DROP TABLE IF EXISTS "library_policies";

COMMIT;
