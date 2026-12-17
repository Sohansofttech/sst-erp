import { NextResponse } from "next/server";
import { prisma } from "@/lib/super-admin/prisma";
import { requireSuperAdmin } from "@/lib/super-admin/require-super-admin";
import { buildBillingPdf } from "@/lib/super-admin/billing-pdf";
import { isSuccessfulPayment } from "@/lib/subscriptions/billing-documents";
import { z } from "zod";
import { getHistoricalInstitutionName } from "@/lib/billing/institution-snapshot";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  await requireSuperAdmin();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return NextResponse.json({ error: "Payment not found." }, { status: 404 });
  const payment = await prisma.payment.findUnique({
    where: { id },
    include: { invoice: { include: { institution: true } } },
  });
  if (!payment) return NextResponse.json({ error: "Payment not found." }, { status: 404 });
  if (!isSuccessfulPayment(payment.status)) {
    return NextResponse.json({ error: "A receipt is available only for a successful payment." }, { status: 409 });
  }
  const institutionName = getHistoricalInstitutionName(payment.invoice.institution, payment.invoice.institutionSnapshot);

  const money = (amount: unknown) => new Intl.NumberFormat("en-IN", {
    style: "currency", currency: payment.currency, maximumFractionDigits: 2,
  }).format(Number(amount));
  const bytes = await buildBillingPdf("Payment Receipt", payment.invoice.invoiceNumber, [
    { label: "Institution", value: institutionName },
    { label: "Invoice reference", value: payment.invoice.invoiceNumber },
    { label: "Payment amount", value: money(payment.amount) },
    { label: "Payment status", value: payment.status },
    { label: "Payment date", value: payment.paidAt?.toLocaleString("en-IN") ?? "Not recorded" },
    { label: "Transaction reference", value: payment.providerReference ?? "Not recorded" },
    { label: "Payment provider", value: payment.provider ?? "Not recorded" },
  ]);
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="receipt-${safeFilename(payment.invoice.invoiceNumber)}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}

function safeFilename(value: string) {
  return value.replace(/[^A-Za-z0-9_-]/g, "-").slice(0, 80);
}
