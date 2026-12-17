import { NextResponse } from "next/server";
import { prisma } from "@/lib/super-admin/prisma";
import { requireSuperAdmin } from "@/lib/super-admin/require-super-admin";
import { buildBillingPdf } from "@/lib/super-admin/billing-pdf";
import { z } from "zod";
import {
  getHistoricalInstitutionName,
  hasInvoiceSnapshotColumn,
} from "@/lib/billing/institution-snapshot";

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
      subscription: { select: { plan: { select: { name: true } } } },
    },
  });
  if (!invoice) return NextResponse.json({ error: "Invoice not found." }, { status: 404 });
  const institutionName = getHistoricalInstitutionName(
    invoice.institution,
    "institutionSnapshot" in invoice ? invoice.institutionSnapshot : null,
  );

  const money = (amount: unknown) => new Intl.NumberFormat("en-IN", {
    style: "currency", currency: invoice.currency, maximumFractionDigits: 2,
  }).format(Number(amount));
  const bytes = await buildBillingPdf("Invoice", invoice.invoiceNumber, [
    { label: "Invoice number", value: invoice.invoiceNumber },
    { label: "Institution", value: institutionName },
    { label: "Billing email", value: invoice.institution?.email ?? "No billing email on file" },
    { label: "Institution address", value: [invoice.institution?.address, invoice.institution?.city, invoice.institution?.state, invoice.institution?.postalCode, invoice.institution?.country].filter(Boolean).join(", ") || "No address on file" },
    { label: "Issue date", value: invoice.issuedAt?.toLocaleDateString("en-IN") ?? "Not issued" },
    { label: "Due date", value: invoice.dueAt?.toLocaleDateString("en-IN") ?? "Not specified" },
    { label: "Plan", value: invoice.subscription?.plan.name ?? "Not linked" },
    { label: "Description", value: invoice.description ?? "Platform subscription charges" },
    { label: "Subtotal", value: money(invoice.subtotal) },
    { label: "Tax", value: money(invoice.tax) },
    { label: "Total", value: money(invoice.total) },
    { label: "Status", value: invoice.status },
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
