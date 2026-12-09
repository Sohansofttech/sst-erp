import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import Module from "node:module";
import { NextRequest } from "next/server";
import {
  buildUpiPaymentUri,
  isValidUpiVpa,
  validateOfflinePaymentInput,
} from "../lib/fees/offline-collection";

const originalLoad = (Module as any)._load;

function mockModules(mocks: Record<string, any>) {
  (Module as any)._load = function (request: string, parent: any, isMain: boolean) {
    if (Object.prototype.hasOwnProperty.call(mocks, request)) {
      return mocks[request];
    }
    return originalLoad.apply(this, arguments);
  };
  return () => {
    (Module as any)._load = originalLoad;
  };
}

test("UPI URI builder encodes institution VPA, amount, invoice reference, and INR currency", () => {
  assert.equal(isValidUpiVpa("accounts@icici"), true);
  assert.equal(isValidUpiVpa("invalid-vpa"), false);

  const uri = buildUpiPaymentUri({
    upiId: "accounts@icici",
    displayName: "Aarohan Institute",
    amount: 12500.5,
    invoiceNumber: "INV-2026-00001",
    paymentRef: "UPI-INV-001",
  });

  assert.ok(uri.startsWith("upi://pay?"));
  const parsed = new URL(uri);
  assert.equal(parsed.searchParams.get("pa"), "accounts@icici");
  assert.equal(parsed.searchParams.get("pn"), "Aarohan Institute");
  assert.equal(parsed.searchParams.get("am"), "12500.50");
  assert.equal(parsed.searchParams.get("cu"), "INR");
  assert.equal(parsed.searchParams.get("tr"), "UPI-INV-001");
});

test("Offline payment validation rejects unconfirmed POS/UPI, overpayment, and sensitive card data", () => {
  // Overpayment blocked
  assert.throws(
    () =>
      validateOfflinePaymentInput({
        paymentMethod: "CASH",
        amount: 6000,
        outstandingAmount: 5000,
        confirmed: true,
      }),
    /exceeds outstanding balance/
  );

  // Unconfirmed POS blocked
  assert.throws(
    () =>
      validateOfflinePaymentInput({
        paymentMethod: "CREDIT_CARD",
        amount: 1000,
        outstandingAmount: 5000,
        transactionRef: "POS-123",
        confirmed: false,
      }),
    /explicitly confirmed/
  );

  // Missing POS ref or placeholder blocked
  assert.throws(
    () =>
      validateOfflinePaymentInput({
        paymentMethod: "CREDIT_CARD",
        amount: 1000,
        outstandingAmount: 5000,
        transactionRef: "OFFLINE-PAY-123",
        confirmed: true,
      }),
    /POS transaction reference is required/
  );

  // Unconfirmed UPI or missing UTR blocked
  assert.throws(
    () =>
      validateOfflinePaymentInput({
        paymentMethod: "UPI",
        amount: 1000,
        outstandingAmount: 5000,
        transactionRef: "UTR123456789012",
        confirmed: false,
      }),
    /verified and confirmed/
  );

  // Full PAN / CVV / PIN rejected
  assert.throws(
    () =>
      validateOfflinePaymentInput({
        paymentMethod: "CASH",
        amount: 1000,
        outstandingAmount: 5000,
        remarks: "Card 4111222233334444 CVV 123",
        confirmed: true,
      }),
    /Sensitive card numbers, CVV, or PIN/
  );
});

