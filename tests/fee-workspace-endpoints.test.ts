import assert from "node:assert/strict";
import fs from "node:fs";
import Module from "node:module";
import path from "node:path";
import { test } from "node:test";
import { NextRequest } from "next/server";

const originalLoad = (Module as unknown as { _load: (...args: unknown[]) => unknown })._load;

function mockModules(mocks: Record<string, unknown>) {
  (Module as unknown as { _load: (request: string, ...args: unknown[]) => unknown })._load =
    function (this: unknown, request: string, ...args: unknown[]) {
      if (Object.prototype.hasOwnProperty.call(mocks, request)) {
        return mocks[request];
      }
      return originalLoad.apply(this, [request, ...args]);
    };
  return () => {
    (Module as unknown as { _load: (...args: unknown[]) => unknown })._load = originalLoad;
  };
}

function createAuthMocks(options: {
  institutionId?: string;
  allowAuth?: boolean;
  capturedPermissions?: string[];
  capturedReadInstitutions?: string[];
}) {
  return {
    "@/lib/security/admin-auth": {
      resolveAdminContext: async (_req: NextRequest, opts?: { requiredPermission?: string }) => {
        if (options.allowAuth === false) {
          throw Object.assign(new Error("Forbidden"), { statusCode: 403 });
        }
        if (opts?.requiredPermission && options.capturedPermissions) {
          options.capturedPermissions.push(opts.requiredPermission);
        }
        return {
          institutionId: options.institutionId || "11111111-1111-4111-8111-111111111111",
          userId: "22222222-2222-4222-8222-222222222222",
          userRole: "ACCOUNTANT",
        };
      },
      handleAdminApiError: (err: { message?: string; statusCode?: number }) =>
        new Response(
          JSON.stringify({ success: false, error: err?.message || "Error" }),
          { status: err?.statusCode || 500 },
        ),
    },
    "@/lib/security/rbac": {
      PERMISSIONS: { FEES_READ: "fees:read" },
    },
    "@/lib/security/support-access": {
      requireReadReq: async (_req: NextRequest, institutionId: string) => {
        options.capturedReadInstitutions?.push(institutionId);
      },
    },
  };
}

test("GET /api/admin/fees/dashboard derives institutionId from auth context and excludes PAID/CANCELLED/VOID invoices", async () => {
  const instA = "11111111-1111-4111-8111-111111111111";
  const instB = "99999999-9999-4999-8999-999999999999";
  const capturedPermissions: string[] = [];
  const capturedReadInstitutions: string[] = [];
  const captured: {
    invoiceWhere?: Record<string, unknown>;
    paymentCountWhere?: Record<string, unknown>;
  } = {};

  const restore = mockModules({
    ...createAuthMocks({
      institutionId: instA,
      capturedPermissions,
      capturedReadInstitutions,
    }),
    "@/lib/db": {
      __esModule: true,
      default: {
        feePayment: {
          aggregate: async () => ({ _sum: { amount: 4500 } }),
          count: async ({ where }: { where: Record<string, unknown> }) => {
            captured.paymentCountWhere = where;
            return where.createdAt ? 2 : 9;
          },
        },
        feeInvoice: {
          aggregate: async ({ where }: { where: Record<string, unknown> }) => {
            captured.invoiceWhere = where;
            return { _sum: { outstandingAmount: 12000 } };
          },
        },
      },
    },
  });

  try {
    const route = await import(`../app/api/admin/fees/dashboard/route?t=${Date.now()}`);
    const res = await route.GET(
      new NextRequest(`http://localhost/api/admin/fees/dashboard?institutionId=${instB}`),
    );
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.success, true);
    assert.deepEqual(json.data, {
      todayCollection: 4500,
      paymentsToday: 2,
      totalTransactions: 9,
      outstandingDues: 12000,
    });
    assert.deepEqual(capturedPermissions, ["fees:read"]);
    assert.deepEqual(capturedReadInstitutions, [instA]);
    assert.equal(captured.invoiceWhere?.institutionId, instA);
    assert.deepEqual(captured.invoiceWhere?.status, { notIn: ["PAID", "CANCELLED", "VOID"] });
    assert.deepEqual(captured.invoiceWhere?.outstandingAmount, { gt: 0 });
    assert.equal(captured.paymentCountWhere?.institutionId, instA);
  } finally {
    restore();
  }
});

