import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

test("admission integrity migration preflights duplicates and is repeatable without deleting data", async () => {
  const pg = new PGlite();
  const migration = fs.readFileSync(
    path.join(process.cwd(), "prisma", "migrations", "20261210_institution_admin_integrity_fixes", "migration.sql"),
    "utf8",
  );
  try {
    await pg.exec(`
      CREATE TABLE admission_applications (
        id UUID PRIMARY KEY,
        "institutionId" UUID NOT NULL,
        "academicYearId" UUID NOT NULL,
        email TEXT NOT NULL,
        status TEXT NOT NULL
      )
    `);
    await pg.exec(`
      INSERT INTO admission_applications (id, "institutionId", "academicYearId", email, status) VALUES
        ('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', ' A@EXAMPLE.COM ', 'SUBMITTED'),
        ('22222222-2222-4222-8222-222222222222', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'a@example.com', 'UNDER_REVIEW'),
        ('33333333-3333-4333-8333-333333333333', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'c@example.com', 'REJECTED'),
        ('44444444-4444-4444-8444-444444444444', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'c@example.com', 'CANCELLED')
    `);

    await assert.rejects(() => pg.exec(migration), /duplicate active institution\/year\/email groups/i);
    const beforeResolve = await pg.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns WHERE table_name = 'admission_applications' AND column_name = 'documentsJson'`,
    );
    assert.equal(beforeResolve.rows.length, 0, "preflight stops before altering the table");

    await pg.exec(`DELETE FROM admission_applications WHERE id = '22222222-2222-4222-8222-222222222222'`);
    await pg.exec(migration);
    await pg.exec(migration);
    const indexes = await pg.query<{ indexdef: string }>(
      `SELECT indexdef FROM pg_indexes WHERE indexname = 'admission_applications_active_email_year_key'`,
    );
    assert.equal(indexes.rows.length, 1);
    assert.match(indexes.rows[0].indexdef, /lower\(btrim\(email\)\)/i);
    const rejectedRows = await pg.query<{ count: number }>(
      `SELECT COUNT(*)::int AS count FROM admission_applications WHERE status IN ('REJECTED', 'CANCELLED')`,
    );
    assert.equal(rejectedRows.rows[0].count, 2, "the migration leaves released-status records intact");
  } finally {
    await pg.close();
  }
});
