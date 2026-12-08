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
      totalBilled: 10000,
      totalPaid: 4000,
      totalRefunded: 0,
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

test("GET /api/admin/reports?type=finance enforces RBAC, excludes CANCELLED/VOID, honors academicYearId & date bounds, and paginates >500 invoices", async () => {
  const instA = "11111111-1111-4111-8111-111111111111";
  const ay1 = "aaaa1111-1111-4111-8111-111111111111";
  const ay2 = "bbbb2222-2222-4222-8222-222222222222";
  const ayOtherInst = "cccc3333-3333-4333-8333-333333333333";

  let currentRole = "ACCOUNTANT";
  let currentPerms = ["reports:finance"];
  let currentMemberships: Array<Record<string, unknown>> = [];

  interface TestInvoiceRow {
    institutionId: string;
    divisionId: string | null;
    invoiceNumber: string;
    totalAmount: number;
    paidAmount: number;
    outstandingAmount: number;
    status: string;
    dueDate: Date;
    createdAt: Date;
    enrollmentId: string | null;
    enrollment: { academicYearId: string } | null;
    student: { fullName: string; rollNumber: string; currentAcademicYearId: string };
    division: null;
  }

  let dataset: TestInvoiceRow[] = [
    {
      institutionId: instA,
      divisionId: null,
      invoiceNumber: "INV-ACTIVE-ENROLL-AY1",
      totalAmount: 10000,
      paidAmount: 4000,
      outstandingAmount: 6000,
      status: "PARTIAL",
      dueDate: new Date("2026-12-01T00:00:00.000Z"),
      createdAt: new Date("2026-12-08T23:50:00.000Z"), // Late on endDate 2026-12-08
      enrollmentId: "enr-1",
      enrollment: { academicYearId: ay1 },
      student: { fullName: "Student One", rollNumber: "R1", currentAcademicYearId: ay2 },
      division: null,
    },
    {
      institutionId: instA,
      divisionId: null,
      invoiceNumber: "INV-ACTIVE-LEGACY-AY1",
      totalAmount: 5000,
      paidAmount: 5000,
      outstandingAmount: 0,
      status: "PAID",
      dueDate: new Date("2026-12-05T00:00:00.000Z"),
      createdAt: new Date("2026-12-07T10:00:00.000Z"),
      enrollmentId: null,
      enrollment: null,
      student: { fullName: "Student Two", rollNumber: "R2", currentAcademicYearId: ay1 },
      division: null,
    },
    {
      institutionId: instA,
      divisionId: null,
      invoiceNumber: "INV-AY2",
      totalAmount: 9000,
      paidAmount: 0,
      outstandingAmount: 9000,
      status: "UNPAID",
      dueDate: new Date("2026-12-01T00:00:00.000Z"),
      createdAt: new Date("2026-12-08T12:00:00.000Z"),
      enrollmentId: "enr-2",
      enrollment: { academicYearId: ay2 },
      student: { fullName: "Student Three", rollNumber: "R3", currentAcademicYearId: ay2 },
      division: null,
    },
    {
      institutionId: instA,
      divisionId: null,
      invoiceNumber: "INV-CANCELLED",
      totalAmount: 50000,
      paidAmount: 0,
      outstandingAmount: 50000,
      status: "CANCELLED",
      dueDate: new Date("2026-12-01T00:00:00.000Z"),
      createdAt: new Date("2026-12-08T12:00:00.000Z"),
      enrollmentId: null,
      enrollment: null,
      student: { fullName: "Student Cancelled", rollNumber: "R4", currentAcademicYearId: ay1 },
      division: null,
    },
    {
      institutionId: instA,
      divisionId: null,
      invoiceNumber: "INV-VOID",
      totalAmount: 30000,
      paidAmount: 0,
      outstandingAmount: 30000,
      status: "VOID",
      dueDate: new Date("2026-12-01T00:00:00.000Z"),
      createdAt: new Date("2026-12-08T12:00:00.000Z"),
      enrollmentId: null,
      enrollment: null,
      student: { fullName: "Student Void", rollNumber: "R5", currentAcademicYearId: ay1 },
      division: null,
    },
    {
      institutionId: instA,
      divisionId: null,
      invoiceNumber: "INV-NEXT-DAY",
      totalAmount: 2000,
      paidAmount: 0,
      outstandingAmount: 2000,
      status: "UNPAID",
      dueDate: new Date("2026-12-20T00:00:00.000Z"),
      createdAt: new Date("2026-12-09T00:00:00.000Z"),
      enrollmentId: null,
      enrollment: null,
      student: { fullName: "Student Future", rollNumber: "R6", currentAcademicYearId: ay1 },
      division: null,
    },
  ];

  function matchesWhere(row: TestInvoiceRow, where: Record<string, any>): boolean {
    if (where.institutionId && row.institutionId !== where.institutionId) return false;
    if (where.status?.notIn && where.status.notIn.includes(row.status)) return false;
    if (where.outstandingAmount?.gt !== undefined && !(row.outstandingAmount > where.outstandingAmount.gt)) return false;
    if (where.dueDate?.lt && !(row.dueDate.getTime() < new Date(where.dueDate.lt).getTime())) return false;
    if (where.createdAt?.gte && !(row.createdAt.getTime() >= new Date(where.createdAt.gte).getTime())) return false;
    if (where.createdAt?.lte && !(row.createdAt.getTime() <= new Date(where.createdAt.lte).getTime())) return false;
    if (Array.isArray(where.OR)) {
      const orMatched = where.OR.some((branch: any) => {
        if (branch.enrollment?.academicYearId) {
          return row.enrollment?.academicYearId === branch.enrollment.academicYearId;
        }
        if (branch.enrollmentId === null && branch.student?.currentAcademicYearId) {
          return row.enrollmentId === null && row.student.currentAcademicYearId === branch.student.currentAcademicYearId;
        }
        return false;
      });
      if (!orMatched) return false;
    }
    return true;
  }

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
        divisionMembership: { findMany: async () => currentMemberships },
        institutionDivision: { findMany: async () => [], findUnique: async () => null },
        academicYear: {
          findFirst: async ({ where }: { where: { id: string; institutionId: string } }) =>
            where.institutionId === instA && (where.id === ay1 || where.id === ay2)
              ? { id: where.id }
              : null,
        },
        feeInvoice: {
          aggregate: async ({ where }: { where: Record<string, any> }) => {
            const matched = dataset.filter((r) => matchesWhere(r, where));
            return {
              _count: { _all: matched.length },
              _sum: {
                totalAmount: matched.reduce((s, r) => s + r.totalAmount, 0),
                paidAmount: matched.reduce((s, r) => s + r.paidAmount, 0),
                outstandingAmount: matched.reduce((s, r) => s + r.outstandingAmount, 0),
              },
            };
          },
          findMany: async ({
            where,
            skip = 0,
            take,
          }: {
            where: Record<string, any>;
            skip?: number;
            take?: number;
          }) => {
            const matched = dataset
              .filter((r) => matchesWhere(r, where))
              .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
            return typeof take === "number" ? matched.slice(skip, skip + take) : matched.slice(skip);
          },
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

    // 1. Authorized Accountant with 0 division memberships succeeds institution-wide & excludes CANCELLED/VOID
    const okRes = await route.GET(
      new NextRequest("http://localhost/api/admin/reports?type=finance"),
    );
    assert.equal(okRes.status, 200);
    const okJson = await okRes.json();
    assert.equal(okJson.data.summary.totalInvoices, 4);
    assert.equal(okJson.data.summary.totalBilled, 26000);

    // 2. Unauthorized user lacking reports:finance is denied (403)
    currentPerms = ["fees:read"];
    const noPermRes = await route.GET(
      new NextRequest("http://localhost/api/admin/reports?type=finance"),
    );
    assert.equal(noPermRes.status, 403);

    // 3. Non-Accountant departmental role with 0 division memberships is denied (403)
    currentRole = "HOSTEL_WARDEN";
    currentPerms = ["reports:finance"];
    currentMemberships = [];
    const nonAccRes = await route.GET(
      new NextRequest("http://localhost/api/admin/reports?type=finance"),
    );
    assert.equal(nonAccRes.status, 403);

    // Restore valid Accountant identity for filter & pagination tests
    currentRole = "ACCOUNTANT";
    currentPerms = ["reports:finance"];
    currentMemberships = [];

    // 4. Invalid date -> 400
    const badDateRes = await route.GET(
      new NextRequest("http://localhost/api/admin/reports?type=finance&startDate=2026-02-30"),
    );
    assert.equal(badDateRes.status, 400);

    // 5. startDate > endDate -> 400
    const badRangeRes = await route.GET(
      new NextRequest("http://localhost/api/admin/reports?type=finance&startDate=2026-12-10&endDate=2026-12-01"),
    );
    assert.equal(badRangeRes.status, 400);

    // 6. Cross-institution academicYearId -> 404
    const foreignAyRes = await route.GET(
      new NextRequest(`http://localhost/api/admin/reports?type=finance&academicYearId=${ayOtherInst}`),
    );
    assert.equal(foreignAyRes.status, 404);

    // 7. Filter by ay1 + endDate=2026-12-08:
    // - Excludes INV-CANCELLED, INV-VOID, INV-AY2, INV-NEXT-DAY
    // - Includes INV-ACTIVE-ENROLL-AY1 (late on 2026-12-08T23:50Z) and INV-ACTIVE-LEGACY-AY1
    const filteredRes = await route.GET(
      new NextRequest(`http://localhost/api/admin/reports?type=finance&academicYearId=${ay1}&startDate=2026-12-07&endDate=2026-12-08`),
    );
    assert.equal(filteredRes.status, 200);
    const filteredJson = await filteredRes.json();
    const returnedNumbers = filteredJson.data.invoices.map((i: { invoiceNumber: string }) => i.invoiceNumber);
    assert.deepEqual(returnedNumbers.sort(), ["INV-ACTIVE-ENROLL-AY1", "INV-ACTIVE-LEGACY-AY1"]);
    assert.equal(filteredJson.data.summary.totalInvoices, 2);
    assert.equal(filteredJson.data.summary.totalBilled, 15000);
    assert.equal(filteredJson.data.summary.totalCollected, 9000);
    assert.equal(filteredJson.data.summary.totalOutstanding, 6000);

    // 8. >500 matching invoices pagination + complete export
    dataset = Array.from({ length: 605 }, (_, i) => ({
      institutionId: instA,
      divisionId: null,
      invoiceNumber: `INV-BULK-${i + 1}`,
      totalAmount: 100,
      paidAmount: 40,
      outstandingAmount: 60,
      status: "PARTIAL",
      dueDate: new Date("2026-12-20T00:00:00.000Z"),
      createdAt: new Date(Date.UTC(2026, 11, 1, 0, 0, i)),
      enrollmentId: null,
      enrollment: null,
      student: { fullName: `Student ${i + 1}`, rollNumber: `R-${i + 1}`, currentAcademicYearId: ay1 },
      division: null,
    }));

    const page3Res = await route.GET(
      new NextRequest("http://localhost/api/admin/reports?type=finance&page=3&pageSize=250"),
    );
    assert.equal(page3Res.status, 200);
    const page3Json = await page3Res.json();
    assert.equal(page3Json.data.summary.totalInvoices, 605);
    assert.equal(page3Json.data.summary.totalBilled, 60500);
    assert.equal(page3Json.data.invoices.length, 105);
    assert.deepEqual(page3Json.data.pagination, {
      page: 3,
      pageSize: 250,
      total: 605,
      totalPages: 3,
      showingFrom: 501,
      showingTo: 605,
      isTruncated: true,
    });

    const allRes = await route.GET(
      new NextRequest("http://localhost/api/admin/reports?type=finance&all=1"),
    );
    assert.equal(allRes.status, 200);
    const allJson = await allRes.json();
    assert.equal(allJson.data.invoices.length, 605);
    assert.equal(allJson.data.pagination.isTruncated, false);
    const rowBilledSum = allJson.data.invoices.reduce(
      (sum: number, inv: { totalAmount: number }) => sum + inv.totalAmount,
      0,
    );
    assert.equal(rowBilledSum, allJson.data.summary.totalBilled);
  } finally {
    restore();
  }
});