test("GET /api/admin/fees/payment-history validates UUID and enforces same-institution student ownership", async () => {
  const instA = "11111111-1111-4111-8111-111111111111";
  const studentInstA = "33333333-3333-4333-8333-333333333333";
  const studentInstB = "44444444-4444-4444-8444-444444444444";
  let paymentQueryCalled = false;

  const restore = mockModules({
    ...createAuthMocks({ institutionId: instA }),
    "@/lib/db": {
      __esModule: true,
      default: {
        student: {
          findFirst: async ({ where }: { where: { id: string; institutionId: string } }) =>
            where.id === studentInstA && where.institutionId === instA
              ? { id: studentInstA }
              : null,
        },
        feePayment: {
          findMany: async () => {
            paymentQueryCalled = true;
            return [
              {
                id: "pay-1",
                amount: 2500,
                paymentMethod: "CASH",
                transactionRef: "CASH-1",
                status: "SUCCESS",
                createdAt: new Date("2026-12-07T10:00:00.000Z"),
                invoice: { invoiceNumber: "INV-001", title: "Tuition" },
                receipt: { receiptNumber: "REC-2026-0001" },
              },
            ];
          },
          count: async () => 1,
        },
      },
    },
  });

  try {
    const route = await import(`../app/api/admin/fees/payment-history/route?t=${Date.now()}`);

    const badRes = await route.GET(
      new NextRequest("http://localhost/api/admin/fees/payment-history?studentId=not-a-uuid"),
    );
    assert.equal(badRes.status, 400);

    const crossTenantRes = await route.GET(
      new NextRequest(`http://localhost/api/admin/fees/payment-history?studentId=${studentInstB}`),
    );
    assert.equal(crossTenantRes.status, 404);
    assert.equal(paymentQueryCalled, false);

    const okRes = await route.GET(
      new NextRequest(`http://localhost/api/admin/fees/payment-history?studentId=${studentInstA}`),
    );
    assert.equal(okRes.status, 200);
    const okJson = await okRes.json();
    assert.equal(okJson.data.payments.length, 1);
    assert.equal(okJson.data.payments[0].receiptNumber, "REC-2026-0001");
  } finally {
    restore();
  }
});

