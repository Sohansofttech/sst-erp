import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { buildBillingPdf } from "../lib/super-admin/billing-pdf";
import { isSuccessfulPayment } from "../lib/subscriptions/billing-documents";

const realRequire = createRequire(__filename);

function loadRoute(path: string, stubs: Record<string, unknown>) {
  const compiled = ts.transpileModule(readFileSync(resolve(process.cwd(), path), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const exports: Record<string, (...args: never[]) => Promise<unknown>> = {};
  runInNewContext(compiled, {
    exports,
    require: (name: string) => name in stubs ? stubs[name] : realRequire(name),
    Response,
    Buffer,
  });
  return exports;
}

test("invoice and receipt PDFs are valid A4 PDF documents", async () => {
  for (const title of ["Invoice", "Payment Receipt"]) {
    const pdf = await buildBillingPdf(title, "INV-TEST-001", [
      { label: "Institution", value: "SST Test Institution" },
      { label: "Status", value: title === "Invoice" ? "ISSUED" : "SUCCEEDED" },
      { label: "Amount received", value: "₹1,000.00" },
    ]);
    const text = pdf.toString("latin1");
    assert.ok(text.startsWith("%PDF-"));
    assert.match(text, /\/Type \/Page/);
    assert.match(text, /\/MediaBox \[0 0 595\.28 841\.89\]/);
  }
});

test("receipt generation is eligible only for persisted successful payments", () => {
  assert.equal(isSuccessfulPayment("SUCCEEDED"), true);
  for (const status of ["PENDING", "FAILED", "REFUNDED", "AUTHORIZED", "UNKNOWN"]) {
    assert.equal(isSuccessfulPayment(status), false, `${status} must not create a receipt`);
  }
});

test("Super Admin receipt route rejects pending payments and generates only settled receipts", async () => {
  let status = "PENDING";
  let authorizationChecks = 0;
  let pdfCalls = 0;
  const route = loadRoute("app/api/super-admin/payments/[id]/receipt/pdf/route.ts", {
    "next/server": { NextResponse: { json: (body: unknown, init: { status: number }) => ({ body, status: init.status }) } },
    "@/lib/super-admin/prisma": { prisma: { payment: { findUnique: async () => ({ id: "00000000-0000-4000-8000-000000000001", status, amount: 100, currency: "INR", paidAt: null, providerReference: "pay_ref", provider: "Razorpay", invoiceId: "invoice-1", invoice: { invoiceNumber: "INV-1", institution: { name: "Example Institution" }, subscription: null } }) } } },
    "@/lib/super-admin/require-super-admin": { requireSuperAdmin: async () => { authorizationChecks += 1; } },
    "@/lib/super-admin/billing-pdf": { buildBillingPdf: async (_title: string, _ref: string, fields: Array<{ label: string; value: string }>) => { pdfCalls += 1; assert.ok(fields.some((field) => field.label === "Transaction reference" && field.value === "pay_ref")); return Buffer.from("%PDF-receipt"); } },
    "@/lib/subscriptions/billing-documents": { isSuccessfulPayment },
  });
  const context = { params: Promise.resolve({ id: "00000000-0000-4000-8000-000000000001" }) };
  const pending = await route.GET({} as never, context as never) as { status: number; body: { error: string } };
  assert.equal(pending.status, 409);
  assert.match(pending.body.error, /successful payment/i);
  assert.equal(pdfCalls, 0);

  status = "SUCCEEDED";
  const receipt = await route.GET({} as never, context as never) as Response;
  assert.equal(receipt.status, 200);
  assert.equal(receipt.headers.get("content-type"), "application/pdf");
  assert.match(receipt.headers.get("content-disposition") ?? "", /filename="RCPT-00000000-0000-4000-8000-000000000001\.pdf"/);
  assert.equal(pdfCalls, 1);
  assert.equal(authorizationChecks, 2);
});

test("Super Admin invoice PDF uses persisted institution, plan, invoice and due-date data", async () => {
  let authorizationChecks = 0;
  const captured: Array<{ label: string; value: string }> = [];
  let fetchedInvoiceId = "";
  const route = loadRoute("app/api/super-admin/invoices/[id]/pdf/route.ts", {
    "next/server": { NextResponse: { json: (body: unknown, init: { status: number }) => ({ body, status: init.status }) } },
    "@/lib/super-admin/prisma": { prisma: { invoice: { findUnique: async ({ where }: { where: { id: string } }) => { fetchedInvoiceId = where.id; return ({ id: where.id, invoiceNumber: "INV-2", currency: "INR", subtotal: 90, tax: 10, total: 100, status: "ISSUED", issuedAt: new Date("2026-12-01T00:00:00.000Z"), dueAt: new Date("2026-12-15T00:00:00.000Z"), description: "Persisted subscription", institution: { name: "Example Institution", email: "billing@example.test", address: "12 Main Road", city: "Pune", state: "Maharashtra", postalCode: "411001", country: "India" }, subscription: { startsAt: new Date("2026-12-01T00:00:00.000Z"), endsAt: new Date("2027-11-30T00:00:00.000Z"), plan: { name: "Standard" } }, payments: [] }); } } } },
    "@/lib/super-admin/require-super-admin": { requireSuperAdmin: async () => { authorizationChecks += 1; } },
    "@/lib/super-admin/billing-pdf": { buildBillingPdf: async (_title: string, _ref: string, fields: Array<{ label: string; value: string }>) => { captured.push(...fields); return Buffer.from("%PDF-invoice"); } },
  });
  const invoiceId = "00000000-0000-4000-8000-000000000002";
  const response = await route.GET({} as never, { params: Promise.resolve({ id: invoiceId }) } as never) as Response;
  assert.equal(response.status, 200);
  assert.equal(fetchedInvoiceId, invoiceId);
  assert.equal(response.headers.get("content-type"), "application/pdf");
  assert.match(response.headers.get("content-disposition") ?? "", /invoice-INV-2\.pdf/);
  assert.equal(captured.find((field) => field.label === "Invoice number")?.value, "INV-2");
  assert.equal(captured.find((field) => field.label === "Issue date")?.value, "1/12/2026");
  assert.equal(captured.find((field) => field.label === "Plan")?.value, "Standard");
  assert.equal(captured.find((field) => field.label === "Tax")?.value, "₹10.00");
  assert.equal(captured.find((field) => field.label === "Invoice status")?.value, "ISSUED");
  assert.equal(captured.find((field) => field.label === "Due date")?.value, "15/12/2026");
  assert.equal(captured.find((field) => field.label === "Institution address")?.value, "12 Main Road, Pune, Maharashtra, 411001, India");
  assert.equal(authorizationChecks, 1);
});

test("invoice PDF dynamic params return 404 for invalid or missing IDs and authorize before lookup", async () => {
  let lookups = 0;
  const invoiceExists = false;
  const route = loadRoute("app/api/super-admin/invoices/[id]/pdf/route.ts", {
    "next/server": { NextResponse: { json: (body: unknown, init: { status: number }) => ({ body, status: init.status }) } },
    "@/lib/super-admin/prisma": { prisma: { invoice: { findUnique: async () => { lookups += 1; return invoiceExists ? { id: "00000000-0000-4000-8000-000000000003" } : null; } } } },
    "@/lib/super-admin/require-super-admin": { requireSuperAdmin: async () => undefined },
    "@/lib/super-admin/billing-pdf": { buildBillingPdf: async () => Buffer.from("%PDF-invoice") },
  });
  const invalid = await route.GET({} as never, { params: Promise.resolve({ id: "not-an-uuid" }) } as never) as { status: number };
  assert.equal(invalid.status, 404);
  assert.equal(lookups, 0);
  const missing = await route.GET({} as never, { params: Promise.resolve({ id: "00000000-0000-4000-8000-000000000003" }) } as never) as { status: number };
  assert.equal(missing.status, 404);
  assert.equal(lookups, 1);

  let unauthorizedLookups = 0;
  const unauthorizedRoute = loadRoute("app/api/super-admin/invoices/[id]/pdf/route.ts", {
    "next/server": { NextResponse: { json: (body: unknown, init: { status: number }) => ({ body, status: init.status }) } },
    "@/lib/super-admin/prisma": { prisma: { invoice: { findUnique: async () => { unauthorizedLookups += 1; return null; } } } },
    "@/lib/super-admin/require-super-admin": { requireSuperAdmin: async () => { throw new Error("Super Admin access is required"); } },
    "@/lib/super-admin/billing-pdf": { buildBillingPdf: async () => Buffer.from("%PDF-invoice") },
  });
  const unauthorized = await unauthorizedRoute.GET({} as never, { params: Promise.resolve({ id: "00000000-0000-4000-8000-000000000003" }) } as never) as { status: number; body: { error: string } };
  assert.equal(unauthorized.status, 403);
  assert.match(unauthorized.body.error, /Super Admin access is required/);
  assert.equal(unauthorizedLookups, 0);

  const unauthenticatedRoute = loadRoute("app/api/super-admin/invoices/[id]/pdf/route.ts", {
    "next/server": { NextResponse: { json: (body: unknown, init: { status: number }) => ({ body, status: init.status }) } },
    "@/lib/super-admin/prisma": { prisma: { invoice: { findUnique: async () => { unauthorizedLookups += 1; return null; } } } },
    "@/lib/super-admin/require-super-admin": { requireSuperAdmin: async () => { throw Object.assign(new Error("Redirect"), { digest: "NEXT_REDIRECT;push;/super-admin/login;307;" }); } },
    "@/lib/super-admin/billing-pdf": { buildBillingPdf: async () => Buffer.from("%PDF-invoice") },
  });
  const unauthenticated = await unauthenticatedRoute.GET({} as never, { params: Promise.resolve({ id: "00000000-0000-4000-8000-000000000003" }) } as never) as { status: number };
  assert.equal(unauthenticated.status, 401);
  assert.equal(unauthorizedLookups, 0);
});

test("PDF handlers use the default Node runtime required by Cache Components", () => {
  const config = readFileSync(resolve(process.cwd(), "next.config.ts"), "utf8");
  const invoiceRoute = readFileSync(resolve(process.cwd(), "app/api/super-admin/invoices/[id]/pdf/route.ts"), "utf8");
  const receiptRoute = readFileSync(resolve(process.cwd(), "app/api/super-admin/payments/[id]/receipt/pdf/route.ts"), "utf8");
  assert.match(config, /cacheComponents:\s*true/);
  assert.match(invoiceRoute, /buildBillingPdf/);
  assert.match(receiptRoute, /buildBillingPdf/);
  assert.doesNotMatch(invoiceRoute, /export const runtime\s*=/);
  assert.doesNotMatch(receiptRoute, /export const runtime\s*=/);
});

test("invoice View / Print navigates in the same tab and prints the scoped invoice", () => {
  const invoiceList = readFileSync(resolve(process.cwd(), "app/subscriptions/invoices/page.tsx"), "utf8");
  const actions = readFileSync(resolve(process.cwd(), "components/subscriptions/InvoiceDocumentActions.tsx"), "utf8");
  const printPage = readFileSync(resolve(process.cwd(), "app/subscriptions/invoices/[id]/page.tsx"), "utf8");
  const printButton = readFileSync(resolve(process.cwd(), "app/subscriptions/invoices/[id]/print-document-button.tsx"), "utf8");
  assert.match(invoiceList, /<InvoiceDocumentActions disabled=\{!documentsAvailable\} invoiceId=\{invoice\.id\} \/>/);
  assert.doesNotMatch(actions, /Download PDF|api\/super-admin\/invoices/);
  assert.match(actions, /href=\{`\/subscriptions\/invoices\/\$\{encodeURIComponent\(invoiceId\)\}`\}/);
  assert.doesNotMatch(actions, /target\s*=\s*["']_blank["']/);
  assert.doesNotMatch(actions, /window\.open\s*\(/);
  assert.match(printPage, /\/api\/super-admin\/invoices\/\$\{invoice\.id\}\/pdf/);
  assert.match(printPage, /scope\.role === "INSTITUTION_ADMIN" \? \{ institutionId: scope\.institutionId \}/);
  assert.match(printPage, /href="\/subscriptions\/invoices"/);
  assert.match(printPage, /<dt>Issue date<\/dt>/);
  assert.match(printPage, /<th>Tax<\/th>/);
  assert.match(printPage, /Payment history/);
  assert.match(printButton, /window\.print\(\)/);
  const css = readFileSync(resolve(process.cwd(), "app/subscriptions/subscriptions.css"), "utf8");
  assert.match(css, /\.sc-document-actions a \{[^}]*text-decoration:none/);
  assert.match(css, /\.sc-document-controls \.sc-document-actions > \.sc-button/);
});

test("invoice and receipt pages provide A4 print styling and hide portal navigation", () => {
  const subscriptionCss = readFileSync(resolve(process.cwd(), "app/subscriptions/subscriptions.css"), "utf8");
  const superAdminCss = readFileSync(resolve(process.cwd(), "app/super-admin/super-admin.css"), "utf8");
  assert.match(subscriptionCss, /@page sc-billing-document\s*\{\s*size:\s*A4/);
  assert.match(subscriptionCss, /\.sc-shell:has\(\.sc-document-page\) \.sc-sidebar/);
  assert.match(superAdminCss, /@page sa-billing-document\s*\{\s*size:A4/);
  assert.match(superAdminCss, /\.super-admin:has\(\.sa-invoice-page\) \.sa-sidebar/);
});
