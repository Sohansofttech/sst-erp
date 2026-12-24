import { notFound } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { prisma } from "@/lib/super-admin/prisma";
import { requireSuperAdmin } from "@/lib/super-admin/require-super-admin";
import { PrintButton } from "@/components/super-admin/print-button";
import { connection } from "next/server";
import { randomUUID } from "node:crypto";
import { scheduleSuperAdminPageTiming, startSuperAdminTimer } from "@/lib/super-admin/performance";
import { z } from "zod";
import { formatBillingAmount, formatBillingPeriod } from "@/lib/billing/formatting";
import {
  getHistoricalInstitutionName,
  hasInvoiceSnapshotColumn,
} from "@/lib/billing/institution-snapshot";

export const instant = false;

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  scheduleSuperAdminPageTiming(randomUUID(), "invoice_detail", startSuperAdminTimer());
  await requireSuperAdmin();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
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
      paidAt: true,
      ...(includeSnapshot ? { institutionSnapshot: true } : {}),
      institution: {
        select: { name: true, email: true, address: true, city: true, state: true, postalCode: true, country: true },
      },
      subscription: { select: { startsAt: true, endsAt: true, plan: { select: { name: true } } } },
      payments: {
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          status: true,
          amount: true,
          currency: true,
          provider: true,
          providerReference: true,
          paidAt: true,
          createdAt: true,
        },
      },
    },
  });
  if (!invoice) notFound();
  const institutionName = getHistoricalInstitutionName(
    invoice.institution,
    "institutionSnapshot" in invoice ? invoice.institutionSnapshot : null,
  );
  const money = (amount: unknown, currency = invoice.currency) => formatBillingAmount(amount, currency);

  return <main className="sa-invoice-page">
    <div className="sa-invoice-controls">
      <Link href="/super-admin/billing" className="sa-small-link">Back to billing</Link>
      <div className="sa-document-actions">
        <a className="sa-button sa-button-secondary" href={`/api/super-admin/invoices/${invoice.id}/pdf`}>Download PDF</a>
        <PrintButton label="Print invoice" />
      </div>
    </div>
    <article className="sa-invoice-document sa-billing-document">
      <header className="sa-billing-document-header">
        <div className="sa-billing-brand"><Image src="/sohan_logo.png" alt="Sohan Soft Tech logo" width={48} height={48} /><div><strong>SOHAN SOFT TECH</strong><span>https://ssterp.in</span></div></div>
        <div className="sa-billing-document-title"><h1>Invoice</h1><span className={`sa-status-badge sa-status-${invoice.status.toLowerCase()}`}>{invoice.status}</span></div>
      </header>
      <section className="sa-invoice-grid">
        <div><span>Invoice number</span><strong>{invoice.invoiceNumber}</strong></div>
        <div><span>Institution</span><strong>{institutionName}</strong></div>
        <div><span>Billing date</span><strong>{invoice.issuedAt?.toLocaleDateString("en-IN") ?? "Not issued"}</strong></div>
        <div><span>Due date</span><strong>{invoice.dueAt?.toLocaleDateString("en-IN") ?? "Not specified"}</strong></div>
        <div><span>Plan</span><strong>{invoice.subscription?.plan.name ?? "Not linked"}</strong></div>
        <div><span>Billing period</span><strong>{formatBillingPeriod(invoice.subscription?.startsAt, invoice.subscription?.endsAt)}</strong></div>
        <div><span>Bill to</span><strong>{invoice.institution?.email ?? "No billing email on file"}</strong></div>
        <div className="sa-invoice-address"><span>Institution address</span><strong>{[invoice.institution?.address, invoice.institution?.city, invoice.institution?.state, invoice.institution?.postalCode, invoice.institution?.country].filter(Boolean).join(", ") || "No address on file"}</strong></div>
      </section>
      <table className="sa-table sa-invoice-table"><thead><tr><th>Description</th><th>Subtotal</th><th>Tax</th><th>Total payable</th></tr></thead><tbody><tr><td>{invoice.description || "Platform subscription charges"}</td><td>{money(invoice.subtotal)}</td><td>{money(invoice.tax)}</td><td><strong>{money(invoice.total)}</strong></td></tr></tbody></table>
      <h2>Payment history</h2>
      {invoice.payments.length ? <div className="sa-table-wrap"><table className="sa-table"><thead><tr><th>Status</th><th>Amount</th><th>Provider</th><th>Transaction reference</th><th>Payment date</th><th>Receipt</th></tr></thead><tbody>{invoice.payments.map((payment) => <tr key={payment.id}>
        <td><span className={`sa-status-badge sa-status-${payment.status.toLowerCase()}`}>{payment.status}</span></td>
        <td>{money(payment.amount, payment.currency)}</td><td>{payment.provider ?? "Not recorded"}</td><td>{payment.providerReference ?? "Not recorded"}</td><td>{payment.paidAt?.toLocaleString("en-IN") ?? "Not recorded"}</td>
        <td>{payment.status === "SUCCEEDED" ? <div className="sa-document-actions"><Link className="sa-small-link" href={`/super-admin/payments/${payment.id}/receipt`}>View receipt</Link><a className="sa-small-link" href={`/api/super-admin/payments/${payment.id}/receipt/pdf`}>Download PDF</a></div> : <span className="sa-muted-copy">Unavailable until payment succeeds</span>}</td>
      </tr>)}</tbody></table></div> : <p className="sa-muted-copy">No payment is recorded. This invoice does not confirm that payment was made.</p>}
    </article>
  </main>;
}
