import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

async function setup(yearIdType: "UUID" | "TEXT") {
  const db = new PGlite();
  await db.exec(`
    CREATE TABLE student_import_records (id UUID PRIMARY KEY, "institutionId" UUID NOT NULL);
    CREATE TABLE students (id TEXT PRIMARY KEY, "institutionId" TEXT NOT NULL, UNIQUE (id, "institutionId"));
    CREATE TABLE academic_years (id ${yearIdType} PRIMARY KEY, "institutionId" UUID NOT NULL, UNIQUE (id, "institutionId"));
    CREATE TABLE "Class" (id UUID PRIMARY KEY, "institutionId" UUID NOT NULL, UNIQUE (id, "institutionId"));
    CREATE TABLE fee_invoices (id UUID PRIMARY KEY, "institutionId" TEXT NOT NULL, "studentId" TEXT NOT NULL);
  `);
  return db;
}

test("review draft enforces tenant, source and assignment uniqueness in isolation", async () => {
  const db = await setup("UUID");
  try {
    const sql = await readFile(path.join("prisma", "migration-drafts", "20261209_student_fee_import.sql"), "utf8");
    await db.exec(sql);
    const institution = randomUUID();
    const year = randomUUID();
    const record = randomUUID();
    const detail = randomUUID();
    const invoice = randomUUID();
    const assignment = randomUUID();
    await db.query('INSERT INTO student_import_records VALUES ($1, $2)', [record, institution]);
    await db.query('INSERT INTO students VALUES ($1, $2)', ["student", institution]);
    await db.query('INSERT INTO academic_years VALUES ($1, $2)', [year, institution]);
    await db.query('INSERT INTO fee_invoices VALUES ($1, $2, $3)', [invoice, institution, "student"]);
    await db.query(`INSERT INTO student_import_fee_details
      (id, "institutionId", "studentImportRecordId", "sourceSheet", "sourceRow", "academicYearId", "feeKey", "totalAmount")
      VALUES ($1, $2, $3, 'Intake', 2, $4, 'tuition', 1000)`, [detail, institution, record, year]);
    const insert = `INSERT INTO student_fee_assignments
      (id, "institutionId", "institutionUuid", "studentId", "academicYearId", "invoiceId", "sourceFeeDetailId", "feeKey")
      VALUES ($1, $2, $3, 'student', $4, $5, $6, 'tuition')`;
    await assert.rejects(db.query(insert, [assignment, institution, randomUUID(), year, invoice, detail]));
    await db.query(insert, [assignment, institution, institution, year, invoice, detail]);
    await assert.rejects(db.query(insert, [randomUUID(), institution, institution, year, invoice, detail]));
    await db.query(`INSERT INTO student_fee_opening_balances
      (id, "institutionId", "assignmentId", amount, "reviewedByUserId", "reviewedAt")
      VALUES ($1, $2, $3, 400, 'reviewer', CURRENT_TIMESTAMP)`, [randomUUID(), institution, assignment]);
    await assert.rejects(db.query(`INSERT INTO student_fee_opening_balances
      (id, "institutionId", "assignmentId", amount, "reviewedByUserId", "reviewedAt")
      VALUES ($1, $2, $3, 400, 'reviewer', CURRENT_TIMESTAMP)`, [randomUUID(), institution, assignment]));
  } finally {
    await db.close();
  }
});

test("review draft refuses incompatible legacy academic-year identifiers", async () => {
  const db = await setup("TEXT");
  try {
    const sql = await readFile(path.join("prisma", "migration-drafts", "20261209_student_fee_import.sql"), "utf8");
    await assert.rejects(db.exec(sql), /schema preflight failed.*academic_years\.id/i);
    await db.exec("ROLLBACK");
    const result = await db.query<{ name: string | null }>("SELECT to_regclass('public.student_fee_assignments')::text AS name");
    assert.equal(result.rows[0].name, null);
  } finally {
    await db.close();
  }
});
