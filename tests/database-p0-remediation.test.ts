import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import path from "node:path";
import { assertDivisionTenant, assertTenant } from "../lib/security/tenant";
import {
  acquireInstitutionAdvisoryLock,
  generateSecureHexCode,
  lockAdmissionForUpdate,
  lockFeeInvoiceForUpdate,
} from "../lib/db/concurrency";

test("DB-035: assertTenant rejects empty institutionId and cross-tenant targets", () => {
  assert.throws(
    () => assertTenant({ userId: "u1", role: "ADMIN", institutionId: "" } as any, "inst-1"),
    /Tenant violation/
  );
  assert.throws(
    () => assertTenant({ userId: "u1", role: "ADMIN", institutionId: "inst-1" } as any, ""),
    /Tenant violation/
  );
  assert.throws(
    () => assertTenant({ userId: "u1", role: "ADMIN", institutionId: "inst-1" } as any, "inst-2"),
    /Tenant violation/
  );
  assert.doesNotThrow(() =>
    assertTenant({ userId: "u1", role: "ADMIN", institutionId: "inst-1" } as any, "inst-1")
  );
  assert.doesNotThrow(() =>
    assertTenant({ userId: "sa1", role: "SUPER_ADMIN", institutionId: "" } as any, "inst-2")
  );
});

test("DB-035: assertDivisionTenant rejects empty context or resource institutionId", () => {
  assert.throws(
    () => assertDivisionTenant({ institutionId: "" }, null),
    /Tenant violation/
  );
  assert.throws(
    () => assertDivisionTenant({ institutionId: "inst-1" }, null, ""),
    /Cross-tenant/
  );
  assert.throws(
    () => assertDivisionTenant({ institutionId: "inst-1" }, null, "inst-2"),
    /Cross-tenant/
  );
  assert.doesNotThrow(() =>
    assertDivisionTenant({ institutionId: "inst-1", isInstitutionWideAdmin: true }, "div-1", "inst-1")
  );
});

test("DB-027 / DB-028: concurrency helpers issue FOR UPDATE and advisory locks when tx supports raw SQL", async () => {
  const calls: string[] = [];
  const mockTx = {
    $queryRaw: async (strings: TemplateStringsArray) => {
      calls.push(strings.join("?").replace(/\s+/g, " ").trim());
      return [];
    },
    $executeRaw: async (strings: TemplateStringsArray) => {
      calls.push(strings.join("?").replace(/\s+/g, " ").trim());
      return 1;
    },
  };

  await lockFeeInvoiceForUpdate(mockTx, "inv-1", "inst-1");
  await lockAdmissionForUpdate(mockTx, "app-1", "inst-1");
  await acquireInstitutionAdvisoryLock(mockTx, "inst-1", "fee_invoice_number");

  assert.equal(calls.length, 3);
  assert.ok(calls[0].includes("FROM fee_invoices") && calls[0].includes("FOR UPDATE"));
  assert.ok(calls[1].includes("FROM admission_applications") && calls[1].includes("FOR UPDATE"));
  assert.ok(calls[2].includes("pg_advisory_xact_lock"));

  const code = generateSecureHexCode(6);
  assert.match(code, /^[0-9A-F]{12}$/);
});

test("DB-019 / DB-027 / DB-033: payment, webhook, and student LMS/electives enforce tenant scoping and tx safety", () => {
  const root = process.cwd();
  const webhookSrc = fs.readFileSync(
    path.join(root, "lib/services/payments/webhook-handler.ts"),
    "utf8"
  );
  assert.ok(webhookSrc.includes("lockFeeInvoiceForUpdate"), "webhook-handler must lock fee_invoices");
  assert.equal(
    /tx\.feeReceipt\.create[\s\S]{0,350}\.catch\(/.test(webhookSrc),
    false,
    "no swallowed tx.feeReceipt.create errors inside transaction"
  );
  assert.equal(webhookSrc.includes("Math.random()"), false, "no Math.random() for receipt numbers");

  const paymentSrc = fs.readFileSync(
    path.join(root, "lib/services/payment.service.ts"),
    "utf8"
  );
  assert.ok(paymentSrc.includes("lockFeeInvoiceForUpdate"), "payment.service must lock fee_invoices");
  assert.equal(
    paymentSrc.includes("where: { transactionRef: gatewayTransactionId }"),
    false,
    "transactionRef lookup must be scoped by institutionId"
  );

  const lmsSrc = fs.readFileSync(
    path.join(root, "app/api/student/lms/route.ts"),
    "utf8"
  );
  assert.ok(
    lmsSrc.includes("where: { id: assignmentId, institutionId: session.institutionId }") &&
      lmsSrc.includes("where: { id: quizId, institutionId: session.institutionId }"),
    "Student LMS must verify assignment and quiz institutionId"
  );

  const electivesSrc = fs.readFileSync(
    path.join(root, "app/api/student/electives/route.ts"),
    "utf8"
  );
  assert.ok(
    electivesSrc.includes("where: { id: electiveCourseId, institutionId: session.institutionId }"),
    "Student Electives must verify electiveCourse institutionId"
  );
});
