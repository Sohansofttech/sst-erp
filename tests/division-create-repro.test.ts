import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

const REPO_ROOT = process.cwd();
const PG_PORT = 55471;

function extractSqlStatements(): string[] {
  const schemaPath = path.join(REPO_ROOT, "prisma", "schema.prisma");
  const prismaCli = path.join(REPO_ROOT, "node_modules", "prisma", "build", "index.js");
  const { execFileSync } = require("node:child_process") as typeof import("node:child_process");
  const rawSql = execFileSync(
    process.execPath,
    [prismaCli, "migrate", "diff", "--from-empty", "--to-schema", schemaPath, "--script"],
    {
      cwd: REPO_ROOT,
      encoding: "utf8",
      env: {
        ...process.env,
        DATABASE_URL: process.env.DATABASE_URL || `postgresql://postgres:postgres@127.0.0.1:${PG_PORT}/postgres`,
        DIRECT_MIGRATION_URL:
          process.env.DIRECT_MIGRATION_URL || `postgresql://postgres:postgres@127.0.0.1:${PG_PORT}/postgres`,
      },
    }
  );
  return rawSql
    .replace(/^\uFEFF/, "")
    .split(/;\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

test("createDivision does not emit a composite _count join (uuid=text regression)", async () => {
  // Source-level guard: the create call must not project _count, which would
  // join child tables (Student/Course) whose institutionId is TEXT in some
  // databases against InstitutionDivision.institutionId (UUID) -> 42883.
  const src = fs.readFileSync(path.join(REPO_ROOT, "lib", "services", "division.service.ts"), "utf8");
  const start = src.indexOf("export async function createDivision(");
  assert.ok(start >= 0, "createDivision exists");
  const after = src.slice(start);
  const createIdx = after.indexOf("tx.institutionDivision.create(");
  assert.ok(createIdx >= 0, "createDivision calls tx.institutionDivision.create");
  const createBlock = after.slice(createIdx, createIdx + 800);
  assert.doesNotMatch(createBlock, /_count\s*:/, "createDivision create must not use _count");

  // list/get must not select students/courses inside a composite _count join.
  const listStart = src.indexOf("export async function listDivisions(");
  const getStart = src.indexOf("export async function getDivisionById(");
  const updStart = src.indexOf("export async function updateDivision(");
  const listBlock = src.slice(listStart, getStart);
  const getBlock = src.slice(getStart, updStart);
  assert.doesNotMatch(listBlock, /students:\s*true/, "listDivisions no _count students");
  assert.doesNotMatch(listBlock, /courses:\s*true/, "listDivisions no _count courses");
  assert.doesNotMatch(getBlock, /students:\s*true/, "getDivisionById no _count students");
  assert.doesNotMatch(getBlock, /courses:\s*true/, "getDivisionById no _count courses");

  // Functional check: createDivision succeeds against a real (PGlite) DB.
  const pg = new PGlite();
  const stmts = extractSqlStatements();
  for (const stmt of stmts) {
    try {
      await pg.exec(stmt + ";");
    } catch (e: any) {
      if (e?.code === "42804" || String(e?.message).includes("cannot be implemented")) continue;
      throw e;
    }
  }
  const pgServer = new PGLiteSocketServer({ db: pg, host: "127.0.0.1", port: PG_PORT, idleTimeout: 0, maxConnections: 10 });
  await pgServer.start();
  process.env.DATABASE_URL = `postgresql://postgres:postgres@127.0.0.1:${PG_PORT}/postgres?sslmode=disable`;
  process.env.JWT_SECRET = "regression_jwt_secret_must_be_at_least_32_characters_long";

  const db = (await import("../lib/db")).default;
  const { createDivision, listDivisions, getDivisionById, updateDivision } = await import("../lib/services/division.service");

  const instId = crypto.randomUUID();
  try {
    await db.institution.create({
      data: {
        id: instId,
        name: "Div Repro",
        code: "DIVR",
        slug: "div-repro",
        type: "COLLEGE",
        status: "ACTIVE",
      } as any,
    });
    const created: any = await createDivision(instId, {
      name: "Science",
      code: "SCI",
      slug: "science",
      type: "HIGHER_SECONDARY" as any,
      bypassSubscriptionCheck: true,
    } as any);
    assert.ok(created?.id, "division created with id");
    const readBack = await db.institutionDivision.findUnique({ where: { id: created.id } });
    assert.equal(readBack?.code, "SCI", "division persisted");

    // list + get must not throw the uuid=text error and must preserve _count fields.
    const listed: any = await listDivisions(instId, { includeCounts: true });
    const listedDiv = listed.find((d: any) => d.id === created.id);
    assert.ok(listedDiv, "division listed");
    assert.equal(typeof listedDiv._count.students, "number", "list _count.students present");
    assert.equal(typeof listedDiv._count.courses, "number", "list _count.courses present");
    assert.equal(listedDiv._count.students, 0, "list students count 0");
    assert.equal(listedDiv._count.courses, 0, "list courses count 0");

    const got: any = await getDivisionById(instId, created.id);
    assert.equal(got.id, created.id, "get returns division");
    assert.equal(typeof got._count.students, "number", "get _count.students present");
    assert.equal(typeof got._count.courses, "number", "get _count.courses present");

    const updated: any = await updateDivision(instId, created.id, { description: "Updated safely" });
    assert.equal(updated.description, "Updated safely", "division update succeeds without mixed-key relation count joins");
    assert.equal(typeof updated._count.enrollmentHistories, "number", "update response keeps historical enrollment count");
  } finally {
    await db.$disconnect().catch(() => {});
    await pgServer.stop().catch(() => {});
    await pg.close().catch(() => {});
  }
});
