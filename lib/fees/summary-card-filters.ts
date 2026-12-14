export type FeeSummaryCardFilter =
  | "TOTAL_INVOICED"
  | "COLLECTED_AMOUNT"
  | "OUTSTANDING_DUES"
  | "COLLECTION_RATE";

export type FeeInvoiceStatusFilter = "ALL" | "OUTSTANDING" | "UNPAID" | "PARTIAL" | "PAID";

export function getFeeSummaryCardDestination(filter: FeeSummaryCardFilter): {
  tab: "invoices" | "receipts" | "overview";
  invoiceStatus?: FeeInvoiceStatusFilter;
} {
  switch (filter) {
    case "TOTAL_INVOICED":
      return { tab: "invoices", invoiceStatus: "ALL" };
    case "COLLECTED_AMOUNT":
      return { tab: "receipts" };
    case "OUTSTANDING_DUES":
      return { tab: "invoices", invoiceStatus: "OUTSTANDING" };
    case "COLLECTION_RATE":
      return { tab: "overview" };
  }
}

const excludedInvoiceStatuses = new Set(["CANCELLED", "VOID"]);

export function isOutstandingFeeInvoice(invoice: {
  status?: string | null;
  outstandingAmount?: number | string | null;
}): boolean {
  const status = String(invoice.status || "").toUpperCase();
  return (
    !excludedInvoiceStatuses.has(status) &&
    (status === "UNPAID" || status === "PARTIAL") &&
    Number(invoice.outstandingAmount || 0) > 0
  );
}

export function matchesFeeInvoiceStatusFilter(
  invoice: { status?: string | null; outstandingAmount?: number | string | null },
  filter: FeeInvoiceStatusFilter,
): boolean {
  if (filter === "ALL") return true;
  if (filter === "OUTSTANDING") return isOutstandingFeeInvoice(invoice);
  return String(invoice.status || "").toUpperCase() === filter;
}

export function isCollectedPaymentForInvoice(
  invoiceStatus: string | null | undefined,
  paymentStatus: string | null | undefined,
): boolean {
  return (
    String(paymentStatus || "").toUpperCase() === "SUCCESS" &&
    !excludedInvoiceStatuses.has(String(invoiceStatus || "").toUpperCase())
  );
}
