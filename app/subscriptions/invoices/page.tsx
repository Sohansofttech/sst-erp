import { getInvoiceRegister, hasBillingDocumentColumns } from "@/lib/subscriptions/management-data";
import { getSubscriptionPortalScope } from "@/lib/subscriptions/portal-data";
import db from "@/lib/db";
import { prisma as superAdminDb } from "@/lib/super-admin/prisma";
import Link from "next/link";
import { Download, Eye } from "lucide-react";
import { InvoiceDocumentActions } from "@/components/subscriptions/InvoiceDocumentActions";

export const instant = false;

export default async function SubscriptionInvoicesPage({ searchParams }: { searchParams: Promise<{ page?: string | string[]; invoice?: string | string[]; paymentsPage?: string | string[] }> }) {
  const scope = await getSubscriptionPortalScope();
  const client = scope.role === "INSTITUTION_ADMIN" ? db : superAdminDb;
  const { page: pageParam, invoice: paymentInvoiceId, paymentsPage } = await searchParams;
  const register = await getInvoiceRegister(
    scope.role === "INSTITUTION_ADMIN" ? scope.institutionId : undefined,
    typeof pageParam === "string" && /^\d+$/.test(pageParam) ? Number(pageParam) : 1,
    typeof paymentInvoiceId === "string" ? paymentInvoiceId : undefined,
    typeof paymentsPage === "string" && /^\d+$/.test(paymentsPage) ? Number(paymentsPage) : 1,
    client,
  );
  const documentsAvailable = await hasBillingDocumentColumns(client);
  const pageHref = (page: number) => `?page=${page}`;

  return <div className="sc-page">
    <div className="sc-page-heading"><div><div className="sc-eyebrow">Billing documents</div><h2>Invoices &amp; receipts</h2><p>Persisted invoices and payment records from the billing ledger.</p></div></div>
    {!documentsAvailable && <p className="sc-data-notice">Invoice documents are unavailable because the existing billing document fields are not present.</p>}
    <section className="sc-card">
      <div className="sc-table-wrap"><table className="sc-table sc-invoice-register">
        <thead><tr><th>Invoice</th><th>Institution</th><th>Plan</th><th>Amount</th><th>Issued</th><th>Due</th><th>Status</th><th>Payments</th><th>Documents</th></tr></thead>
        <tbody>{register.invoices.map((invoice) => <tr key={invoice.id}>
          <td>{invoice.invoiceNumber}</td><td>{invoice.institutionName}</td><td>{invoice.subscription?.plan.name ?? "Not linked"}</td>
          <td>{invoice.currency} {invoice.total.toFixed(2)}</td><td>{invoice.issuedAt?.slice(0, 10) ?? "—"}</td><td>{invoice.dueAt?.slice(0, 10) ?? "—"}</td><td>{invoice.status}</td>
          <td>{invoice.payments.length ? <>
            {invoice.payments.map((payment) => <div className="sc-invoice-payment" key={payment.id}>
              <span>{payment.status} · {payment.currency} {payment.amount.toFixed(2)} · {payment.providerReference ?? "No transaction reference"}</span>
              {scope.role === "SUPER_ADMIN" && payment.status === "SUCCEEDED" && <span className="sc-document-actions"><Link className="sc-invoice-action sc-invoice-action-secondary sc-invoice-small-action" href={`/super-admin/payments/${payment.id}/receipt`}><Eye aria-hidden="true" size={14} /> View receipt</Link><a className="sc-invoice-action sc-invoice-action-secondary sc-invoice-small-action" href={`/api/super-admin/payments/${payment.id}/receipt/pdf`}><Download aria-hidden="true" size={14} /> Download receipt</a></span>}
            </div>)}
            {invoice._count.payments > 10 && (() => { const current = paymentInvoiceId === invoice.id ? register.selectedPaymentPage : 1; return <div>{current > 1 && <Link href={`?page=${register.page}&invoice=${invoice.id}&paymentsPage=${current - 1}`}>Previous payments</Link>} <span>Payments page {current} of {Math.ceil(invoice._count.payments / 10)}</span> {current * 10 < invoice._count.payments && <Link href={`?page=${register.page}&invoice=${invoice.id}&paymentsPage=${current + 1}`}>Next payments</Link>}</div>; })()}
          </> : "No payments"}</td>
          <td><InvoiceDocumentActions disabled={!documentsAvailable} invoiceId={invoice.id} /></td>
        </tr>)}</tbody>
      </table></div>
      {!register.invoices.length && <p>No invoice records found.</p>}
      <nav aria-label="Invoice pages" className="sc-document-pagination">{register.page > 1 && <Link href={pageHref(register.page - 1)}>Previous</Link>} <span>Page {register.page} of {Math.max(1, Math.ceil(register.total / register.pageSize))} · {register.total} invoices</span> {register.page * register.pageSize < register.total && <Link href={pageHref(register.page + 1)}>Next</Link>}</nav>
    </section>
  </div>;
}
