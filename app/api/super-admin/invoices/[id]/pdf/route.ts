import { NextResponse } from "next/server";
import { prisma } from "@/lib/super-admin/prisma";
import { requireSuperAdmin } from "@/lib/super-admin/require-super-admin";
import { buildBillingPdf } from "@/lib/super-admin/billing-pdf";
import { z } from "zod";
import {
  getHistoricalInstitutionName,
  hasInvoiceSnapshotColumn,
} from "@/lib/billing/institution-snapshot";
import { formatBillingAmount, formatBillingPeriod } from "@/lib/billing/formatting";
import { isSuccessfulPayment } from "@/lib/subscriptions/billing-documents";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireSuperAdmin();
  } catch (error) {
    const digest = error && typeof error === "object" && "digest" in error ? error.digest : undefined;
    const message = error && typeof error === "object" && "message" in error ? error.message : undefined;
    if (typeof digest === "string" && digest.startsWith("NEXT_REDIRECT")) {
      return NextResponse.json({ error: "Authentication is required to download invoices." }, { status: 401 });
    }
    if (typeof message === "string" && message.startsWith("Super Admin access is required")) {
      return NextResponse.json({ error: "Super Admin access is required to download invoices." }, { status: 403 });
    }
    throw error;
  }
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return NextResponse.json({ error: "Invoice not found." }, { status: 404 });
  const includeSnapshot = await hasInvoiceSnapshotColumn(prisma);
  const invoice = await prisma.invoice.findUnique({
    where: { id },
    select: {
      id: true,
      invoiceNumber: true,
      description: true,
      currency: true,
      subtotal: true,
      tax: true,
      total: true,
      status: true,
      issuedAt: true,
      dueAt: true,
      institutionId: true,
      ...(includeSnapshot ? { institutionSnapshot: true } : {}),
      institution: {
        select: { name: true, email: true, address: true, city: true, state: true, postalCode: true, country: true },
      },
      subscription: { select: { startsAt: true, endsAt: true, plan: { select: { name: true } } } },
      payments: {
        where: { status: "SUCCEEDED" },
        orderBy: [{ paidAt: "desc" }, { createdAt: "desc" }],
        take: 1,
        select: { status: true, paidAt: true, provider: true, providerReference: true },
      },
    },
  });
  if (!invoice) return NextResponse.json({ error: "Invoice not found." }, { status: 404 });
  const institutionName = getHistoricalInstitutionName(
    invoice.institution,
    "institutionSnapshot" in invoice ? invoice.institutionSnapshot : null,
  );

  const successfulPayment = invoice.payments.find((payment) => isSuccessfulPayment(payment.status));
  const bytes = await buildBillingPdf("Invoice", invoice.invoiceNumber, [
    { label: "Invoice number", value: invoice.invoiceNumber },
    { label: "Institution", value: institutionName },
    { label: "Billing email", value: invoice.institution?.email ?? "No billing email on file" },
    { label: "Institution address", value: [invoice.institution?.address, invoice.institution?.city, invoice.institution?.state, invoice.institution?.postalCode, invoice.institution?.country].filter(Boolean).join(", ") || "No address on file" },
    { label: "Issue date", value: invoice.issuedAt?.toLocaleDateString("en-IN") ?? "Not issued" },
    { label: "Due date", value: invoice.dueAt?.toLocaleDateString("en-IN") ?? "Not specified" },
    { label: "Plan", value: invoice.subscription?.plan.name ?? "Not linked" },
    { label: "Billing period", value: formatBillingPeriod(invoice.subscription?.startsAt, invoice.subscription?.endsAt) },
    { label: "Description", value: invoice.description ?? "Platform subscription charges" },
    { label: "Invoice status", value: invoice.status },
    ...(successfulPayment ? [
      { label: "Payment status", value: successfulPayment.status },
      { label: "Payment date", value: successfulPayment.paidAt?.toLocaleString("en-IN") ?? "Not recorded" },
      { label: "Payment method", value: successfulPayment.provider ?? "Not recorded" },
      { label: "Payment reference", value: successfulPayment.providerReference ?? "Not recorded" },
    ] : []),
    { label: "Subtotal", value: formatBillingAmount(invoice.subtotal, invoice.currency) },
    { label: "Tax", value: formatBillingAmount(invoice.tax, invoice.currency) },
    { label: "Total", value: formatBillingAmount(invoice.total, invoice.currency) },
  ]);
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="invoice-${safeFilename(invoice.invoiceNumber)}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}

function safeFilename(value: string) {
  return value.replace(/[^A-Za-z0-9_-]/g, "-").slice(0, 80);
}
