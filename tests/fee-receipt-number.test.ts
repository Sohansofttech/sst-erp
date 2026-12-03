import assert from "node:assert/strict";
import Module from "node:module";
import { createHmac } from "node:crypto";
import { test } from "node:test";

test("manual and verified payments generate distinct receipts without counting existing receipts", async () => {
  const originalLoad = Reflect.get(Module, "_load");
  const invoice = {
    id: "invoice-1", institutionId: "institution-1", studentId: "student-1",
    status: "UNPAID", outstandingAmount: 100, paidAmount: 0, totalAmount: 100,
    title: "Fees", invoiceNumber: "INV-1", student: { userId: "user-1" },
  };
  const receiptNumbers: string[] = [];
  const tx = {
    feeInvoice: {
      findFirst: async () => invoice,
      update: async () => invoice,
    },
    feePayment: {
      findFirst: async () => null,
      create: async () => ({ id: "payment-1" }),
    },
    feeReceipt: {
      create: async ({ data }: { data: { receiptNumber: string } }) => {
        receiptNumbers.push(data.receiptNumber);
        return data;
      },
    },
  };
  const db = {
    feeInvoice: { findUnique: async () => invoice },
    feePayment: { findUnique: async () => null, findFirst: async () => null },
    $transaction: async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx),
  };
  Reflect.set(Module, "_load", function (this: unknown, request: string, ...args: unknown[]) {
    if (request === "server-only") return {};
    if (request === "@/lib/db" || request === "../db") return { __esModule: true, default: db, db };
    if (request === "./notification.service") return { notifyStudentAndParents: async () => {}, sendNotification: async () => {} };
    if (request === "./audit.service") return { recordAudit: async () => {} };
    if (request === "./payment-gateway.service") return { PaymentGatewayService: { getDecryptedDefaultGateway: async () => ({ credentials: { keySecret: "test-secret" } }) } };
    return Reflect.apply(originalLoad, this, [request, ...args]);
  });
  try {
    const { recordFeePayment } = await import("../lib/services/institution-admin.service");
    const { verifyAndProcessPayment } = await import("../lib/services/payment.service");
    await recordFeePayment("institution-1", { invoiceId: "invoice-1", studentId: "student-1", amount: 10, paymentMethod: "UPI", transactionRef: "txn-1" });
    const signature = createHmac("sha256", "test-secret").update("order-1|txn-2").digest("hex");
    await verifyAndProcessPayment({
      institutionId: "institution-1", studentId: "student-1", invoiceId: "invoice-1", amount: 10,
      paymentMethod: "UPI", gatewayOrderId: "order-1", gatewayTransactionId: "txn-2", gatewaySignature: signature,
    });
    assert.equal(receiptNumbers.length, 2);
    assert.notEqual(receiptNumbers[0], receiptNumbers[1]);
    for (const number of receiptNumbers) assert.match(number, /^REC-\d{4}-[A-F0-9]{12}$/);
  } finally {
    Reflect.set(Module, "_load", originalLoad);
  }
});
