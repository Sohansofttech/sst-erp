import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import * as XLSX from "xlsx";
import { NextRequest } from "next/server";
import db from "../lib/db";
import { AUTH_COOKIE_NAME, computePasswordSignature, signToken } from "../lib/auth/jwt";
import {
  buildExpenseImportTemplateWorkbook,
  importExpenseWorkbook,
  previewExpenseWorkbook,
} from "../lib/services/expense.service";
import {
  GET as getExpenseImport,
  POST as postExpenseImport,
} from "../app/api/admin/expenses/import/route";

async function seedExpenseTenant(tag: string) {
  const institutionId = crypto.randomUUID();
  const userId = crypto.randomUUID();
  const platformUserId = crypto.randomUUID();
  const roleId = crypto.randomUUID();
  const subscriptionId = crypto.randomUUID();
  const suffix = `${tag}-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const email = `exp.admin.${suffix.toLowerCase()}@synth.local`;
  const passwordHash = `$2b$10$${crypto.randomBytes(24).toString("hex").slice(0, 53)}`;
  let createdPlanId: string | null = null;

  const cleanup = async () => {
    await db.auditLog.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.expense.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.membershipRole.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.institutionMembership.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.role.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.institutionSubscription.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.user.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.platformUser.deleteMany({ where: { id: platformUserId } }).catch(() => {});
    await db.platformInstitution.deleteMany({ where: { id: institutionId } }).catch(() => {});
    await db.institution.deleteMany({ where: { id: institutionId } }).catch(() => {});
    if (createdPlanId) {
      await db.subscriptionPlan.deleteMany({ where: { id: createdPlanId } }).catch(() => {});
    }
  };

  try {
    const code = `EXP${tag}${Date.now().toString().slice(-4)}${Math.floor(Math.random() * 10)}`;
    await db.institution.create({
      data: { id: institutionId, name: `Synth Exp ${tag}`, code, type: "COLLEGE", status: "ACTIVE" },
    });
    await db.platformInstitution.create({
      data: {
        id: institutionId,
        name: `Synth Exp ${tag}`,
        code,
        slug: `synth-exp-${suffix.toLowerCase()}`,
        type: "COLLEGE",
        status: "ACTIVE",
      },
    });
    let plan = await db.subscriptionPlan.findFirst({ select: { id: true } });
    if (!plan) {
      createdPlanId = crypto.randomUUID();
      plan = await db.subscriptionPlan.create({
        data: { id: createdPlanId, code: `EXP-PLAN-${suffix}`, name: "Plan", price: 0 },
        select: { id: true },
      });
    }
    await db.institutionSubscription.create({
      data: {
        id: subscriptionId,
        institutionId,
        planId: plan.id,
        status: "ACTIVE",
        startsAt: new Date(Date.now() - 86400000),
        endsAt: new Date(Date.now() + 365 * 86400000),
      },
    });
    await db.user.create({
      data: {
        id: userId,
        institutionId,
        email,
        passwordHash,
        fullName: `Expense Admin ${tag}`,
        role: "ADMIN",
        isActive: true,
        status: "ACTIVE",
      },
    });
    await db.platformUser.create({
      data: { id: platformUserId, email, name: `Expense Admin ${tag}`, status: "ACTIVE" },
    });
    await db.role.create({
      data: { id: roleId, institutionId, name: "Institution Admin", code: "INSTITUTION_ADMIN" },
    });
    const membership = await db.institutionMembership.create({
      data: { institutionId, userId: platformUserId, status: "ACTIVE" },
    });
    await db.membershipRole.create({
      data: { institutionId, membershipId: membership.id, roleId },
    });

    const token = await signToken({
      id: userId,
      userId,
      email,
      name: `Expense Admin ${tag}`,
      role: "ADMIN",
      institutionId,
      passwordSig: computePasswordSignature(passwordHash),
    } as any);

    const headers = {
      Authorization: `Bearer ${token}`,
      cookie: `${AUTH_COOKIE_NAME}=${token}`,
    };

    return { institutionId, userId, headers, cleanup };
  } catch (err) {
    await cleanup();
    throw err;
  }
}

test("X-1 parser & template: supports Sheet1 fallback, formula sanitization, optional columns, and template generation", async () => {
  const tenant = await seedExpenseTenant("PRS");
  try {
    const wb = XLSX.utils.book_new();
    const sheet = XLSX.utils.json_to_sheet([
      {
        Date: "2026-08-15",
        Title: "=cmd|' /C calc'!A0Science Kits",
        Vendor: "@evilLab",
        Category: "+Academic Supplies",
        "Payment Mode": "BANK_TRANSFER",
        Amount: 4250,
        "Reference Number": "",
        Notes: "-formula note",
      },
      {
        Date: "2026-08-15",
        Title: "=cmd|' /C calc'!A0Science Kits",
        Vendor: "@evilLab",
        Amount: 4250,
      },
    ]);
    XLSX.utils.book_append_sheet(wb, sheet, "Sheet1");
    const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;

    const parsed = await previewExpenseWorkbook(tenant.institutionId, buffer);
    assert.equal(parsed.rows.length, 2);
    assert.equal(parsed.rows.filter((r) => r.status === "VALID").length, 1);
    assert.equal(parsed.rows.filter((r) => r.status === "DUPLICATE").length, 1, "Intra-file duplicate without referenceNumber must be flagged");

    const validRow = parsed.rows[0];
    assert.equal(validRow.status, "VALID");
    assert.ok(!validRow.title.startsWith("="), "Formula prefix must be stripped from Title");
    assert.ok(!validRow.vendorName.startsWith("@"), "Formula prefix must be stripped from Vendor");
    assert.ok(!(validRow.categoryName || "").startsWith("+"), "Formula prefix must be stripped from Category");
    assert.ok(!(validRow.notes || "").startsWith("-"), "Formula prefix must be stripped from Notes");
    assert.equal(validRow.paymentMode, "NET_BANKING");

    const templateBuf = buildExpenseImportTemplateWorkbook();
    const templateWb = XLSX.read(templateBuf, { type: "buffer" });
    assert.ok(templateWb.SheetNames.includes("Expenses"));
  } finally {
    await tenant.cleanup();
  }
});

test("X-1 PGlite integration: template download + server revalidation (rejects spoofed VALID status, duplicates, and unauthenticated writes)", async () => {
  const unauthRes = await postExpenseImport(
    new NextRequest(new URL("http://localhost:3000/api/admin/expenses/import"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "IMPORT", rows: [] }),
    })
  );
  assert.equal(unauthRes.status, 401);

  const tenant = await seedExpenseTenant("IMP");
  try {
    // 1. Download template via GET ?template=1
    const tplReq = new NextRequest(
      new URL("http://localhost:3000/api/admin/expenses/import?template=1"),
      { method: "GET", headers: tenant.headers }
    );
    const tplRes = await getExpenseImport(tplReq);
    assert.equal(tplRes.status, 200);
    assert.match(tplRes.headers.get("cache-control") || "", /no-store/i);

    // 2. Client tries to spoof status: "VALID" on invalid amount, invalid date, and formula string
    const importReq = new NextRequest(
      new URL("http://localhost:3000/api/admin/expenses/import"),
      {
        method: "POST",
        headers: { ...tenant.headers, "content-type": "application/json" },
        body: JSON.stringify({
          action: "IMPORT",
          rows: [
            {
              sourceRow: 2,
              expenseDate: "2026-09-01",
              title: "=Projector Bulbs",
              vendorName: "OptiTech",
              categoryName: "MAINTENANCE",
              paymentMode: "UPI",
              amount: "1800.00",
              status: "VALID",
            },
            {
              sourceRow: 3,
              expenseDate: "2026-09-01",
              title: "Invalid Amount Spoof",
              vendorName: "Spoof Vendor",
              amount: "-500.00",
              status: "VALID",
            },
            {
              sourceRow: 4,
              expenseDate: "not-a-date",
              title: "Invalid Date Spoof",
              vendorName: "Spoof Vendor",
              amount: "200.00",
              status: "VALID",
            },
          ],
        }),
      }
    );

    const importRes = await postExpenseImport(importReq);
    const importJson = await importRes.json();
    assert.equal(importRes.status, 200);
    assert.equal(importJson.data.imported, 1);
    assert.equal(importJson.data.failed, 2);

    const savedExpenses = await db.expense.findMany({
      where: { institutionId: tenant.institutionId },
    });
    assert.equal(savedExpenses.length, 1);
    assert.equal(savedExpenses[0].title, "Projector Bulbs");

    // 3. Re-submitting same row without referenceNumber is detected as DB duplicate
    const dupResult = await importExpenseWorkbook(tenant.institutionId, tenant.userId, [
      {
        sourceRow: 2,
        expenseDate: "2026-09-01",
        title: "Projector Bulbs",
        vendorName: "OptiTech",
        referenceNumber: "",
        amount: "1800.00",
        status: "VALID",
        reason: "",
      },
    ]);
    assert.equal(dupResult.imported, 0);
    assert.equal(dupResult.skipped, 1);
  } finally {
    await tenant.cleanup();
  }
});