test("recordFeePayment handles Cash, Card POS, UPI, partial payments, duplicate refs, and tenant isolation", async () => {
  const invoices = new Map<string, any>([
    [
      "inv-1",
      {
        id: "inv-1",
        institutionId: "inst-1",
        studentId: "stu-1",
        invoiceNumber: "INV-2026-00001",
        title: "Tuition Fee",
        totalAmount: 10000,
        paidAmount: 0,
        outstandingAmount: 10000,
        status: "UNPAID",
      },
    ],
  ]);
  const payments: any[] = [];
  const receipts: any[] = [];
  const audits: any[] = [];

  const txMock = {
    $executeRaw: async () => {
      const latestPay = payments[payments.length - 1];
      if (latestPay) {
        audits.push({ entityId: latestPay.id, userId: "cashier-1" });
      }
      return 1;
    },
    $queryRaw: async () => [],
    feeInvoice: {
      findFirst: async ({ where }: any) => {
        const inv = invoices.get(where.id);
        return inv && inv.institutionId === where.institutionId ? inv : null;
      },
      update: async ({ where, data }: any) => {
        const inv = invoices.get(where.id);
        Object.assign(inv, data);
        return inv;
      },
    },
    feePayment: {
      findFirst: async ({ where }: any) =>
        payments.find(
          (p) =>
            p.transactionRef === where.transactionRef &&
            p.institutionId === where.institutionId
        ) || null,
      create: async ({ data }: any) => {
        const p = { id: `pay-${payments.length + 1}`, ...data, createdAt: new Date() };
        payments.push(p);
        return p;
      },
    },
    feeReceipt: {
      findUnique: async ({ where }: any) =>
        receipts.find((r) => r.feePaymentId === where.feePaymentId) || null,
      create: async ({ data }: any) => {
        const r = { id: `rec-${receipts.length + 1}`, ...data, issuedDate: new Date() };
        receipts.push(r);
        return r;
      },
    },
    auditLog: {
      create: async ({ data }: any) => {
        audits.push(data);
        return data;
      },
    },
  };

  const restore = mockModules({
    "@/lib/db": {
      __esModule: true,
      default: {
        $transaction: async (fn: any) => fn(txMock),
        feePayment: {
          findMany: async ({ where }: any) =>
            payments.filter(
              (p) => p.institutionId === where.institutionId && p.status === where.status
            ),
          count: async () => 1,
        },
        auditLog: {
          findMany: async () =>
            audits.map((a) => ({
              entityId: a.entityId,
              userId: a.userId,
              user: { fullName: "Kiran Rao", email: "kiran@inst.edu" },
            })),
        },
      },
    },
    "@/lib/db/concurrency": {
      acquireInstitutionAdvisoryLock: async () => {},
      lockAdmissionForUpdate: async () => {},
      lockFeeInvoiceForUpdate: async () => {},
    },
    "./notification.service": {
      sendNotification: async () => {},
      notifyStudentAndParents: async () => {},
      notifyAdmissionApplicant: async () => {},
      notifyTransportAssignment: async () => {},
      notifySubjectAllocation: async () => {},
    },
    "./email.service": {
      sendAnnouncementNotification: async () => {},
      sendPasswordSetupInvitation: async () => {},
      sendRoleCredentialInvitation: async () => {},
      getAppBaseUrl: () => "http://localhost:3000",
      getRolePortalLoginUrl: () => "http://localhost:3000/login",
    },
  });

  try {
    const svc = await import(`../lib/services/institution-admin.service?t=${Date.now()}`);

    // 1. Partial Cash payment
    const cashRes = await svc.recordFeePayment("inst-1", {
      invoiceId: "inv-1",
      studentId: "stu-1",
      amount: 4000,
      paymentMethod: "CASH",
      transactionRef: "CASH-TEST-1",
      actorUserId: "cashier-1",
      remarks: "Partial cash",
      confirmed: true,
    });
    assert.equal(cashRes.payment.paymentMethod, "CASH");
    assert.ok(cashRes.receipt.receiptNumber.startsWith("REC-"));
    assert.equal(cashRes.remainingBalance, 6000);
    assert.equal(invoices.get("inv-1").status, "PARTIAL");

    // 2. Partial Card POS payment
    const cardRes = await svc.recordFeePayment("inst-1", {
      invoiceId: "inv-1",
      studentId: "stu-1",
      amount: 3000,
      paymentMethod: "CREDIT_CARD",
      transactionRef: "POS-RRN-999111",
      actorUserId: "cashier-1",
      terminalId: "TID-01",
      cardNetwork: "VISA",
      authCode: "AUTH01",
      confirmed: true,
    });
    assert.equal(cardRes.payment.paymentMethod, "CARD_POS");
    assert.equal(cardRes.remainingBalance, 3000);

    // 3. Duplicate POS ref rejected
    await assert.rejects(
      () =>
        svc.recordFeePayment("inst-1", {
          invoiceId: "inv-1",
          studentId: "stu-1",
          amount: 1000,
          paymentMethod: "CREDIT_CARD",
          transactionRef: "POS-RRN-999111",
          confirmed: true,
        }),
      /Duplicate payment transaction reference/
    );

    // 4. Final UPI payment
    const upiRes = await svc.recordFeePayment("inst-1", {
      invoiceId: "inv-1",
      studentId: "stu-1",
      amount: 3000,
      paymentMethod: "UPI",
      transactionRef: "434219881234",
      actorUserId: "cashier-1",
      confirmed: true,
    });
    assert.equal(upiRes.payment.paymentMethod, "UPI");
    assert.equal(upiRes.remainingBalance, 0);
    assert.equal(invoices.get("inv-1").status, "PAID");

    // 5. Cross-institution tenant isolation
    await assert.rejects(
      () =>
        svc.recordFeePayment("inst-other", {
          invoiceId: "inv-1",
          studentId: "stu-1",
          amount: 100,
          paymentMethod: "CASH",
          transactionRef: "CASH-OTHER",
          confirmed: true,
        }),
      /does not belong to this institution/
    );

    // 6. Daily collection breakdown
    const daily = await svc.getDailyFeeCollectionSummary("inst-1");
    assert.equal(daily.totalCash, 4000);
    assert.equal(daily.totalCard, 3000);
    assert.equal(daily.totalUpi, 3000);
    assert.equal(daily.overallCollection, 10000);
    assert.equal(daily.transactionCount, 3);
    assert.equal(daily.pendingOrFailedCount, 1);
    assert.equal(daily.cashierBreakdown[0].cashierId, "cashier-1");
  } finally {
    restore();
  }
});

