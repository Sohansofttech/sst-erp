import { NextResponse } from "next/server";
import { prisma } from "@/lib/super-admin/prisma";
import { requireSuperAdmin } from "@/lib/super-admin/require-super-admin";
import { buildBillingPdf } from "@/lib/super-admin/billing-pdf";
import { isSuccessfulPayment } from "@/lib/subscriptions/billing-documents";
import { getHistoricalInstitutionName, hasInvoiceSnapshotColumn } from "@/lib/billing/institution-snapshot";
import { formatBillingAmount, formatBillingPeriod } from "@/lib/billing/formatting";
import { z } from "zod";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  await requireSuperAdmin();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return NextResponse.json({ error: "Payment not found." }, { status: 404 });
  const includeSnapshot = await hasInvoiceSnapshotColumn(prisma);
  const payment = await prisma.payment.findUnique({
    where: { id },
    select: {
      id: true,
      invoiceId: true,
      amount: true,
      currency: true,
      status: true,
      provider: true,
      providerReference: true,
      paidAt: true,
      invoice: {
        select: {
          id: true,
          invoiceNumber: true,
          description: true,
          institutionId: true,
          ...(includeSnapshot ? { institutionSnapshot: true } : {}),
          institution: {
            select: { name: true, email: true, address: true, city: true, state: true, postalCode: true, country: true },
          },
          subscription: { select: { startsAt: true, endsAt: true, plan: { select: { name: true } } } },
        },
      },
    },
  });
  if (!payment) return NextResponse.json({ error: "Payment not found." }, { status: 404 });
  if (!isSuccessfulPayment(payment.status)) {
    return NextResponse.json({ error: "A receipt is available only for a successful payment." }, { status: 409 });
  }
  const institutionName = getHistoricalInstitutionName(
    payment.invoice.institution,
    "institutionSnapshot" in payment.invoice ? payment.invoice.institutionSnapshot : null,
  );

  const receiptIdentifier = `RCPT-${payment.id.toUpperCase()}`;
  const bytes = await buildBillingPdf("Payment Receipt", receiptIdentifier, [
    { label: "Receipt identifier", value: receiptIdentifier },
    { label: "Payment status", value: payment.status },
    { label: "Institution", value: institutionName },
    { label: "Invoice reference", value: payment.invoice.invoiceNumber },
    { label: "Billing email", value: payment.invoice.institution?.email ?? "No billing email on file" },
    { label: "Institution address", value: [payment.invoice.institution?.address, payment.invoice.institution?.city, payment.invoice.institution?.state, payment.invoice.institution?.postalCode, payment.invoice.institution?.country].filter(Boolean).join(", ") || "No address on file" },
    { label: "Plan", value: payment.invoice.subscription?.plan.name ?? "Not linked" },
    { label: "Description", value: payment.invoice.description ?? "Platform subscription payment" },
    { label: "Billing period", value: formatBillingPeriod(payment.invoice.subscription?.startsAt, payment.invoice.subscription?.endsAt) },
    { label: "Payment date", value: payment.paidAt?.toLocaleString("en-IN") ?? "Not recorded" },
    { label: "Payment method", value: payment.provider ?? "Not recorded" },
    { label: "Transaction reference", value: payment.providerReference ?? "Not recorded" },
    { label: "Amount received", value: formatBillingAmount(payment.amount, payment.currency) },
  ]);
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${safeFilename(receiptIdentifier)}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}

function safeFilename(value: string) {
  return value.replace(/[^A-Za-z0-9_-]/g, "-").slice(0, 80);
}
