import { notFound } from "next/navigation";
import Link from "next/link";
import { connection } from "next/server";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/super-admin/prisma";
import { requireSuperAdmin } from "@/lib/super-admin/require-super-admin";
import { scheduleSuperAdminPageTiming, startSuperAdminTimer } from "@/lib/super-admin/performance";
import { PrintButton } from "@/components/super-admin/print-button";
import { isSuccessfulPayment } from "@/lib/subscriptions/billing-documents";
import { z } from "zod";
import { getHistoricalInstitutionName } from "@/lib/billing/institution-snapshot";

export const instant = false;

export default async function ReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  scheduleSuperAdminPageTiming(randomUUID(), "payment_receipt", startSuperAdminTimer());
  await requireSuperAdmin();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const payment = await prisma.payment.findUnique({
    where: { id },
    include: { invoice: { include: { institution: true } } },
  });
  if (!payment || !isSuccessfulPayment(payment.status)) notFound();
  const institutionName = getHistoricalInstitutionName(payment.invoice.institution, payment.invoice.institutionSnapshot);
  const money = (amount: unknown) => new Intl.NumberFormat("en-IN", {
    style: "currency", currency: payment.currency, maximumFractionDigits: 2,
  }).format(Number(amount));

  return <main className="sa-invoice-page">
    <div className="sa-invoice-controls">
      <Link href={`/super-admin/invoices/${payment.invoiceId}`} className="sa-small-link">Back to invoice</Link>
      <div className="sa-document-actions">
        <a className="sa-button sa-button-secondary" href={`/api/super-admin/payments/${payment.id}/receipt/pdf`}>Download PDF</a>
        <PrintButton label="Print receipt" />
      </div>
    </div>
    <article className="sa-invoice-document sa-billing-document">
      <header><div><div className="sa-login-kicker">SST-ERP PLATFORM</div><h1>Payment receipt</h1><p>Verified payment record</p></div><span className="sa-status-badge sa-status-succeeded">{payment.status}</span></header>
      <section className="sa-invoice-grid">
        <div><span>Institution</span><strong>{institutionName}</strong></div>
        <div><span>Invoice reference</span><strong>{payment.invoice.invoiceNumber}</strong></div>
        <div><span>Amount paid</span><strong>{money(payment.amount)}</strong></div>
        <div><span>Payment date</span><strong>{payment.paidAt?.toLocaleString("en-IN") ?? "Not recorded"}</strong></div>
        <div><span>Transaction reference</span><strong>{payment.providerReference ?? "Not recorded"}</strong></div>
        <div><span>Payment provider</span><strong>{payment.provider ?? "Not recorded"}</strong></div>
      </section>
      <p className="sa-document-note">This receipt reflects a successful payment record. The transaction reference is shown only when it exists in the billing record.</p>
    </article>
  </main>;
}
