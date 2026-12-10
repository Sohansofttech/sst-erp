import assert from "node:assert/strict";
import Module from "node:module";
import { test } from "node:test";

function withModuleStubs<T>(
  stubs: Record<string, unknown>,
  run: () => Promise<T>
): Promise<T> {
  const originalLoad = Reflect.get(Module, "_load");
  Reflect.set(Module, "_load", function (this: unknown, request: string, ...args: unknown[]) {
    if (request === "server-only") return {};
    if (Object.prototype.hasOwnProperty.call(stubs, request)) {
      return { __esModule: true, default: stubs[request], ...((stubs[request] as object) || {}) };
    }
    if (request === "@/lib/db" || request === "../db") {
      return { __esModule: true, default: stubs["@/lib/db"] };
    }
    return Reflect.apply(originalLoad, this, [request, ...args]);
  });
  return run().finally(() => Reflect.set(Module, "_load", originalLoad));
}

test("amountInWords converts rupee amounts using the Indian numbering system", async () => {
  const { amountInWords } = await import("../lib/fees/amount-in-words");
  assert.equal(amountInWords(0), "Rupees Zero Only");
  assert.equal(amountInWords(2500), "Rupees Two Thousand Five Hundred Only");
  assert.equal(
    amountInWords(125430.5),
    "Rupees One Lakh Twenty Five Thousand Four Hundred Thirty and Fifty Paise Only"
  );
});

test("receipt numbering formats institution-scoped sequence numbers and period keys", async () => {
  await withModuleStubs({ "@/lib/db": {} }, async () => {
    const { formatReceiptNumber, resolveReceiptPeriodKey } = await import(
      "../lib/services/fee-receipt.service"
    );
    const issuedAt = new Date("2026-12-09T10:00:00.000Z");
    const config = {
      receiptPrefix: "REC",
      includeAcademicYearInNumber: true,
      sequencePadding: 6,
      resetPerAcademicPeriod: false,
      defaultCopyMode: "DUAL" as const,
    };
    assert.equal(resolveReceiptPeriodKey(config, issuedAt), "GLOBAL");
    assert.equal(
      formatReceiptNumber(config, "GLOBAL", 42, issuedAt),
      "REC-2026-27-000042"
    );

    const resetConfig = {
      ...config,
      resetPerAcademicPeriod: true,
    };
    const periodKey = resolveReceiptPeriodKey(resetConfig, issuedAt);
    assert.equal(periodKey, "AY:2026-27");
    assert.equal(
      formatReceiptNumber(resetConfig, periodKey, 7, issuedAt),
      "REC-2026-27-000007"
    );

    assert.equal(
      formatReceiptNumber(
        { ...config, includeAcademicYearInNumber: false, sequencePadding: 4 },
        "GLOBAL",
        3,
        issuedAt
      ),
      "REC-0003"
    );
  });
});

test("allocateReceiptNumber locks the sequence row and returns a deterministic number", async () => {
  await withModuleStubs({ "@/lib/db": {} }, async () => {
    const { resetFeeSchemaCapabilitiesForTests } = await import(
      "../lib/fees/schema-capabilities"
    );
    resetFeeSchemaCapabilitiesForTests();
    const feeReceiptService = await import("../lib/services/fee-receipt.service");
    let nextSequence = 12;
    const queries: string[] = [];
    const tx = {
      $executeRaw: async (strings: TemplateStringsArray) => {
        const sql = strings.join("?");
        queries.push(sql.replace(/\s+/g, " ").trim());
        if (sql.includes("UPDATE")) nextSequence += 1;
        return 1;
      },
      $queryRaw: async (strings: TemplateStringsArray) => {
        const sql = strings.join("?").replace(/\s+/g, " ").trim();
        queries.push(sql);
        if (sql.includes("information_schema.columns")) return [];
        if (sql.includes("information_schema.tables")) {
          return [
            { table_name: "fee_receipt_configs" },
            { table_name: "fee_receipt_sequences" },
            { table_name: "fee_signature_assets" },
          ];
        }
        return [{ nextSequence }];
      },
    };

    const allocated = await feeReceiptService.allocateReceiptNumber(
      tx,
      "inst-1",
      new Date("2026-12-09T10:00:00.000Z"),
      {
        ...feeReceiptService.DEFAULT_RECEIPT_CONFIG,
        id: null,
        institutionId: "inst-1",
      }
    );

    assert.equal(allocated.source, "sequence");
    assert.equal(allocated.sequence, 12);
    assert.equal(allocated.receiptNumber, "REC-2026-27-000012");
    assert.equal(nextSequence, 13);
    assert.ok(queries.some((sql) => sql.includes("FOR UPDATE")));
  });
});