test("GET /api/admin/fees/ledger excludes CANCELLED/VOID invoices and computes running balance", async () => {
  const instA = "11111111-1111-4111-8111-111111111111";
  const studentId = "33333333-3333-4333-8333-333333333333";
  const captured: { invoiceWhere?: Record<string, unknown> } = {};

  const restore = mockModules({
    ...createAuthMocks({ institutionId: instA }),
    "@/lib/db": {
      __esModule: true,
      default: {
        student: {
          findFirst: async ({ where }: { where: { id: string; institutionId: string } }) =>
            where.id === studentId && where.institutionId === instA
              ? {
                  id: studentId,
                  fullName: null,
                  firstName: "Asha",
                  lastName: "Rao",
                  studentUniqueId: "STU-01",
                  rollNumber: "R-01",
                  admissionNumber: "ADM-01",
                }
              : null,
        },
        feeInvoice: {
          findMany: async ({ where }: { where: Record<string, unknown> }) => {
            captured.invoiceWhere = where;
            return [
              {
                id: "inv-1",
                invoiceNumber: "INV-1",
                title: "Term 1",
                totalAmount: 10000,
                paidAmount: 4000,
                outstandingAmount: 6000,
                dueDate: new Date("2026-12-10T00:00:00.000Z"),
                status: "PARTIAL",
                createdAt: new Date("2026-12-01T09:00:00.000Z"),
              },
            ];
          },
        },
        feePayment: {
          findMany: async () => [
            {
              id: "pay-1",
              amount: 4000,
              paymentMethod: "CASH",
              transactionRef: "CASH-1",
              status: "SUCCESS",
              createdAt: new Date("2026-12-02T09:00:00.000Z"),
              invoiceId: "inv-1",
              receipt: { receiptNumber: "REC-2026-0001" },
            },
            {
              id: "pay-2",
              amount: 2000,
              paymentMethod: "UPI",
              transactionRef: "UPI-PENDING",
              status: "PENDING",
              createdAt: new Date("2026-12-03T09:00:00.000Z"),
              invoiceId: "inv-1",
              receipt: null,
            },
          ],
        },
      },
    },
  });

  try {
    const route = await import(`../app/api/admin/fees/ledger/route?t=${Date.now()}`);
    const res = await route.GET(
      new NextRequest(`http://localhost/api/admin/fees/ledger?studentId=${studentId}`),
    );
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.deepEqual(captured.invoiceWhere?.status, { notIn: ["CANCELLED", "VOID"] });
    assert.equal(json.data.student.fullName, "Asha Rao");
    assert.equal(json.data.student.studentId, "STU-01");
    assert.equal(json.data.entries.length, 2);
    assert.equal(json.data.entries[0].balance, 10000);
    assert.equal(json.data.entries[1].balance, 6000);
    assert.deepEqual(json.data.summary, {
      totalInvoiced: 10000,
      totalPaid: 4000,
      totalOutstanding: 6000,
      currentBalance: 6000,
    });
  } finally {
    restore();
  }
});

test("GET /api/admin/fees/receipts filters via feePayment relation, isolates institutions, and generates PDF", async () => {
  const instA = "11111111-1111-4111-8111-111111111111";
  const studentId = "33333333-3333-4333-8333-333333333333";
  const captured: { listWhere?: Record<string, unknown> } = {};

  const restore = mockModules({
    ...createAuthMocks({ institutionId: instA }),
    "@/lib/db": {
      __esModule: true,
      default: {
        feeReceipt: {
          findFirst: async ({ where }: { where: { institutionId: string; receiptNumber: string } }) => {
            if (where.institutionId !== instA || where.receiptNumber !== "REC-2026-0001") {
              return null;
            }
            return {
              id: "rec-1",
              receiptNumber: "REC-2026-0001",
              amountPaid: 2500,
              paymentMode: "CASH",
              issuedDate: new Date("2026-12-07T10:00:00.000Z"),
              institution: { name: "Apex Public School" },
              feePayment: {
                studentId,
                invoiceId: "55555555-5555-4555-8555-555555555555",
                transactionRef: "CASH-1",
                status: "SUCCESS",
                student: {
                  fullName: "Asha Rao",
                  firstName: "Asha",
                  lastName: "Rao",
                  studentUniqueId: "STU-01",
                  rollNumber: "R-01",
                  admissionNumber: "ADM-01",
                  currentClass: { name: "Grade 5" },
                  currentSectionRel: { name: "A" },
                },
                invoice: {
                  invoiceNumber: "INV-1",
                  title: "Tuition Fee",
                  totalAmount: 5000,
                  paidAmount: 2500,
                  outstandingAmount: 2500,
                },
              },
            };
          },
          findMany: async ({ where }: { where: Record<string, unknown> }) => {
            captured.listWhere = where;
            return [];
          },
          count: async () => 0,
        },
      },
    },
  });

  try {
    const route = await import(`../app/api/admin/fees/receipts/route?t=${Date.now()}`);

    const badStudentRes = await route.GET(
      new NextRequest("http://localhost/api/admin/fees/receipts?studentId=bad-id"),
    );
    assert.equal(badStudentRes.status, 400);

    const listRes = await route.GET(
      new NextRequest(`http://localhost/api/admin/fees/receipts?studentId=${studentId}`),
    );
    assert.equal(listRes.status, 200);
    assert.equal(captured.listWhere?.institutionId, instA);
    assert.deepEqual(captured.listWhere?.feePayment, { institutionId: instA, studentId });

    const missingRecRes = await route.GET(
      new NextRequest("http://localhost/api/admin/fees/receipts?download=1&receiptNumber=REC-OTHER"),
    );
    assert.equal(missingRecRes.status, 404);

    const pdfRes = await route.GET(
      new NextRequest("http://localhost/api/admin/fees/receipts?download=1&receiptNumber=REC-2026-0001"),
    );
    assert.equal(pdfRes.status, 200);
    assert.equal(pdfRes.headers.get("Content-Type"), "application/pdf");
    const pdfHeader = Buffer.from(await pdfRes.arrayBuffer()).subarray(0, 5).toString("utf8");
    assert.equal(pdfHeader, "%PDF-");
  } finally {
    restore();
  }
});

