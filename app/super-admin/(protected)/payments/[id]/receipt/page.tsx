import { notFound } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { connection } from "next/server";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/super-admin/prisma";
import { requireSuperAdmin } from "@/lib/super-admin/require-super-admin";
import { scheduleSuperAdminPageTiming, startSuperAdminTimer } from "@/lib/super-admin/performance";
import { PrintButton } from "@/components/super-admin/print-button";
import { isSuccessfulPayment } from "@/lib/subscriptions/billing-documents";
import { z } from "zod";
import { getHistoricalInstitutionName, hasInvoiceSnapshotColumn } from "@/lib/billing/institution-snapshot";
import { formatBillingAmount, formatBillingPeriod } from "@/lib/billing/formatting";

export const instant = false;

export default async function ReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  scheduleSuperAdminPageTiming(randomUUID(), "payment_receipt", startSuperAdminTimer());
  await requireSuperAdmin();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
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
  if (!payment || !isSuccessfulPayment(payment.status)) notFound();
  const institutionName = getHistoricalInstitutionName(
    payment.invoice.institution,
    "institutionSnapshot" in payment.invoice ? payment.invoice.institutionSnapshot : null,
  );
  const receiptIdentifier = `RCPT-${payment.id.toUpperCase()}`;
  const money = (amount: unknown) => formatBillingAmount(amount, payment.currency);

  return <main className="sa-invoice-page">
    <div className="sa-invoice-controls">
      <Link href={`/super-admin/invoices/${payment.invoiceId}`} className="sa-small-link">Back to invoice</Link>
      <div className="sa-document-actions">
        <a className="sa-button sa-button-secondary" href={`/api/super-admin/payments/${payment.id}/receipt/pdf`}>Download PDF</a>
        <PrintButton label="Print receipt" />
      </div>
    </div>
      <article className="sa-invoice-document sa-billing-document">
      <header className="sa-billing-document-header">
        <div className="sa-billing-brand"><Image src="/sohan_logo.png" alt="Sohan Soft Tech logo" width={48} height={48} /><div><strong>SOHAN SOFT TECH</strong><span>https://ssterp.in</span></div></div>
        <div className="sa-billing-document-title"><h1>Payment receipt</h1><span className="sa-status-badge sa-status-succeeded">PAYMENT CONFIRMED</span></div>
      </header>
      <section className="sa-invoice-grid">
        <div><span>Receipt identifier</span><strong>{receiptIdentifier}</strong></div>
        <div><span>Institution</span><strong>{institutionName}</strong></div>
        <div><span>Invoice reference</span><strong>{payment.invoice.invoiceNumber}</strong></div>
        <div><span>Billing email</span><strong>{payment.invoice.institution?.email ?? "No billing email on file"}</strong></div>
        <div className="sa-invoice-address"><span>Institution address</span><strong>{[payment.invoice.institution?.address, payment.invoice.institution?.city, payment.invoice.institution?.state, payment.invoice.institution?.postalCode, payment.invoice.institution?.country].filter(Boolean).join(", ") || "No address on file"}</strong></div>
        <div><span>Subscription plan</span><strong>{payment.invoice.subscription?.plan.name ?? "Not linked"}</strong></div>
        <div><span>Billing period</span><strong>{formatBillingPeriod(payment.invoice.subscription?.startsAt, payment.invoice.subscription?.endsAt)}</strong></div>
        <div className="sa-invoice-address"><span>Payment description</span><strong>{payment.invoice.description ?? "Platform subscription payment"}</strong></div>
        <div><span>Payment date</span><strong>{payment.paidAt?.toLocaleString("en-IN") ?? "Not recorded"}</strong></div>
        <div><span>Payment method</span><strong>{payment.provider ?? "Not recorded"}</strong></div>
        {payment.providerReference && <div><span>Transaction reference</span><strong>{payment.providerReference}</strong></div>}
      </section>
      <section className="sa-receipt-total"><span>Amount received</span><strong>{money(payment.amount)}</strong><small>Payment status: {payment.status}</small></section>
      <p className="sa-document-note">This receipt confirms a successful payment record persisted in SST ERP. The transaction reference is shown only when it exists in the billing record.</p>
    </article>
  </main>;
}
