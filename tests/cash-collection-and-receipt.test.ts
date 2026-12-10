import assert from "node:assert/strict";
import fs from "node:fs";
import Module from "node:module";
import path from "node:path";
import { NextRequest } from "next/server";
import { test } from "node:test";
import { PERMISSIONS } from "../lib/security/rbac";

const INST_ALPHA = "11111111-1111-4111-8111-111111111111";
const INST_BETA = "22222222-2222-4222-8222-222222222222";
const STUDENT_ALPHA = "33333333-3333-4333-8333-333333333333";
const INVOICE_ALPHA = "44444444-4444-4444-8444-444444444444";
const INVOICE_BETA = "55555555-5555-4555-8555-555555555555";
const ACTOR_USER = "66666666-6666-4666-8666-666666666666";

const originalLoad = (Module as any)._load;

function withMocks<T>(stubs: Record<string, any>, run: () => Promise<T>): Promise<T> {
  (Module as any)._load = function (request: string) {
    if (request === "server-only") return {};
    if (Object.prototype.hasOwnProperty.call(stubs, request)) {
      return stubs[request];
    }
    return originalLoad.apply(this, arguments);
  };
  return run().finally(() => {
    (Module as any)._load = originalLoad;
  });
}

test("Cash collection succeeds inside simulated legacy Postgres tx without poisoning (no 42P01/25P02)", async () => {
  const { resetFeeSchemaCapabilitiesForTests } = await import(
    "../lib/fees/schema-capabilities"
  );
  resetFeeSchemaCapabilitiesForTests();

  const invoices = [
    {
      id: INVOICE_ALPHA,
      institutionId: INST_ALPHA,
      studentId: STUDENT_ALPHA,
      invoiceNumber: "INV-2026-0001",
      title: "Tuition Fee",
      status: "UNPAID",
      totalAmount: 1000.5,
      paidAmount: 0,
      outstandingAmount: 1000.5,
      dueDate: new Date("2026-12-31"),
    },
    {
      id: INVOICE_BETA,
      institutionId: INST_BETA,
      studentId: STUDENT_ALPHA,
      invoiceNumber: "INV-BETA-0001",
      title: "Other Inst Fee",
      status: "UNPAID",
      totalAmount: 5000,
      paidAmount: 0,
      outstandingAmount: 5000,
      dueDate: new Date("2026-12-31"),
    },
  ];
  const payments: any[] = [];
  const receipts: any[] = [];
  const audits: any[] = [];

  const authState = {
    institutionId: INST_ALPHA,
    userId: ACTOR_USER,
    permissions: [PERMISSIONS.FEES_READ, PERMISSIONS.FEES_WRITE],
  };

  const dbStub: any = {
    $transaction: async (fn: any) => {
      // Simulate strict PostgreSQL transaction abort semantics:
      // any SQL/Prisma access to missing tables poisons tx (`txAborted = true`).
      let txAborted = false;
      const assertNotAborted = () => {
        if (txAborted) {
          throw new Error("25P02: current transaction is aborted, commands ignored until end of transaction block");
        }
      };

      const tx: any = {
        $queryRaw: async (strings: TemplateStringsArray) => {
          assertNotAborted();
          const sql = strings.join("?");
          if (sql.includes("information_schema")) return [];
          if (sql.includes("fee_receipt_sequences")) {
            txAborted = true;
            throw new Error('42P01: relation "fee_receipt_sequences" does not exist');
          }
          return [{ id: INVOICE_ALPHA }];
        },
        $executeRaw: async (strings: TemplateStringsArray) => {
          assertNotAborted();
          const sql = strings.join("?");
          if (sql.includes("fee_receipt_sequences")) {
            txAborted = true;
            throw new Error('42P01: relation "fee_receipt_sequences" does not exist');
          }
          if (sql.includes("INSERT INTO audit_logs")) {
            audits.push({ sql });
          }
          return 1;
        },
        feeReceiptConfig: {
          upsert: async () => {
            txAborted = true;
            throw new Error('42P01: relation "fee_receipt_configs" does not exist');
          },
        },
        feeInvoice: {
          findFirst: async ({ where }: any) => {
            assertNotAborted();
            return (
              invoices.find(
                (inv) =>
                  inv.id === where.id &&
                  (!where.institutionId || inv.institutionId === where.institutionId)
              ) || null
            );
          },
          update: async ({ where, data }: any) => {
            assertNotAborted();
            const inv = invoices.find((i) => i.id === where.id)!;
            Object.assign(inv, data);
            return inv;
          },
        },
        user: {
          findUnique: async ({ where }: any) => {
            assertNotAborted();
            return where.id === ACTOR_USER ? { id: ACTOR_USER, fullName: "Darshan Counter" } : null;
          },
        },
        feePayment: {
          findFirst: async ({ where }: any) => {
            assertNotAborted();
            return (
              payments.find(
                (p) =>
                  p.transactionRef === where.transactionRef &&
                  p.institutionId === where.institutionId
              ) || null
            );
          },
          create: async ({ data }: any) => {
            assertNotAborted();
            const row = { id: `pay-${payments.length + 1}`, createdAt: new Date(), ...data };
            payments.push(row);
            return row;
          },
        },
        feeReceipt: {
          findUnique: async ({ where }: any) => {
            assertNotAborted();
            return receipts.find((r) => r.feePaymentId === where.feePaymentId) || null;
          },
          create: async ({ data }: any) => {
            assertNotAborted();
            const row = { id: `rec-${receipts.length + 1}`, ...data };
            receipts.push(row);
            return row;
          },
        },
      };

      return fn(tx);
    },
  };

  await withMocks(
    {
      "@/lib/db": { __esModule: true, default: dbStub },
      "@/lib/security/support-access": {
        requireReadReq: async () => {},
        requireWriteReq: async () => {},
      },
      "@/lib/security/admin-auth": {
        requireActiveSubscription: async () => {
          if (!authState.permissions.includes(PERMISSIONS.FEES_WRITE)) {
            const err: any = new Error("Forbidden");
            err.status = 403;
            throw err;
          }
          return authState;
        },
        resolveAdminContext: async () => authState,
        handleAdminApiError: (err: any) =>
          Response.json(
            { success: false, error: err?.message || "Unexpected error" },
            { status: err?.statusCode || err?.status || 400 }
          ),
      },
      "./notification.service": {
        sendNotification: async () => {},
        notifyStudentAndParents: async () => {
          throw new Error("Simulated non-fatal notification provider error");
        },
        notifyAdmissionApplicant: async () => true,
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
    },
    async () => {
      const collectionRoute = await import(
        `../app/api/admin/fees/collection/route?t=${Date.now()}`
      );

      const idemKey = "11111111-aaaa-4111-8111-111111111111";
      const cashPayload = {
        institutionId: INST_BETA,
        invoiceId: INVOICE_ALPHA,
        studentId: STUDENT_ALPHA,
        amount: 400.25,
        paymentMethod: "CASH",
        remarks: "Counter cash",
        confirmed: true,
        idempotencyKey: idemKey,
        status: "FAILED",
      };

      const res1 = await collectionRoute.POST(
        new NextRequest("http://localhost/api/admin/fees/collection", {
          method: "POST",
          body: JSON.stringify(cashPayload),
        })
      );
      const body1 = await res1.json();
      assert.equal(res1.status, 200, JSON.stringify(body1));
      assert.equal(body1.success, true);
      assert.equal(body1.data.status, "SUCCESS");
      assert.equal(body1.data.payment.institutionId, INST_ALPHA);
      assert.equal(body1.data.remainingBalance, 600.25);
      assert.equal(invoices[0].paidAmount, 400.25);
      assert.equal(invoices[0].outstandingAmount, 600.25);
      assert.equal(invoices[0].status, "PARTIAL");
      assert.equal(receipts.length, 1);
      assert.match(receipts[0].receiptNumber, /^REC-\d{4}-[A-F0-9]{12}$/);
      assert.equal(receipts[0].copyMode, undefined, "must not write extended columns on legacy DB");

      // Idempotent retry
      const resRetry = await collectionRoute.POST(
        new NextRequest("http://localhost/api/admin/fees/collection", {
          method: "POST",
          body: JSON.stringify(cashPayload),
        })
      );
      assert.equal(resRetry.status, 200);
      const bodyRetry = await resRetry.json();
      assert.equal(bodyRetry.data.alreadyProcessed, true);
      assert.equal(payments.length, 1);
      assert.equal(receipts.length, 1);
      assert.equal(invoices[0].paidAmount, 400.25);

      // Excessive amount rejected
      const resExcess = await collectionRoute.POST(
        new NextRequest("http://localhost/api/admin/fees/collection", {
          method: "POST",
          body: JSON.stringify({
            invoiceId: INVOICE_ALPHA,
            studentId: STUDENT_ALPHA,
            amount: 600.26,
            paymentMethod: "CASH",
            confirmed: true,
            idempotencyKey: "22222222-aaaa-4111-8111-111111111111",
          }),
        })
      );
      assert.equal(resExcess.status, 400);

      // Unconfirmed cash rejected
      const resUnconfirmed = await collectionRoute.POST(
        new NextRequest("http://localhost/api/admin/fees/collection", {
          method: "POST",
          body: JSON.stringify({
            invoiceId: INVOICE_ALPHA,
            studentId: STUDENT_ALPHA,
            amount: 100,
            paymentMethod: "CASH",
            confirmed: false,
            idempotencyKey: "33333333-aaaa-4111-8111-111111111111",
          }),
        })
      );
      assert.equal(resUnconfirmed.status, 400);

      // Cross-institution invoice rejected
      const resCrossTenant = await collectionRoute.POST(
        new NextRequest("http://localhost/api/admin/fees/collection", {
          method: "POST",
          body: JSON.stringify({
            invoiceId: INVOICE_BETA,
            studentId: STUDENT_ALPHA,
            amount: 100,
            paymentMethod: "CASH",
            confirmed: true,
            idempotencyKey: "44444444-aaaa-4111-8111-111111111111",
          }),
        })
      );
      assert.equal(resCrossTenant.status, 400);
      assert.equal(payments.length, 1);

      // Unauthorized role rejected
      authState.permissions = [PERMISSIONS.FEES_READ];
      const resForbidden = await collectionRoute.POST(
        new NextRequest("http://localhost/api/admin/fees/collection", {
          method: "POST",
          body: JSON.stringify({
            invoiceId: INVOICE_ALPHA,
            studentId: STUDENT_ALPHA,
            amount: 100,
            paymentMethod: "CASH",
            confirmed: true,
            idempotencyKey: "55555555-aaaa-4111-8111-111111111111",
          }),
        })
      );
      assert.equal(resForbidden.status, 403);
    }
  );
});

test("Official two-copy and single-copy portrait receipt HTML and PDF match college references", async () => {
  await withMocks(
    {
      "@/lib/db": { __esModule: true, default: {} },
      "@/lib/services/institution-branding.service": {
        resolveInstitutionBranding: async () => ({ displayName: null, logoUrl: null }),
      },
    },
    async () => {
      const { DEFAULT_RECEIPT_CONFIG } = await import("../lib/services/fee-receipt.service");
      const { renderFeeReceiptHtml, renderFeeReceiptPdf } = await import(
        "../lib/services/fee-receipt-pdf.service"
      );

      const baseModel = {
        institution: {
          id: INST_ALPHA,
          name: "Aarohan Institute of Technology",
          code: "AIT",
          addressLines: ["42 Campus Road, Indiranagar 560038."],
          city: "Bengaluru",
          state: "Karnataka",
          country: "India",
          phone: "+91 80 1234 5678",
          email: "fees@example.edu",
          website: "https://example.edu/",
          logoUrl: "https://example.edu/logo.png",
          logoBuffer: null,
        },
        student: {
          id: STUDENT_ALPHA,
          fullName: "Aaruush M With Very Long Wrapped Name",
          admissionNumber: "AIT26001",
          rollNumber: "101",
          studentUniqueId: "STU-101",
          className: "1st PUC",
          sectionName: "A",
          courseName: "SCIENCE PCMB",
          academicYearName: "2026-27",
          guardianName: null,
          guardianPhone: null,
          guardianRelationship: null,
        },
        invoice: {
          invoiceNumber: "INV-2026-0001",
          title: "Tuition Fees",
          items: [{ description: "Tuition Fees Paid", amount: 30000 }],
          totalAmount: 30000,
          paidAmount: 30000,
          outstandingAmount: 0,
        },
        payment: {
          status: "SUCCESS",
          paymentMode: "CASH",
          transactionRef: "CASH-LONG-REFERENCE-1234567890ABCDEF",
          gatewayOrderId: null,
          paymentDate: new Date("2026-12-08T10:00:00.000Z"),
          verifiedAt: new Date("2026-12-08T10:00:00.000Z"),
          referenceBank: "-",
          remarks: null,
        },
        receipt: {
          receiptNumber: "AIT26/000003",
          issuedDate: new Date("2026-12-08T10:00:00.000Z"),
          amountPaid: 30000,
          paymentMode: "CASH",
          copyMode: "DUAL" as const,
          amountInWords: "Rupees Thirty Thousand Only",
          generatedByName: "Darshan",
        },
        config: {
          ...DEFAULT_RECEIPT_CONFIG,
          id: null,
          institutionId: INST_ALPHA,
          legalExemptionNote:
            "Under Schedule 1 articles 53 Exemption(B) of the India Stamp Act Charitable Institutions are not required to issue Stamp.",
        },
        signatureBuffer: null,
      };

      const dualHtml = renderFeeReceiptHtml(baseModel);
      assert.ok(dualHtml.includes("@page{size:A4 portrait;"));
      assert.ok(!dualHtml.includes("@page{size:A4 landscape"));
      assert.ok(dualHtml.includes('class="copy-stack"'));
      assert.ok(dualHtml.includes('class="cut-divider-row"'));
      assert.ok(dualHtml.includes(".no-print{display:none !important}"));
      assert.ok(dualHtml.includes("overflow-wrap:anywhere"));
      const collegeIdx = dualHtml.indexOf("COLLEGE COPY");
      const cutIdx = dualHtml.indexOf("CUT HERE");
      const studentIdx = dualHtml.indexOf("STUDENT COPY");
      assert.ok(collegeIdx > 0 && cutIdx > collegeIdx && studentIdx > cutIdx);
      assert.ok(dualHtml.includes("&#9986;"));
      assert.ok(dualHtml.includes("Academic Fee"));
      assert.ok(dualHtml.includes("Pay. Mode"));
      assert.ok(dualHtml.includes("Ref. No."));
      assert.ok(dualHtml.includes("Ref. Date"));
      assert.ok(dualHtml.includes("Ref. Bank"));
      assert.ok(dualHtml.includes("Generated By"));
      assert.ok(dualHtml.includes("Darshan"));
      assert.ok(dualHtml.includes("2026-2027"));
      assert.ok(dualHtml.includes("Subject to Bengaluru Jurisdiction"));
      assert.ok(dualHtml.includes("For, Aarohan Institute of Technology"));
      assert.ok(!dualHtml.includes("SST ERP INSTITUTIONAL CASHIER"));

      const dualPdf = await renderFeeReceiptPdf(baseModel);
      const dualPdfText = dualPdf.toString("latin1");
      assert.equal(dualPdf.subarray(0, 5).toString("ascii"), "%PDF-");
      assert.ok(dualPdfText.includes("595.28 841.89"));
      assert.equal((dualPdfText.match(/\/Type \/Page\b/g) || []).length, 1);

      const singleModel = {
        ...baseModel,
        receipt: { ...baseModel.receipt, copyMode: "SINGLE" as const },
        config: { ...baseModel.config, defaultCopyMode: "SINGLE" as const },
      };
      const singleHtml = renderFeeReceiptHtml(singleModel);
      assert.ok(singleHtml.includes("STUDENT DUPLICATE COPY"));
      assert.ok(!singleHtml.includes("CUT HERE"));

      const singlePdf = await renderFeeReceiptPdf(singleModel);
      const singlePdfText = singlePdf.toString("latin1");
      assert.equal(singlePdf.subarray(0, 5).toString("ascii"), "%PDF-");
      assert.ok(singlePdfText.includes("595.28 841.89"));
      assert.equal((singlePdfText.match(/\/Type \/Page\b/g) || []).length, 1);
    }
  );
});

test("Receipt route and UI print controls use isolated A4 portrait preview and hide portal chrome", async () => {
  const root = path.resolve(__dirname, "..");
  const feesPage = fs.readFileSync(path.join(root, "app/admin/fees/page.tsx"), "utf8");
  const workspace = fs.readFileSync(path.join(root, "components/admin/FeeCollectionWorkspace.tsx"), "utf8");
  const modal = fs.readFileSync(path.join(root, "components/ui/modal.tsx"), "utf8");
  const globalsCss = fs.readFileSync(path.join(root, "app/globals.css"), "utf8");

  assert.ok(!feesPage.includes("SST ERP INSTITUTIONAL CASHIER"));
  assert.ok(!feesPage.includes("onClick={() => window.print()}"));
  assert.ok(feesPage.includes("/api/admin/fees/receipts?html=1"));
  assert.ok(feesPage.includes("/api/admin/fees/receipts?download=1"));
  assert.ok(feesPage.includes("A4 Portrait"));
  assert.ok(workspace.includes("/api/admin/fees/receipts?html=1"));
  assert.ok(workspace.includes("A4 Portrait"));
  assert.ok(modal.includes("print:hidden"));
  assert.ok(globalsCss.includes("@media print"));
});
