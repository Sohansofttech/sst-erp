import test from "node:test";
import assert from "node:assert/strict";
import Module from "node:module";
import {
  parseOfflineCollectionRequest,
  FeeCollectionError,
} from "../lib/services/fee-collection.service";
import {
  getReportingDateString,
  getReportingDayRange,
  isValidReportingDate,
} from "../lib/fees/day-boundary";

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

const STUDENT_ID = "11111111-1111-4111-8111-111111111111";
const INVOICE_ID = "22222222-2222-4222-8222-222222222222";

const FeeCollectionErrorMatcher = (error: any) =>
  error instanceof FeeCollectionError && error.statusCode === 400;

test("offline collection parser canonicalises legacy method aliases", () => {
  const card = parseOfflineCollectionRequest({
    studentId: STUDENT_ID,
    invoiceId: INVOICE_ID,
    paymentMethod: "CREDIT_CARD",
    amount: "1250.50",
    methodDetails: { reference: "POS-RRN-1" },
  });
  assert.equal(card.paymentMethod, "CARD_POS");
  assert.equal(card.amount, 1250.5);
  assert.equal(card.transactionRef, "CARD_POS-POS-RRN-1");

  const bank = parseOfflineCollectionRequest({
    studentId: STUDENT_ID,
    invoiceId: INVOICE_ID,
    paymentMethod: "NET_BANKING",
    amount: "500",
    methodDetails: { reference: "NEFT-UTR-9", transferDate: "2026-12-09" },
  });
  assert.equal(bank.paymentMethod, "BANK_TRANSFER");
  assert.equal(bank.transactionRef, "BANK_TRANSFER-NEFT-UTR-9");

  const cheque = parseOfflineCollectionRequest({
    studentId: STUDENT_ID,
    invoiceId: INVOICE_ID,
    paymentMethod: "DD",
    amount: "900",
    methodDetails: {
      chequeNumber: "CHQ-77",
      bankName: "State Bank",
      chequeDate: "2026-12-08",
    },
  });
  assert.equal(cheque.paymentMethod, "CHEQUE");
  assert.equal(cheque.transactionRef, "CHEQUE-CHQ-77");
});

test("offline collection parser rejects missing references and invalid amounts", () => {
  for (const method of ["UPI", "CARD_POS", "BANK_TRANSFER"]) {
    assert.throws(
      () =>
        parseOfflineCollectionRequest({
          studentId: STUDENT_ID,
          invoiceId: INVOICE_ID,
          paymentMethod: method,
          amount: "100",
          methodDetails: {},
        }),
      FeeCollectionErrorMatcher,
      `${method} must require a reference`,
    );
  }

  assert.throws(
    () =>
      parseOfflineCollectionRequest({
        studentId: STUDENT_ID,
        invoiceId: INVOICE_ID,
        paymentMethod: "CHEQUE",
        amount: "100",
        methodDetails: { chequeNumber: "C1" },
      }),
    /Cheque number, bank name, and a valid cheque date are required/,
  );

  assert.throws(
    () =>
      parseOfflineCollectionRequest({
        studentId: STUDENT_ID,
        invoiceId: INVOICE_ID,
        paymentMethod: "CASH",
        amount: "10.999",
      }),
    /valid payment amount/,
  );

  assert.throws(
    () =>
      parseOfflineCollectionRequest({
        studentId: STUDENT_ID,
        invoiceId: INVOICE_ID,
        paymentMethod: "PAYTM",
        amount: "100",
      }),
    /Unsupported payment method/,
  );
});

test("offline collection parser never trusts client status or verification flags", () => {
  const parsed = parseOfflineCollectionRequest({
    studentId: STUDENT_ID,
    invoiceId: INVOICE_ID,
    paymentMethod: "UPI",
    amount: "300",
    methodDetails: { reference: "UTR-55" },
    status: "SUCCESS",
    backendVerified: true,
    pendingVerification: false,
  });

  assert.equal(parsed.paymentMethod, "UPI");
  assert.equal(parsed.transactionRef, "UPI-UTR-55");
  assert.equal("status" in parsed, false);
  assert.equal("backendVerified" in parsed, false);
  assert.equal("pendingVerification" in parsed, false);
});