test("issueReceiptForPayment is idempotent per payment and falls back to legacy numbering", async () => {
  await withModuleStubs({ "@/lib/db": {} }, async () => {
    const { resetFeeSchemaCapabilitiesForTests } = await import(
      "../lib/fees/schema-capabilities"
    );
    resetFeeSchemaCapabilitiesForTests();
    const { issueReceiptForPayment } = await import("../lib/services/fee-receipt.service");

    const existing = { id: "receipt-existing", feePaymentId: "pay-1" };
    const existingTx = {
      feeReceipt: {
        findUnique: async () => existing,
        create: async () => {
          throw new Error("should not create a duplicate receipt");
        },
      },
      feeReceiptConfig: {
        upsert: async () => null,
      },
    };
    assert.equal(
      await issueReceiptForPayment(existingTx, {
        institutionId: "inst-1",
        feePaymentId: "pay-1",
        amountPaid: 100,
        paymentMode: "CASH",
      }),
      existing
    );

    const created: Array<Record<string, unknown>> = [];
    const tx = {
      feeReceipt: {
        findUnique: async () => null,
        create: async ({ data }: { data: Record<string, unknown> }) => {
          created.push(data);
          return data;
        },
      },
      feeReceiptConfig: {
        upsert: async () => null,
      },
    };
    await issueReceiptForPayment(tx, {
      institutionId: "inst-1",
      feePaymentId: "pay-2",
      amountPaid: 2500,
      paymentMode: "CASH",
      generatedByName: "Accountant",
    });

    assert.equal(created.length, 1);
    assert.match(String(created[0].receiptNumber), /^REC-\d{4}-[A-F0-9]{12}$/);
    assert.equal(created[0].amountInWords, "Rupees Two Thousand Five Hundred Only");
    assert.equal(
      created[0].pdfUrl,
      "/api/student/fees/receipt?paymentId=pay-2&format=pdf"
    );
  });
});

test("renderFeeReceiptHtml renders configured template values and escapes user text", async () => {
  await withModuleStubs(
    {
      "@/lib/db": {},
      "@/lib/services/institution-branding.service": {
        resolveInstitutionBranding: async () => ({ displayName: null, logoUrl: null }),
      },
    },
    async () => {
      const { renderFeeReceiptHtml } = await import("../lib/services/fee-receipt-pdf.service");
      const config = {
        ...(await import("../lib/services/fee-receipt.service")).DEFAULT_RECEIPT_CONFIG,
        id: null,
        institutionId: "inst-1",
        defaultCopyMode: "SINGLE" as const,
        singleCopyTopLabel: "OFFICE COPY",
        signatoryLabel: "Principal",
      };
      const model = {
        institution: {
          id: "inst-1",
          name: "Apex <School>",
          code: "APX",
          addressLines: ["1 Main Road"],
          city: "Pune",
          state: "MH",
          country: "India",
          phone: "12345",
          email: "office@example.com",
          website: null,
          logoUrl: null,
          logoBuffer: null,
        },
        student: {
          id: "stu-1",
          fullName: "Asha Rao",
          admissionNumber: "ADM-1",
          rollNumber: "R-1",
          studentUniqueId: "STU-1",
          className: "Grade 5",
          sectionName: "A",
          courseName: "Primary",
          academicYearName: "2026-27",
          guardianName: "Ravi Rao",
          guardianPhone: "99999",
          guardianRelationship: "FATHER",
        },
        invoice: {
          invoiceNumber: "INV-1",
          title: "Tuition",
          items: [{ description: "Tuition", amount: 2500 }],
          totalAmount: 5000,
          paidAmount: 2500,
          outstandingAmount: 2500,
        },
        payment: {
          status: "SUCCESS",
          paymentMode: "CASH",
          transactionRef: "CASH-1",
          gatewayOrderId: null,
          paymentDate: new Date("2026-12-09T10:00:00.000Z"),
          verifiedAt: new Date("2026-12-09T10:00:00.000Z"),
          referenceBank: null,
          remarks: null,
        },
        receipt: {
          receiptNumber: "REC-2026-27-000012",
          issuedDate: new Date("2026-12-09T10:00:00.000Z"),
          amountPaid: 2500,
          paymentMode: "CASH",
          copyMode: "SINGLE" as const,
          amountInWords: "Rupees Two Thousand Five Hundred Only",
          generatedByName: "Accountant",
        },
        config,
        signatureBuffer: null,
      };

      const html = renderFeeReceiptHtml(model);
      assert.ok(html.includes("REC-2026-27-000012"));
      assert.ok(html.includes("Rupees Two Thousand Five Hundred Only"));
      assert.ok(html.includes("OFFICE COPY"));
      assert.ok(html.includes("Principal"));
      assert.ok(html.includes("Apex &lt;School&gt;"));
      assert.ok(!html.includes("CUT HERE"));
    }
  );
});
