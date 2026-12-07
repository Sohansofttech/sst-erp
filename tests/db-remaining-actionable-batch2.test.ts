import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

test("DB-002 / DB-009: all 6 view-backed Prisma models map to snake_case base tables", () => {
  const schema = fs.readFileSync(path.join(process.cwd(), "prisma/schema.prisma"), "utf8");
  const expectedMappings: Array<[string, string]> = [
    ["AcademicYear", "academic_years"],
    ["Student", "students"],
    ["Course", "courses"],
    ["Subject", "subjects"],
    ["AdmissionApplication", "admission_applications"],
    ["TimetableSlot", "timetable_slots"],
  ];

  for (const [modelName, tableName] of expectedMappings) {
    const modelRegex = new RegExp(`model\\s+${modelName}\\s+\\{[\\s\\S]*?@@map\\("${tableName}"\\)\\s*\\}`, "m");
    assert.match(schema, modelRegex, `Expected model ${modelName} to have @@map("${tableName}")`);
  }
});

test("DB-007: stale generated/prisma directory is absent from repository", () => {
  assert.equal(fs.existsSync(path.join(process.cwd(), "generated/prisma")), false);
});

test("DB-014: prisma/migrations_draft/README.md classifies all 16 draft SQL files", () => {
  const draftDir = path.join(process.cwd(), "prisma/migrations_draft");
  const archivedDir = path.join(draftDir, "archived");
  const rootSqlFiles = fs.readdirSync(draftDir).filter((f) => f.endsWith(".sql"));
  const archivedSqlFiles = fs.existsSync(archivedDir)
    ? fs.readdirSync(archivedDir).filter((f) => f.endsWith(".sql"))
    : [];
  const sqlFiles = [...rootSqlFiles, ...archivedSqlFiles];
  assert.equal(sqlFiles.length, 16);

  const readme = fs.readFileSync(path.join(draftDir, "README.md"), "utf8");
  for (const file of sqlFiles) {
    assert.ok(readme.includes(file), `Expected ${file} to be documented in migrations_draft/README.md`);
  }
});
