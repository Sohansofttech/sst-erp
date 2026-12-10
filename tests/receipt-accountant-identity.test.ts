import assert from "node:assert/strict";
import Module from "node:module";
import zlib from "node:zlib";
import { NextRequest } from "next/server";
import { test } from "node:test";
import { PERMISSIONS } from "../lib/security/rbac";

function extractPdfText(pdfBytes: Buffer): string {
  const raw = pdfBytes.toString("latin1");
  const streams: string[] = [raw];
  const regex = /stream\r?\n([\s\S]*?)endstream/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(raw)) !== null) {
    const chunk = Buffer.from(match[1], "latin1");
    let inflated = "";
    try {
      inflated = zlib.inflateSync(chunk).toString("latin1");
    } catch {
      inflated = chunk.toString("latin1");
    }
    streams.push(inflated);
    const unkerned = inflated.replace(/>\s*-?\d+(?:\.\d+)?\s*</g, "");
    const decodedHex = unkerned.replace(/<([0-9a-fA-F]{2,})>/g, (_, hex: string) =>
      hex.length % 2 === 0 ? Buffer.from(hex, "hex").toString("latin1") : _
    );
    streams.push(decodedHex);
  }
  return streams.join("\n");
}

const INST_ALPHA = "11111111-1111-4111-8111-111111111111";
const INST_BETA = "22222222-2222-4222-8222-222222222222";
const STUDENT_ALPHA = "33333333-3333-4333-8333-333333333333";
const INVOICE_ALPHA = "44444444-4444-4444-8444-444444444444";
const INVOICE_PENDING = "55555555-5555-4555-8555-555555555555";
const ACCOUNTANT_A_ID = "aaaa1111-1111-4111-8111-111111111111";
const ACCOUNTANT_B_ID = "bbbb2222-2222-4222-8222-222222222222";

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