test("GET /api/admin/fees/ledger reconciles full, partial/paise, single/multiple refunds, historical, mixed, and cross-tenant scenarios", async () => {
  const instA = "11111111-1111-4111-8111-111111111111";
  const studentInstA = "33333333-3333-4333-8333-333333333333";
  const studentInstB = "44444444-4444-4444-8444-444444444444";

  let mockInvoices: Array<Record<string, unknown>> = [];
  let mockPayments: Array<Record<string, unknown>> = [];
  let mockRefundSetting: { value: unknown } | null = null;

  const restore = mockModules({
    ...createAuthMocks({ institutionId: instA }),
    "@/lib/db": {
      __esModule: true,
      default: {
        student: {
          findFirst: async ({ where }: { where: { id: string; institutionId: string } }) =>
            where.id === studentInstA && where.institutionId === instA
              ? {
                  id: studentInstA,
                  fullName: "Vikram Banerjee",
                  firstName: "Vikram",
                  lastName: "Banerjee",
                  studentUniqueId: "STU-9",
                  rollNumber: "9",
                  admissionNumber: "ADM-9",
                }
              : null,
        },
        feeInvoice: {
          findMany: async () => mockInvoices,
        },
        feePayment: {
          findMany: async () => mockPayments,
        },
        platformSetting: {
          findUnique: async () => mockRefundSetting,
        },
      },
    },
  });

  try {
    const route = await import(`../app/api/admin/fees/ledger/route?t=${Date.now()}`);

    // Cross-institution student rejected
    const crossRes = await route.GET(
      new NextRequest(`http://localhost/api/admin/fees/ledger?studentId=${studentInstB}`),
    );
    assert.equal(crossRes.status, 404);

    // 1. Full payment
    mockInvoices = [
      {
        id: "inv-full",
        invoiceNumber: "INV-FULL",
        title: "Tuition",
        totalAmount: 5000,
        paidAmount: 5000,
        outstandingAmount: 0,
        dueDate: new Date("2026-12-10T00:00:00.000Z"),
        status: "PAID",
        createdAt: new Date("2026-12-01T00:00:00.000Z"),
      },
    ];
    mockPayments = [
      {
        id: "pay-full",
        amount: 5000,
        paymentMethod: "CASH",
        transactionRef: "CASH-1",
        status: "SUCCESS",
        createdAt: new Date("2026-12-02T00:00:00.000Z"),
        invoiceId: "inv-full",
        receipt: { receiptNumber: "REC-1" },
      },
    ];
    mockRefundSetting = null;
    let res = await route.GET(new NextRequest(`http://localhost/api/admin/fees/ledger?studentId=${studentInstA}`));
    let json = await res.json();
    assert.deepEqual(json.data.summary, {
      totalInvoiced: 5000,
      totalBilled: 5000,
      totalPaid: 5000,
      totalRefunded: 0,
      totalOutstanding: 0,
      currentBalance: 0,
    });
    assert.equal(json.data.entries.some((e: { id: string }) => e.id.startsWith("HIST-")), false);

    // 2. Partial paise-precision payment (avoids float drift)
    mockInvoices = [
      {
        id: "inv-paise",
        invoiceNumber: "INV-PAISE",
        title: "Lab Fee",
        totalAmount: 1000.55,
        paidAmount: 400.25,
        outstandingAmount: 600.3,
        dueDate: new Date("2026-12-10T00:00:00.000Z"),
        status: "PARTIAL",
        createdAt: new Date("2026-12-01T00:00:00.000Z"),
      },
    ];
    mockPayments = [
      {
        id: "pay-paise",
        amount: 400.25,
        paymentMethod: "UPI",
        transactionRef: "UPI-1",
        status: "SUCCESS",
        createdAt: new Date("2026-12-02T00:00:00.000Z"),
        invoiceId: "inv-paise",
        receipt: { receiptNumber: "REC-2" },
      },
    ];
    res = await route.GET(new NextRequest(`http://localhost/api/admin/fees/ledger?studentId=${studentInstA}`));
    json = await res.json();
    assert.equal(json.data.summary.totalOutstanding, 600.3);
    assert.equal(json.data.summary.currentBalance, 600.3);

    // 3 & 4. Multiple refunds after successful payment + malformed/other-student/duplicate refund records ignored
    mockInvoices = [
      {
        id: "inv-ref",
        invoiceNumber: "INV-REF",
        title: "Hostel Fee",
        totalAmount: 10000,
        paidAmount: 5000,
        outstandingAmount: 5000,
        dueDate: new Date("2026-12-10T00:00:00.000Z"),
        status: "PARTIAL",
        createdAt: new Date("2026-12-01T00:00:00.000Z"),
      },
    ];
    mockPayments = [
      {
        id: "pay-ref",
        amount: 10000,
        paymentMethod: "CASH",
        transactionRef: "CASH-REF",
        status: "SUCCESS",
        createdAt: new Date("2026-12-02T00:00:00.000Z"),
        invoiceId: "inv-ref",
        receipt: { receiptNumber: "REC-3" },
      },
    ];
    mockRefundSetting = {
      value: [
        null,
        { id: "bad-amt", invoiceId: "inv-ref", studentId: studentInstA, amount: "NaN" },
        { id: "other-stu", invoiceId: "inv-ref", studentId: studentInstB, amount: 999 },
        { id: "ref-1", paymentId: "pay-ref", invoiceId: "inv-ref", invoiceNumber: "INV-REF", studentId: studentInstA, amount: 3000, reason: "Excess fee", refundMode: "CASH", createdAt: "2026-12-03T10:00:00.000Z" },
        { id: "ref-1", paymentId: "pay-ref", invoiceId: "inv-ref", invoiceNumber: "INV-REF", studentId: studentInstA, amount: 3000, reason: "Duplicate entry", refundMode: "CASH", createdAt: "2026-12-03T10:00:00.000Z" },
        { id: "ref-2", paymentId: "pay-ref", invoiceId: "inv-ref", invoiceNumber: "INV-REF", studentId: studentInstA, amount: 2000, reason: "Security adjust", refundMode: "BANK_TRANSFER", createdAt: "2026-12-04T10:00:00.000Z" },
      ],
    };
    res = await route.GET(new NextRequest(`http://localhost/api/admin/fees/ledger?studentId=${studentInstA}`));
    json = await res.json();
    assert.deepEqual(json.data.summary, {
      totalInvoiced: 10000,
      totalBilled: 10000,
      totalPaid: 5000,
      totalRefunded: 5000,
      totalOutstanding: 5000,
      currentBalance: 5000,
    });
    assert.equal(json.data.entries.filter((e: { status: string }) => e.status === "REFUNDED").length, 2);

    // 5. Historical invoice with paidAmount > 0 and no FeePayment rows
    mockInvoices = [
      {
        id: "inv-hist",
        invoiceNumber: "INV-HIST",
        title: "Opening Tuition",
        totalAmount: 3000,
        paidAmount: 2400,
        outstandingAmount: 600,
        dueDate: new Date("2026-12-10T00:00:00.000Z"),
        status: "PARTIAL",
        createdAt: new Date("2026-12-01T00:00:00.000Z"),
      },
    ];
    mockPayments = [];
    mockRefundSetting = null;
    res = await route.GET(new NextRequest(`http://localhost/api/admin/fees/ledger?studentId=${studentInstA}`));
    json = await res.json();
    assert.deepEqual(json.data.summary, {
      totalInvoiced: 3000,
      totalBilled: 3000,
      totalPaid: 2400,
      totalRefunded: 0,
      totalOutstanding: 600,
      currentBalance: 600,
    });
    assert.equal(json.data.entries.some((e: { id: string }) => e.id === "HIST-inv-hist"), true);

    // 6 & 7. Mixed historical (4000) + new live payment (3000) + refund (1000) => paidAmount = 6000, outstanding = 4000
    mockInvoices = [
      {
        id: "inv-mix",
        invoiceNumber: "INV-MIX",
        title: "Mixed Term",
        totalAmount: 10000,
        paidAmount: 6000,
        outstandingAmount: 4000,
        dueDate: new Date("2026-12-10T00:00:00.000Z"),
        status: "PARTIAL",
        createdAt: new Date("2026-12-01T00:00:00.000Z"),
      },
    ];
    mockPayments = [
      {
        id: "pay-mix",
        amount: 3000,
        paymentMethod: "CASH",
        transactionRef: "CASH-MIX",
        status: "SUCCESS",
        createdAt: new Date("2026-12-02T00:00:00.000Z"),
        invoiceId: "inv-mix",
        receipt: { receiptNumber: "REC-MIX" },
      },
    ];
    mockRefundSetting = {
      value: [
        {
          id: "ref-mix",
          paymentId: "pay-mix",
          invoiceId: "inv-mix",
          invoiceNumber: "INV-MIX",
          studentId: studentInstA,
          amount: 1000,
          reason: "Partial refund",
          refundMode: "CASH",
          createdAt: "2026-12-03T10:00:00.000Z",
        },
      ],
    };
    res = await route.GET(new NextRequest(`http://localhost/api/admin/fees/ledger?studentId=${studentInstA}`));
    json = await res.json();
    assert.deepEqual(json.data.summary, {
      totalInvoiced: 10000,
      totalBilled: 10000,
      totalPaid: 6000,
      totalRefunded: 1000,
      totalOutstanding: 4000,
      currentBalance: 4000,
    });
    const histEntry = json.data.entries.find((e: { id: string }) => e.id === "HIST-inv-mix");
    assert.equal(histEntry?.amount, 4000);
  } finally {
    restore();
  }
});
