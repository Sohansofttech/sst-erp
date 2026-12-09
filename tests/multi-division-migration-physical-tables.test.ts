import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

const sql = fs.readFileSync(
  path.join(process.cwd(), "prisma/migrations/10_multi_division_core/migration.sql"),
  "utf8",
);
const executable = sql
  .split("\n")
  .filter((line) => !line.trim().startsWith("--"))
  .join("\n");

test("10_multi_division_core never runs DDL against the Course/Student compatibility views", () => {
  assert.doesNotMatch(executable, /ALTER TABLE\s+"(Course|Student)"/);
  assert.doesNotMatch(executable, /\bON\s+"(Course|Student)"\s*\(/);
  assert.doesNotMatch(executable, /REFERENCES\s+"(Course|Student)"/);
  assert.match(executable, /ALTER TABLE "courses" ADD COLUMN IF NOT EXISTS "divisionId" UUID/);
  assert.match(executable, /ALTER TABLE "students" ADD COLUMN IF NOT EXISTS "currentDivisionId" UUID/);
});

test("10_multi_division_core is additive and does not touch student-fee or billing objects", () => {
  assert.doesNotMatch(executable, /\bDROP\s+(TABLE|COLUMN|VIEW|CONSTRAINT|INDEX)\b/i);
  assert.doesNotMatch(executable, /\b(DELETE\s+FROM|TRUNCATE|UPDATE\s+"?\w+"?\s+SET)\b/i);
  assert.doesNotMatch(executable, /"BillingHandoff"|"SubscriptionCheckoutRequest"|"Invoice"/);
  assert.doesNotMatch(executable, /ALTER TABLE "(fee_invoices|fee_payments)"\s+(DROP|ADD CONSTRAINT)/);
});

test("10_multi_division_core only swallows duplicate-object errors", () => {
  const handlers = [...executable.matchAll(/WHEN\s+(\w+)\s+THEN\s+NULL/g)].map((m) => m[1]);
  assert.ok(handlers.length > 0);
  for (const handler of handlers) {
    assert.ok(["duplicate_object", "duplicate_table"].includes(handler), `unexpected handler ${handler}`);
  }
  assert.doesNotMatch(executable, /WHEN\s+OTHERS/i);
});
