import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getSubscriptionPortalScope } from "@/lib/subscriptions/portal-data";
import db from "@/lib/db";
import { prisma as superAdminDb } from "@/lib/super-admin/prisma";
import { PrintDocumentButton } from "./print-document-button";
import { z } from "zod";
import {
  getHistoricalInstitutionName,
  hasInvoiceSnapshotColumn,
} from "@/lib/billing/institution-snapshot";

export const instant = false;

export default async function SubscriptionInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const scope = await getSubscriptionPortalScope();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const client = scope.role === "INSTITUTION_ADMIN" ? db : superAdminDb;
  const includeSnapshot = await hasInvoiceSnapshotColumn(client);
  const invoice = await client.invoice.findFirst({
    where: { id, ...(scope.role === "INSTITUTION_ADMIN" ? { institutionId: scope.institutionId } : {}) },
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
      subscription: { select: { plan: { select: { name: true } } } },
      payments: {
        orderBy: { createdAt: "desc" },
        select: { id: true, status: true, amount: true, currency: true, providerReference: true, paidAt: true },
      },
    },
  });
  if (!invoice) notFound();
  const institutionName = getHistoricalInstitutionName(
    invoice.institution,
    "institutionSnapshot" in invoice ? invoice.institutionSnapshot : null,
  );
  const money = (amount: unknown, currency = invoice.currency) => new Intl.NumberFormat("en-IN", {
    style: "currency", currency, maximumFractionDigits: 2,
  }).format(Number(amount));

  return <div className="sc-page sc-document-page">
    <div className="sc-page-heading sc-document-controls">
      <div><div className="sc-eyebrow">Billing documents</div><h2>Invoice</h2></div>
      <div className="sc-document-actions">
        <Link className="sc-button sc-document-action-link" href="/subscriptions/invoices">Back to invoices</Link>
        {scope.role === "SUPER_ADMIN" && <a className="sc-button sc-button-primary" href={`/api/super-admin/invoices/${invoice.id}/pdf`}>Download PDF</a>}
        <PrintDocumentButton />
      </div>
    </div>
    <article className="sc-document">
      <header><div><p className="sc-document-brand">SOHAN SOFT TECH · SST-ERP</p><h1>Invoice</h1></div><span className="sc-status" data-status={invoice.status}>{invoice.status}</span></header>
      <dl className="sc-document-grid">
        <div><dt>Invoice number</dt><dd>{invoice.invoiceNumber}</dd></div>
        <div><dt>Institution</dt><dd>{institutionName}</dd></div>
        <div><dt>Issue date</dt><dd>{invoice.issuedAt?.toLocaleDateString("en-IN") ?? "Not issued"}</dd></div>
        <div><dt>Due date</dt><dd>{invoice.dueAt?.toLocaleDateString("en-IN") ?? "Not specified"}</dd></div>
        <div><dt>Plan</dt><dd>{invoice.subscription?.plan.name ?? "Not linked"}</dd></div>
        <div><dt>Billing email</dt><dd>{invoice.institution?.email ?? "Not recorded"}</dd></div>
        <div className="sc-document-address"><dt>Institution address</dt><dd>{[invoice.institution?.address, invoice.institution?.city, invoice.institution?.state, invoice.institution?.postalCode, invoice.institution?.country].filter(Boolean).join(", ") || "Not recorded"}</dd></div>
      </dl>
      <table className="sc-document-table"><thead><tr><th>Description</th><th>Subtotal</th><th>Tax</th><th>Total</th></tr></thead><tbody><tr><td>{invoice.description ?? "Platform subscription charges"}</td><td>{money(invoice.subtotal)}</td><td>{money(invoice.tax)}</td><td><strong>{money(invoice.total)}</strong></td></tr></tbody></table>
      <h2>Payment history</h2>
      {invoice.payments.length ? <div className="sc-table-wrap"><table className="sc-table"><thead><tr><th>Status</th><th>Amount</th><th>Transaction reference</th><th>Payment date</th><th>Receipt</th></tr></thead><tbody>{invoice.payments.map((payment) => <tr key={payment.id}>
        <td>{payment.status}</td><td>{money(payment.amount, payment.currency)}</td><td>{payment.providerReference ?? "Not recorded"}</td><td>{payment.paidAt?.toLocaleString("en-IN") ?? "Not recorded"}</td>
        <td>{scope.role === "SUPER_ADMIN" && payment.status === "SUCCEEDED" ? <div className="sc-document-actions"><Link href={`/super-admin/payments/${payment.id}/receipt`}>View receipt</Link><a href={`/api/super-admin/payments/${payment.id}/receipt/pdf`}>Download PDF</a></div> : payment.status === "SUCCEEDED" ? "Verified payment" : "Unavailable until payment succeeds"}</td>
      </tr>)}</tbody></table></div> : <p>No payment is recorded for this invoice.</p>}
      <p className="sc-document-note">The invoice reflects the stored billing record. Payment status is shown separately and is not inferred from the invoice.</p>
    </article>
  </div>;
}