test("Accountant A identity persists across Accountant B views (HTML/PDF/print), offline verification, idempotent retries, and legacy fallback", async () => {
  const { resetFeeSchemaCapabilitiesForTests } = await import(
    "../lib/fees/schema-capabilities"
  );
  resetFeeSchemaCapabilitiesForTests();

  const users = [
    {
      id: ACCOUNTANT_A_ID,
      institutionId: INST_ALPHA,
      fullName: "Kiran Rao",
      name: "krao",
      role: "DEPARTMENTAL",
    },
    {
      id: ACCOUNTANT_B_ID,
      institutionId: INST_ALPHA,
      fullName: "Meera Nair",
      name: "mnair",
      role: "DEPARTMENTAL",
    },
  ];
  const invoices = [
    {
      id: INVOICE_ALPHA,
      institutionId: INST_ALPHA,
      studentId: STUDENT_ALPHA,
      invoiceNumber: "INV-2026-0099",
      title: "Tuition Fees",
      status: "UNPAID",
      totalAmount: 15000,
      paidAmount: 0,
      outstandingAmount: 15000,
      dueDate: new Date("2026-12-31"),
      items: [{ description: "Tuition Fees Paid", amount: 15000 }],
    },
    {
      id: INVOICE_PENDING,
      institutionId: INST_ALPHA,
      studentId: STUDENT_ALPHA,
      invoiceNumber: "INV-2026-0100",
      title: "Hostel Fees",
      status: "UNPAID",
      totalAmount: 8000,
      paidAmount: 0,
      outstandingAmount: 8000,
      dueDate: new Date("2026-12-31"),
      items: [{ description: "Hostel Fees", amount: 8000 }],
    },
  ];
  const payments: any[] = [
    {
      id: "pay-pending-1",
      institutionId: INST_ALPHA,
      invoiceId: INVOICE_PENDING,
      studentId: STUDENT_ALPHA,
      amount: 8000,
      paymentMethod: "UPI",
      transactionRef: "UTR-889900112233",
      status: "PENDING",
      backendVerified: false,
      createdAt: new Date("2026-12-08T09:00:00Z"),
    },
  ];
  const receipts: any[] = [];
  const audits: any[] = [];

  const authState = {
    institutionId: INST_ALPHA,
    userId: ACCOUNTANT_A_ID,
    actorDisplayName: "Kiran Rao",
    permissions: [PERMISSIONS.FEES_READ, PERMISSIONS.FEES_WRITE],
  };

  const dbStub: any = {
    $transaction: async (fn: any) => {
      const tx: any = {
        $queryRaw: async (strings: TemplateStringsArray) => {
          const sql = strings.join("?");
          if (sql.includes("information_schema")) return [];
          return [{ id: INVOICE_ALPHA }];
        },
        $executeRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
          const sql = strings.join("?");
          if (sql.includes("INSERT INTO audit_logs")) {
            audits.push({
              id: values[0],
              institutionId: values[1],
              userId: values[2],
              actorUserId: values[3],
              action: values[4],
              entityType: values[5],
              entityId: values[6],
              newValuesJson: values[7],
              createdAt: new Date(),
            });
          }
          return 1;
        },
        feeInvoice: {
          findFirst: async ({ where }: any) =>
            invoices.find(
              (i) => i.id === where.id && i.institutionId === where.institutionId
            ) || null,
          update: async ({ where, data }: any) => {
            const inv = invoices.find((i) => i.id === where.id)!;
            Object.assign(inv, data);
            return inv;
          },
        },
        user: {
          findFirst: async ({ where }: any) =>
            users.find((u) => u.id === where.id) || null,
          findUnique: async ({ where }: any) =>
            users.find((u) => u.id === where.id) || null,
        },
        feePayment: {
          findFirst: async ({ where }: any) => {
            return (
              payments.find((p) => {
                if (where.institutionId && p.institutionId !== where.institutionId) {
                  return false;
                }
                if (where.id && p.id !== where.id) return false;
                if (where.invoiceId && p.invoiceId !== where.invoiceId) return false;
                if (where.gatewayOrderId && p.gatewayOrderId !== where.gatewayOrderId) {
                  return false;
                }
                if (where.transactionRef && p.transactionRef !== where.transactionRef) {
                  return false;
                }
                if (where.status && p.status !== where.status) return false;
                if (where.NOT?.id && p.id === where.NOT.id) return false;
                return true;
              }) || null
            );
          },
          create: async ({ data }: any) => {
            const row = {
              id: `pay-${payments.length + 1}`,
              createdAt: new Date("2026-12-08T10:00:00Z"),
              ...data,
            };
            payments.push(row);
            return row;
          },
          update: async ({ where, data }: any) => {
            const p = payments.find((item) => item.id === where.id)!;
            Object.assign(p, data);
            return p;
          },
        },
        feeReceipt: {
          findUnique: async ({ where }: any) =>
            receipts.find((r) => r.feePaymentId === where.feePaymentId) || null,
          create: async ({ data }: any) => {
            const row = { id: `rec-${receipts.length + 1}`, ...data };
            receipts.push(row);
            return row;
          },
        },
      };
      return fn(tx);
    },
    $queryRaw: async () => [],
    feeReceipt: {
      findFirst: async ({ where }: any) => {
        const rec = receipts.find(
          (r) =>
            r.institutionId === where.institutionId &&
            (!where.receiptNumber || r.receiptNumber === where.receiptNumber)
        );
        if (!rec) return null;
        const pay = payments.find((p) => p.id === rec.feePaymentId)!;
        const inv = invoices.find((i) => i.id === pay.invoiceId)!;
        return {
          ...rec,
          institution: {
            id: INST_ALPHA,
            name: "Aarohan Institute of Technology",
            code: "AIT",
            address: "42 Campus Road, Bengaluru",
            city: "Bengaluru",
            state: "Karnataka",
            country: "India",
            phone: "+91 80 1234 5678",
            email: "fees@example.edu",
            website: "https://example.edu/",
            logoUrl: null,
          },
          feePayment: {
            ...pay,
            student: {
              id: STUDENT_ALPHA,
              fullName: "Aaruush M",
              firstName: "Aaruush",
              lastName: "M",
              admissionNumber: "AIT26001",
              studentUniqueId: "STU-01",
              rollNumber: "101",
              currentSection: "A",
              currentAcademicYear: { name: "2026-27" },
              currentCourse: { name: "SCIENCE PCMB" },
              currentClass: { name: "1st PUC" },
            },
            invoice: inv,
          },
        };
      },
    },
    auditLog: {
      findFirst: async ({ where }: any) =>
        audits.find(
          (a) =>
            a.institutionId === where.institutionId &&
            a.entityType === where.entityType &&
            a.entityId === where.entityId
        ) || null,
    },
    user: {
      findFirst: async ({ where }: any) =>
        users.find((u) => u.id === where.id) || null,
      findUnique: async ({ where }: any) =>
        users.find((u) => u.id === where.id) || null,
    },
    platformInstitution: {
      findUnique: async () => null,
    },
  };

  await withMocks(
    {
      "@/lib/db": { __esModule: true, default: dbStub },
      "@/lib/security/admin-auth": {
        resolveAdminContext: async () => ({
          institutionId: authState.institutionId,
          userId: authState.userId,
          actorDisplayName: authState.actorDisplayName,
          userRole: "DEPARTMENTAL",
          permissions: authState.permissions,
        }),
        requireActiveSubscription: async () => {
          if (!authState.permissions.includes(PERMISSIONS.FEES_WRITE)) {
            const err: any = new Error("Forbidden: missing fees:write");
            err.status = 403;
            throw err;
          }
          return {
            institutionId: authState.institutionId,
            userId: authState.userId,
            actorDisplayName: authState.actorDisplayName,
            userRole: "DEPARTMENTAL",
            permissions: authState.permissions,
          };
        },
        handleAdminApiError: (err: any) =>
          new Response(JSON.stringify({ success: false, error: err?.message }), {
            status: err?.status || 400,
          }),
      },
      "@/lib/security/support-access": {
        requireReadReq: async () => undefined,
        requireWriteReq: async () => undefined,
      },
      "@/lib/services/notification.service": {
        notifyStudentAndParents: async () => undefined,
      },
      "@/lib/services/institution-branding.service": {
        resolveInstitutionBranding: async () => ({ displayName: null, logoUrl: null }),
      },
    },
    async () => {
      const collectionRoute = await import("../app/api/admin/fees/collection/route");
      const verifyRoute = await import("../app/api/admin/fees/collection/verify/route");
      const receiptsRoute = await import("../app/api/admin/fees/receipts/route");

      // 1. Accountant A submits cash collection; client spoofed generatedByName is ignored
      const idemKey = "99999999-aaaa-4111-8111-111111111111";
      const createRes = await collectionRoute.POST(
        new NextRequest("http://localhost/api/admin/fees/collection", {
          method: "POST",
          body: JSON.stringify({
            invoiceId: INVOICE_ALPHA,
            studentId: STUDENT_ALPHA,
            amount: 15000,
            paymentMethod: "CASH",
            confirmed: true,
            generatedByName: "Spoofed Fake Name",
            actorDisplayName: "Spoofed Actor",
            idempotencyKey: idemKey,
          }),
        })
      );
      const createdJson = await createRes.json();
      assert.equal(createRes.status, 200, JSON.stringify(createdJson));
      const receiptNumber = createdJson.data.receipt.receiptNumber;
      assert.equal(audits.length, 1);
      assert.equal(audits[0].actorUserId, ACCOUNTANT_A_ID);
      assert.ok(String(audits[0].newValuesJson).includes("Kiran Rao"));

      // 2. Retrying collection with same idempotencyKey must not duplicate payment or receipt
      const retryRes = await collectionRoute.POST(
        new NextRequest("http://localhost/api/admin/fees/collection", {
          method: "POST",
          body: JSON.stringify({
            invoiceId: INVOICE_ALPHA,
            studentId: STUDENT_ALPHA,
            amount: 15000,
            paymentMethod: "CASH",
            confirmed: true,
            idempotencyKey: idemKey,
          }),
        })
      );
      assert.equal(retryRes.status, 200);
      assert.equal(payments.length, 2);
      assert.equal(receipts.length, 1);

      // 3. Accountant B logs in and opens Accountant A's receipt across HTML, print, and PDF
      authState.userId = ACCOUNTANT_B_ID;
      authState.actorDisplayName = "Meera Nair";

      const htmlRes = await receiptsRoute.GET(
        new NextRequest(
          `http://localhost/api/admin/fees/receipts?html=1&receiptNumber=${encodeURIComponent(
            receiptNumber
          )}`
        )
      );
      assert.equal(htmlRes.status, 200);
      const htmlBody = await htmlRes.text();
      assert.equal(
        (htmlBody.match(/Kiran Rao/g) || []).length,
        2,
        "Both copies must show Accountant A"
      );
      assert.ok(!htmlBody.includes("Meera Nair"), "Viewer must not replace generator");
      assert.ok(!htmlBody.includes("Spoofed"), "Spoofed client name must not appear");
      assert.ok(!htmlBody.includes(ACCOUNTANT_A_ID), "User UUID must not leak");

      const printRes = await receiptsRoute.GET(
        new NextRequest(
          `http://localhost/api/admin/fees/receipts?print=1&receiptNumber=${encodeURIComponent(
            receiptNumber
          )}`
        )
      );
      const printBody = await printRes.text();
      assert.equal((printBody.match(/Kiran Rao/g) || []).length, 2);
      assert.ok(printBody.includes("window.print()"));

      const pdfRes = await receiptsRoute.GET(
        new NextRequest(
          `http://localhost/api/admin/fees/receipts?download=1&receiptNumber=${encodeURIComponent(
            receiptNumber
          )}`
        )
      );
      assert.equal(pdfRes.status, 200);
      const pdfBytes = Buffer.from(await pdfRes.arrayBuffer());
      const pdfText = extractPdfText(pdfBytes);
      assert.equal(pdfBytes.subarray(0, 5).toString("ascii"), "%PDF-");
      assert.ok(pdfText.includes("595.28 841.89"));
      assert.equal((pdfText.match(/Kiran Rao/g) || []).length, 2);
      assert.ok(!pdfText.includes("Meera Nair"));
      assert.ok(!pdfText.includes(ACCOUNTANT_A_ID));

      // 4. Accountant B verifying a PENDING offline payment records Meera Nair (not "Offline Verification")
      const verifyRes = await verifyRoute.POST(
        new NextRequest("http://localhost/api/admin/fees/collection/verify", {
          method: "POST",
          body: JSON.stringify({
            paymentId: "pay-pending-1",
            verificationReference: "UTR-BANK-CONFIRMED-1",
          }),
        })
      );
      const verifyJson = await verifyRes.json();
      assert.equal(verifyRes.status, 200, JSON.stringify(verifyJson));
      const verifiedReceiptNumber = verifyJson.data.receipt.receiptNumber;
      const verifiedHtmlRes = await receiptsRoute.GET(
        new NextRequest(
          `http://localhost/api/admin/fees/receipts?html=1&receiptNumber=${encodeURIComponent(
            verifiedReceiptNumber
          )}`
        )
      );
      const verifiedHtml = await verifiedHtmlRes.text();
      assert.equal((verifiedHtml.match(/Meera Nair/g) || []).length, 2);
      assert.ok(!verifiedHtml.includes("Offline Verification"));

      // 5. Historical receipt without stored generator uses neutral fallback "Not Recorded"
      audits.length = 0;
      const legacyHtmlRes = await receiptsRoute.GET(
        new NextRequest(
          `http://localhost/api/admin/fees/receipts?html=1&receiptNumber=${encodeURIComponent(
            receiptNumber
          )}`
        )
      );
      const legacyHtml = await legacyHtmlRes.text();
      assert.equal((legacyHtml.match(/Not Recorded/g) || []).length, 2);
      assert.ok(!legacyHtml.includes("Meera Nair"));

      const legacyPdfRes = await receiptsRoute.GET(
        new NextRequest(
          `http://localhost/api/admin/fees/receipts?download=1&receiptNumber=${encodeURIComponent(
            receiptNumber
          )}`
        )
      );
      const legacyPdfText = extractPdfText(Buffer.from(await legacyPdfRes.arrayBuffer()));
      assert.equal((legacyPdfText.match(/Not Recorded/g) || []).length, 2);

      // 6. Cross-institution access rejected
      authState.institutionId = INST_BETA;
      const crossInstRes = await receiptsRoute.GET(
        new NextRequest(
          `http://localhost/api/admin/fees/receipts?html=1&receiptNumber=${encodeURIComponent(
            receiptNumber
          )}`
        )
      );
      assert.equal(crossInstRes.status, 404);

      // 7. Unauthorized user cannot generate receipts
      authState.institutionId = INST_ALPHA;
      authState.permissions = [PERMISSIONS.FEES_READ];
      const unauthorizedCreate = await collectionRoute.POST(
        new NextRequest("http://localhost/api/admin/fees/collection", {
          method: "POST",
          body: JSON.stringify({
            invoiceId: INVOICE_ALPHA,
            studentId: STUDENT_ALPHA,
            amount: 100,
            paymentMethod: "CASH",
            confirmed: true,
            idempotencyKey: "12345678-aaaa-4111-8111-111111111111",
          }),
        })
      );
      assert.equal(unauthorizedCreate.status, 403);
    }
  );
});