test("FeeCollectionWorkspace restores Refresh/Recent payment activity, tab button types, and stale-state resets", () => {
  const src = fs.readFileSync(
    path.join(process.cwd(), "components/admin/FeeCollectionWorkspace.tsx"),
    "utf8",
  );
  assert.match(src, /<button type="button" onClick=\{\(\) => setActiveTab\("invoices"\)\}/);
  assert.match(src, /<button type="button" onClick=\{\(\) => \{ setActiveTab\("payments"\);/);
  assert.match(src, /<button type="button" onClick=\{\(\) => \{ setActiveTab\("ledger"\);/);
  assert.match(src, /Recent payment activity/);
  assert.match(src, /Invoices &amp; collection/);
  assert.match(src, /setPaymentHistory\(\[\]\); setLedgerData\(null\);/);
  assert.doesNotMatch(src, /<\/div>\} \/>/);
});

test("isAdminPageAuthorized matches Accountant RBAC rules without weakening other departmental roles", async () => {
  const restore = mockModules({
    "next/navigation": { redirect: () => {} },
    "@/lib/db": { __esModule: true, default: {} },
    "@/lib/super-admin/prisma": { prisma: {} },
    "@/lib/services/institution-branding.service": { resolveInstitutionBranding: async () => null },
  });
  try {
    const { isAdminPageAuthorized } = await import("../lib/security/admin-page-guard");
    const { getDefaultPermissionsForRole, PERMISSIONS } = await import("../lib/security/rbac");
    const accPerms = getDefaultPermissionsForRole("ACCOUNTANT");

    for (const allowed of ["/admin/fees", "/admin/expenses", "/admin/reports", "/admin/students"]) {
      assert.equal(isAdminPageAuthorized(allowed, "ACCOUNTANT", accPerms), true);
    }
    for (const blocked of ["/admin", "/admin/settings", "/admin/roles-permissions", "/admin/admissions"]) {
      assert.equal(isAdminPageAuthorized(blocked, "ACCOUNTANT", accPerms), false);
    }
    assert.equal(
      isAdminPageAuthorized("/admin/expenses", "HOSTEL_WARDEN", [PERMISSIONS.HOSTEL_READ]),
      false,
    );
  } finally {
    restore();
  }
});

test("buildFeeCollectionStudentWhere uses guardianLinks/guardianAccount instead of missing StudentGuardian table", async () => {
  const { buildFeeCollectionStudentWhere } = await import("../lib/services/fee-collection.service");
  const where = buildFeeCollectionStudentWhere("inst-1", { search: "Santosh" });
  const serialized = JSON.stringify(where);
  assert.match(serialized, /"guardianLinks"/);
  assert.match(serialized, /"guardianAccount"/);
  assert.doesNotMatch(serialized, /"guardians"/);
});

test("GET /api/admin/reports?type=finance authorizes institution-scoped Accountant without division memberships and denies unauthorized users", async () => {
  const instA = "11111111-1111-4111-8111-111111111111";
  let currentRole = "ACCOUNTANT";
  let currentPerms = ["reports:finance"];
  let currentMemberships: Array<Record<string, unknown>> = [];

  const authMock = {
    resolveAdminContext: async (_req: NextRequest, opts?: { requiredPermission?: string }) => {
      if (opts?.requiredPermission && !currentPerms.includes(opts.requiredPermission)) {
        throw Object.assign(new Error("Forbidden"), { statusCode: 403, name: "ForbiddenError" });
      }
      return {
        institutionId: instA,
        userId: "22222222-2222-4222-8222-222222222222",
        userRole: currentRole,
        permissions: currentPerms,
      };
    },
    handleAdminApiError: (err: { message?: string; statusCode?: number; name?: string }) =>
      new Response(
        JSON.stringify({ success: false, error: err?.message || "Error" }),
        { status: err?.statusCode || (err?.name === "ForbiddenError" ? 403 : 500) },
      ),
  };

  const restore = mockModules({
    "@/lib/security/admin-auth": authMock,
    "./admin-auth": authMock,
    "@/lib/security/support-access": { requireReadReq: async () => {}, requireWriteReq: async () => {} },
    "@/lib/security/rbac": { PERMISSIONS: { REPORTS_FINANCE: "reports:finance" } },
    "@/lib/db": {
      __esModule: true,
      default: {
        divisionMembership: {
          findMany: async () => currentMemberships,
        },
        institutionDivision: {
          findMany: async () => [],
          findUnique: async () => null,
        },
        feeInvoice: {
          aggregate: async () => ({
            _count: { _all: 2 },
            _sum: { totalAmount: 90000, paidAmount: 45000, outstandingAmount: 45000 },
          }),
          findMany: async () => [
            {
              invoiceNumber: "INV-1",
              totalAmount: 45000,
              paidAmount: 0,
              outstandingAmount: 45000,
              status: "UNPAID",
              dueDate: new Date("2026-12-15T00:00:00.000Z"),
              student: { fullName: "Vikram Banerjee", rollNumber: "R-1" },
              division: null,
            },
          ],
        },
      },
    },
    "@/lib/services/institution-admin.service": {
      getHostelAllocations: async () => [],
      getTransportAllocations: async () => [],
      getDashboardMetrics: async () => ({}),
      getDailyFeeCollectionSummary: async () => ({
        totalCash: 0,
        totalCard: 0,
        totalUpi: 0,
        overallCollection: 0,
        transactionCount: 0,
      }),
    },
    "@/lib/services/library.service": { getLibraryCirculationReport: async () => ({}) },
    "@/lib/services/division-reporting.service": {
      getConsolidatedInstitutionReport: async () => ({}),
      getDivisionSpecificReport: async () => ({}),
    },
  });

  try {
    const route = await import(`../app/api/admin/reports/route?t=${Date.now()}`);

    // 1. Authorized Accountant with 0 division memberships succeeds institution-wide
    const okRes = await route.GET(
      new NextRequest("http://localhost/api/admin/reports?type=finance"),
    );
    assert.equal(okRes.status, 200);
    const okJson = await okRes.json();
    assert.equal(okJson.data.summary.totalBilled, 90000);
    assert.equal(okJson.data.invoices.length, 1);

    // 2. Unauthorized user lacking reports:finance is denied (403)
    currentPerms = ["fees:read"];
    const noPermRes = await route.GET(
      new NextRequest("http://localhost/api/admin/reports?type=finance"),
    );
    assert.equal(noPermRes.status, 403);

    // 3. Non-Accountant departmental role with 0 division memberships is still denied (403)
    currentRole = "HOSTEL_WARDEN";
    currentPerms = ["reports:finance"];
    currentMemberships = [];
    const nonAccRes = await route.GET(
      new NextRequest("http://localhost/api/admin/reports?type=finance"),
    );
    assert.equal(nonAccRes.status, 403);
  } finally {
    restore();
  }
});
