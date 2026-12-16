export function subscriptionInvoiceHref(invoiceId: string) {
  return `/subscriptions/invoices/${encodeURIComponent(invoiceId)}`;
}
