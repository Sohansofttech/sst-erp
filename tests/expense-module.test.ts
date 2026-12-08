import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import crypto from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

const REPO_ROOT = process.cwd();
const PG_PORT = 55479;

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
      },
    }
  );
  return rawSql
    .replace(/^\uFEFF/, "")
    .split(/;\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

test("Expense module: lifecycle, isolation, workflow, audit, export, precision", async () => {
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
  process.env.JWT_SECRET = "expense_test_jwt_secret_must_be_at_least_32_characters_long";

  const db = (await import("../lib/db")).default;
  const svc = await import("../lib/services/expense.service");
  const { hasPermission, PERMISSIONS, DEFAULT_ROLE_PERMISSIONS } = await import("../lib/security/rbac");
  const { buildHistoricalExpensePreview } = await import("../lib/services/expense-import.preview");

  const instA = crypto.randomUUID();
  const instB = crypto.randomUUID();
  const actor: string | undefined = undefined;

  try {
    await pg.query(
      `INSERT INTO "institutions" ("id", "name", "slug", "code", "type", "status", "isActive", "updatedAt")
       VALUES ($1::uuid, 'Expense Alpha', 'exp-alpha', 'EXP-A', 'COLLEGE', 'ACTIVE', true, NOW()),
              ($2::uuid, 'Expense Beta', 'exp-beta', 'EXP-B', 'COLLEGE', 'ACTIVE', true, NOW())`,
      [instA, instB]
    );
    await pg.query(
      `INSERT INTO "Institution" ("id", "name", "code", "slug", "type", "status", "onboardingStage", "provisioningStatus", "updatedAt")
       VALUES ($1::uuid, 'Expense Alpha', 'EXP-A', 'exp-alpha', 'COLLEGE', 'ACTIVE', 'COMPLETED', 'ACTIVATED', NOW()),
              ($2::uuid, 'Expense Beta', 'EXP-B', 'exp-beta', 'COLLEGE', 'ACTIVE', 'COMPLETED', 'ACTIVATED', NOW())`,
      [instA, instB]
    );

    // --- create + decimal precision ---
    const created = await svc.createExpense(instA, actor, {
      title: "Generator Fuel",
      amount: "1234.56",
      expenseDate: "2026-06-10",
      currency: "INR",
    });
    assert.equal(created.status, "PENDING");
    assert.equal(created.paymentStatus, "UNPAID");
    assert.equal(Number(created.amount), 1234.56);

    // --- validation errors ---
    await assert.rejects(() => svc.createExpense(instA, actor, { title: "Bad", amount: "-5", expenseDate: "2026-06-10" }), /greater than zero/);
    await assert.rejects(() => svc.createExpense(instA, actor, { title: "", amount: "10", expenseDate: "2026-06-10" }), /title is required/);
    await assert.rejects(() => svc.createExpense(instA, actor, { title: "Bad", amount: "10.999", expenseDate: "2026-06-10" }), /2 decimal places/);

    // --- category + vendor + cross-tenant rejection ---
    const catA = await svc.createCategory(instA, actor, { name: "Utilities", code: "UTIL" });
    const catB = await svc.createCategory(instB, actor, { name: "Utilities", code: "UTIL" });
    const venA = await svc.createVendor(instA, actor, { name: "Beereshwara & Co" });
    await assert.rejects(
      () => svc.createExpense(instA, actor, { title: "X", amount: "10", expenseDate: "2026-06-10", categoryId: catB.id }),
      /does not belong to this institution/
    );
    await assert.rejects(
      () => svc.createExpense(instA, actor, { title: "X", amount: "10", expenseDate: "2026-06-10", vendorId: "00000000-0000-0000-0000-000000000000" }),
      /does not belong to this institution/
    );

    const withRefs = await svc.createExpense(instA, actor, {
      title: "Internet Bill",
      amount: "3000",
      expenseDate: "2026-06-15",
      categoryId: catA.id,
      vendorId: venA.id,
    });

    // --- payment requires approval ---
    await assert.rejects(() => svc.markExpensePaid(instA, actor, created.id), /Only APPROVED/);
    // --- approve ---
    const approved = await svc.approveExpense(instA, actor, created.id);
    assert.equal(approved.status, "APPROVED");
    assert.ok(approved.approvedAt);
    // --- reject flow ---
    await assert.rejects(() => svc.rejectExpense(instA, actor, created.id), /Only PENDING/);
    // --- mark paid + duplicate prevention ---
    const paid = await svc.markExpensePaid(instA, actor, created.id, { paymentMode: "UPI" });
    assert.equal(paid.paymentStatus, "PAID");
    assert.ok(paid.paidAt);
    await assert.rejects(() => svc.markExpensePaid(instA, actor, created.id), /already marked paid/);

    // --- reject a pending expense ---
    const toReject = await svc.createExpense(instA, actor, { title: "Reject Me", amount: "50", expenseDate: "2026-06-11" });
    const rejected = await svc.rejectExpense(instA, actor, toReject.id, "Duplicate");
    assert.equal(rejected.status, "REJECTED");
    await assert.rejects(() => svc.markExpensePaid(instA, actor, toReject.id), /Only APPROVED/);

    // --- institution isolation on read ---
    await assert.rejects(() => svc.getExpenseById(instB, created.id), /not found/);
    const aList = await svc.listExpenses(instA, {});
    assert.ok(aList.data.every((e: any) => e.institutionId === instA));
    assert.equal(aList.pagination.total, 3);

    // --- filtering + pagination ---
    const filtered = await svc.listExpenses(instA, { status: "APPROVED" as any });
    assert.equal(filtered.pagination.total, 1);
    const paged = await svc.listExpenses(instA, { page: 1, limit: 2 });
    assert.equal(paged.data.length, 2);
    assert.equal(paged.pagination.totalPages, 2);

    // --- archiving + immutability ---
    await svc.archiveExpense(instA, actor, withRefs.id);
    await assert.rejects(() => svc.updateExpense(instA, actor, withRefs.id, { title: "Nope" }), /Archived expenses cannot be updated/);
    const restored = await svc.updateExpense(instA, actor, withRefs.id, { title: "Internet Bill (restored)", restore: true });
    assert.equal(restored.isArchived, false);

    // --- audit log created ---
    const audits = await db.auditLog.findMany({ where: { institutionId: instA, entityType: "EXPENSE" } });
    assert.ok(audits.length >= 6);

    // --- CSV export isolation ---
    const csvA = await svc.exportExpensesCsv(instA, {});
    assert.ok(csvA.includes("Generator Fuel"));
    assert.ok(!csvA.includes("Expense Beta"));
    const csvB = await svc.exportExpensesCsv(instB, {});
    assert.ok(!csvB.includes("Generator Fuel"));

    // --- report ---
    const report = await svc.getExpenseReport(instA, {});
    assert.ok(report.summary.total);
    assert.equal(report.summary.count, 3);
    assert.equal(report.summary.total, "4284.56");
    assert.equal(report.summary.pendingApproval, "3000.00");
    assert.equal(report.summary.approvedUnpaid, "0.00");
    assert.equal(report.summary.paid, "1234.56");
    assert.ok(report.monthly.some((row) => row.month === "2026-06" && row.total === "4284.56"));
    assert.ok(report.byVendor.some((row) => row.name === "Beereshwara & Co"));
    assert.ok(report.byCategory.some((row) => row.name === "Utilities" || row.name === "Uncategorized"));

    // --- permissions catalog ---
    assert.ok(DEFAULT_ROLE_PERMISSIONS.ACCOUNTANT.includes(PERMISSIONS.EXPENSE_APPROVE));
    assert.equal(hasPermission([], PERMISSIONS.EXPENSE_READ, "ADMIN"), true); // full admin bypass
    assert.equal(hasPermission([PERMISSIONS.EXPENSE_READ], PERMISSIONS.EXPENSE_PAY, "ACCOUNTANT"), false);

    // --- historical preview: PENDING/UNPAID, not applied ---
    const preview = buildHistoricalExpensePreview();
    assert.equal(preview.applied, false);
    assert.equal(preview.rows.length, 2);
    assert.ok(preview.rows.every((r) => r.status === "PENDING" && r.paymentStatus === "UNPAID"));
    assert.equal(preview.rows[0].amount, "9750.00");
    assert.equal(preview.rows[1].amount, "3000.00");
  } finally {
    await pgServer.stop().catch(() => {});
    await pg.close().catch(() => {});
  }
});