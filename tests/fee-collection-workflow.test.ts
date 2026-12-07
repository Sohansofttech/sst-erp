import assert from "node:assert/strict";
import Module from "node:module";
import { test } from "node:test";
import {
  buildFeeCollectionStudentWhere,
  parseAmountInPaise,
} from "../lib/services/fee-collection.service";

test("fee collection amounts are accepted only as positive values with paise precision", () => {
  assert.equal(parseAmountInPaise("1250"), 125000);
  assert.equal(parseAmountInPaise("0.01"), 1);
  assert.equal(parseAmountInPaise("12.5"), 1250);
  assert.equal(parseAmountInPaise("0"), null);
  assert.equal(parseAmountInPaise("-1"), null);
  assert.equal(parseAmountInPaise("1.001"), null);
  assert.equal(parseAmountInPaise("12rupees"), null);
});

test("student collection search scopes institution, academic filters, parent name, and overdue invoices", () => {
  const now = new Date("2026-12-07T08:00:00.000Z");
  const where = buildFeeCollectionStudentWhere(
    "institution-a",
    {
      search: "  parent name  ",
      academicYearId: "year-a",
      classId: "class-a",
      sectionId: "section-a",
      feeStatus: "OVERDUE",
    },
    now,
  );

  assert.equal(where.institutionId, "institution-a");
  assert.equal(where.currentAcademicYearId, "year-a");
  assert.equal(where.currentClassId, "class-a");
  assert.equal(where.currentSectionId, "section-a");
  assert.equal((where.OR as Array<Record<string, unknown>>).length, 8);

  const invoices = where.feeInvoices as {
    some: { institutionId: string; dueDate: { lt: Date }; outstandingAmount: { gt: number } };
  };
  assert.equal(invoices.some.institutionId, "institution-a");
  assert.equal(invoices.some.outstandingAmount.gt, 0);
  assert.equal(invoices.some.dueDate.lt, now);
});

test("accountant fee collection issues receipt for cash and marks non-cash as pending verification", async () => {
  const originalLoad = Reflect.get(Module, "_load");
  const invoice = {
    id: "invoice-1",
    institutionId: "institution-1",
    studentId: "student-1",
    status: "UNPAID",
    outstandingAmount: 500,
    paidAmount: 0,
    totalAmount: 500,
    title: "Tuition Fee",
    invoiceNumber: "INV-1001",
  };
  const payments: Array<Record<string, unknown>> = [];
  let invoiceUpdates = 0;

  const tx = {
    user: {
      findUnique: async () => ({ name: "Accountant", fullName: "Asha Rao" }),
    },
    feeInvoice: {
      findFirst: async () => invoice,
      update: async ({ data }: { data: { paidAmount: number; outstandingAmount: number; status: string } }) => {
        invoiceUpdates += 1;
        invoice.paidAmount = data.paidAmount;
        invoice.outstandingAmount = data.outstandingAmount;
        invoice.status = data.status;
        return invoice;
      },
    },
    feePayment: {
      findFirst: async ({ where }: { where: { transactionRef?: string } }) =>
        payments.find((p) => p.transactionRef === where.transactionRef) || null,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const created = { id: `pay-${payments.length + 1}`, ...data };
        payments.push(created);
        return created;
      },
    },
    feeReceipt: {
      create: async ({ data }: { data: { receiptNumber: string; feePaymentId: string } }) => data,
      findUnique: async () => null,
    },
  };

  const db = {
    $transaction: async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx),
  };

  Reflect.set(Module, "_load", function (this: unknown, request: string, ...args: unknown[]) {
    if (request === "server-only") return {};
    if (request === "@/lib/db" || request === "../db") return { __esModule: true, default: db, db };
    if (request === "./notification.service") return { notifyStudentAndParents: async () => {}, sendNotification: async () => {} };
    if (request === "./audit.service") return { recordAudit: async () => {} };
    return Reflect.apply(originalLoad, this, [request, ...args]);
  });

  try {
    const { recordFeePayment } = await import("../lib/services/institution-admin.service");

    const cashResult = await recordFeePayment("institution-1", {
      invoiceId: "invoice-1",
      studentId: "student-1",
      amount: 200,
      paymentMethod: "CASH",
      transactionRef: "CASH-IDEMP-1",
      actorUserId: "user-1",
      idempotencyKey: "IDEMP-1",
      pendingVerification: false,
    });
    assert.equal(cashResult.status, "SUCCESS");
    assert.ok(cashResult.receipt?.receiptNumber);
    assert.equal(cashResult.collectorName, "Asha Rao");
    assert.equal(invoiceUpdates, 1);
    assert.equal(invoice.outstandingAmount, 300);

    const pendingResult = await recordFeePayment("institution-1", {
      invoiceId: "invoice-1",
      studentId: "student-1",
      amount: 150,
      paymentMethod: "UPI",
      transactionRef: "UPI-REF-1",
      actorUserId: "user-1",
      pendingVerification: true,
    });
    assert.equal(pendingResult.status, "PENDING");
    assert.equal(pendingResult.receipt, null);
    assert.equal(invoiceUpdates, 1);
    assert.equal(invoice.outstandingAmount, 300);
  } finally {
    Reflect.set(Module, "_load", originalLoad);
  }
});