test("POST /api/admin/fees GENERATE_UPI_QR does not mark invoice paid and enforces auth", async () => {
  let invoiceUpdateCalled = false;
  let allowAuth = true;

  const restore = mockModules({
    "@/lib/security/admin-auth": {
      resolveAdminContext: async () => {
        if (!allowAuth) throw new Error("Forbidden");
        return { institutionId: "inst-1", userId: "cashier-1" };
      },
      requireActiveSubscription: async () => {
        if (!allowAuth) throw new Error("Forbidden");
        return { institutionId: "inst-1", userId: "cashier-1", permissions: ["fees:write"], userRole: "ACCOUNTANT" };
      },
      handleAdminApiError: (err: any) =>
        new Response(JSON.stringify({ success: false, error: err?.message }), { status: 403 }),
    },
    "@/lib/security/division-context": {
      resolveAuthorizedDivisionFilter: async () => ({ context: { institutionId: "inst-1" }, divisionId: undefined }),
    },
    "@/lib/security/support-access": { requireReadReq: async () => {}, requireWriteReq: async () => {} },
    "@/lib/auth/session": {
      ForbiddenError: class ForbiddenError extends Error {},
      UnauthorizedError: class UnauthorizedError extends Error {},
    },
    "@/lib/db": {
      __esModule: true,
      default: {
        feeInvoice: {
          findFirst: async () => ({
            id: "inv-1",
            institutionId: "inst-1",
            invoiceNumber: "INV-2026-00001",
            outstandingAmount: 5000,
            student: { id: "stu-1", fullName: "Parthiv Dega", admissionNumber: "ADM-1" },
          }),
          update: async () => {
            invoiceUpdateCalled = true;
          },
        },
        institution: { findUnique: async () => ({ name: "Aarohan Institute" }) },
        auditLog: { create: async () => ({}) },
      },
    },
    "@/lib/services/payment-gateway.service": {
      PaymentGatewayService: {
        getInstitutionUpiConfig: async () => ({
          upiId: "aarohan@icici",
          displayName: "Aarohan Institute",
          isEnabled: true,
        }),
      },
    },
    "@/lib/services/institution-admin.service": {
      getFeeInvoices: async () => [],
      createFeeInvoice: async () => ({}),
      recordFeePayment: async () => ({}),
      getDailyFeeCollectionSummary: async () => ({}),
      assignFeeStructure: async () => ({}),
      applyFeeConcession: async () => ({}),
      getFeeStructures: async () => [],
      saveFeeStructure: async () => ({}),
      getFeeRefunds: async () => [],
      processFeeRefund: async () => ({}),
      recordAuditLog: async () => ({}),
    },
  });

  try {
    const route = await import(`../app/api/admin/fees/route?t=${Date.now()}`);
    const qrRes = await route.POST(
      new NextRequest("http://localhost/api/admin/fees", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "GENERATE_UPI_QR", invoiceId: "inv-1", amount: 2500 }),
      })
    );
    assert.equal(qrRes.status, 200);
    const qrJson = await qrRes.json();
    assert.ok(qrJson.data.qrDataUrl.startsWith("data:image/png;base64,"));
    assert.ok(qrJson.data.upiUri.includes("am=2500.00"));
    assert.equal(invoiceUpdateCalled, false);

    allowAuth = false;
    const unauthRes = await route.POST(
      new NextRequest("http://localhost/api/admin/fees", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "PAYMENT", invoiceId: "inv-1", studentId: "stu-1", amount: 100, paymentMethod: "CASH" }),
      })
    );
    assert.equal(unauthRes.status, 403);
  } finally {
    restore();
  }
});

test("Existing online fee-payment.service.ts and AdminSidebar Offline Fee Counter placement remain intact", () => {
  const onlineFeeSrc = fs.readFileSync(
    path.join(process.cwd(), "lib/services/fee-payment.service.ts"),
    "utf8"
  );
  assert.match(onlineFeeSrc, /export async function settleCapturedFeePayment/);

  const sidebarSrc = fs.readFileSync(
    path.join(process.cwd(), "components/layout/AdminSidebar.tsx"),
    "utf8"
  );
  const studentDirIdx = sidebarSrc.indexOf("Student Directory (Read-Only)");
  const counterIdx = sidebarSrc.indexOf("Offline Fee Counter");
  assert.ok(studentDirIdx > 0 && counterIdx > studentDirIdx);
});