test("reporting day boundaries use Asia/Kolkata, not UTC midnight", () => {
  assert.equal(getReportingDateString(new Date("2026-12-08T18:31:00.000Z")), "2026-12-09");
  assert.equal(getReportingDateString(new Date("2026-12-08T18:29:00.000Z")), "2026-12-08");

  const range = getReportingDayRange("2026-12-09");
  assert.equal(range.start.toISOString(), "2026-12-08T18:30:00.000Z");
  assert.equal(range.end.toISOString(), "2026-12-09T18:29:59.999Z");

  assert.equal(isValidReportingDate("2026-02-29"), false);
  assert.equal(isValidReportingDate("2026-12-09"), true);
});

test("verifyOfflineFeePayment promotes PENDING to SUCCESS exactly once", async () => {
  const payments: any[] = [
    {
      id: "pay-pending-1",
      institutionId: "inst-1",
      invoiceId: "inv-1",
      studentId: "stu-1",
      amount: 3000,
      paymentMethod: "UPI",
      transactionRef: "UPI-UTR-1",
      gatewayOrderId: null,
      gatewaySignature: null,
      status: "PENDING",
      verifiedAt: null,
      backendVerified: false,
      createdAt: new Date(),
    },
  ];
  const receiptRows: any[] = [];
  const audits: any[] = [];
  const invoice = {
    id: "inv-1",
    institutionId: "inst-1",
    studentId: "stu-1",
    invoiceNumber: "INV-1",
    title: "Tuition",
    totalAmount: 10000,
    paidAmount: 1000,
    outstandingAmount: 9000,
    status: "PARTIAL",
  };

  const tx = {
    $executeRaw: async () => 1,
    $queryRaw: async () => [],
    feePayment: {
      findFirst: async ({ where }: any) => {
        if (where.id) {
          return (
            payments.find(
              (p) => p.id === where.id && p.institutionId === where.institutionId,
            ) || null
          );
        }
        // Duplicate-reference probe: only consider other SUCCESS rows.
        return (
          payments.find(
            (p) =>
              p.transactionRef === where.transactionRef &&
              p.institutionId === where.institutionId &&
              p.status === "SUCCESS" &&
              p.id !== where.NOT?.id,
          ) || null
        );
      },
      update: async ({ where, data }: any) => {
        const p = payments.find((row) => row.id === where.id);
        Object.assign(p, data);
        return p;
      },
    },
    feeInvoice: {
      findFirst: async ({ where }: any) =>
        where.id === invoice.id ? invoice : null,
      update: async ({ data }: any) => {
        Object.assign(invoice, data);
        return invoice;
      },
    },
    feeReceipt: {
      findUnique: async ({ where }: any) =>
        receiptRows.find((r) => r.feePaymentId === where.feePaymentId) || null,
      create: async ({ data }: any) => {
        const row = { id: `rec-${receiptRows.length + 1}`, ...data };
        receiptRows.push(row);
        return row;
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
      default: { $transaction: async (fn: any) => fn(tx) },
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
    const svc = await import(
      `../lib/services/institution-admin.service?t=${Date.now()}`
    );

    const first = await svc.verifyOfflineFeePayment("inst-1", {
      paymentId: "pay-pending-1",
      actorUserId: "cashier-1",
      verificationReference: "BANK-UTR-VERIFIED-1",
    });

    assert.equal(first.status, "SUCCESS");
    assert.equal(first.alreadyProcessed, false);
    assert.equal(payments[0].status, "SUCCESS");
    assert.equal(payments[0].backendVerified, true);
    assert.equal(invoice.paidAmount, 4000);
    assert.equal(invoice.outstandingAmount, 6000);
    assert.equal(invoice.status, "PARTIAL");
    assert.equal(receiptRows.length, 1);
    assert.match(receiptRows[0].receiptNumber, /^REC-/);

    const second = await svc.verifyOfflineFeePayment("inst-1", {
      paymentId: "pay-pending-1",
      actorUserId: "cashier-1",
      verificationReference: "BANK-UTR-VERIFIED-1",
    });

    assert.equal(second.alreadyProcessed, true);
    assert.equal(receiptRows.length, 1, "retry must not issue a second receipt");
    assert.equal(invoice.paidAmount, 4000, "retry must not double-credit the invoice");

    await assert.rejects(
      () =>
        svc.verifyOfflineFeePayment("inst-other", {
          paymentId: "pay-pending-1",
          verificationReference: "BANK-UTR-VERIFIED-1",
        }),
      /Payment not found for this institution/,
    );
  } finally {
    restore();
  }
});
