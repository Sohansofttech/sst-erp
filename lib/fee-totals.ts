export interface FeeTotalInvoice {
  totalAmount: number;
  paidAmount: number;
  outstandingAmount: number;
}

export interface FeeTotalPayment {
  amount: number;
  status: string;
  backendVerified: boolean;
}

export interface FeeTotals {
  totalFees: number;
  totalPaid: number;
  totalOutstanding: number;
  transactionCount: number;
}

/**
 * Authoritative fee totals for display.
 *
 * `totalPaid` is derived from `FeeInvoice.paidAmount` (the aggregate paid balance),
 * NOT from the sum of `FeePayment` rows. This keeps historical invoice-level paid
 * balances (imported without individual transactions) consistent with live payments,
 * which also update `FeeInvoice.paidAmount` when settled.
 *
 * `transactionCount` reflects individually recorded `FeePayment` rows only, so the
 * payment history stays empty when no transactions exist — no payments are fabricated.
 */
export function computeFeeTotals(
  invoices: FeeTotalInvoice[],
  payments: FeeTotalPayment[] = []
): FeeTotals {
  let totalFees = 0;
  let totalPaid = 0;
  let totalOutstanding = 0;
  for (const inv of invoices) {
    totalFees += Number(inv.totalAmount) || 0;
    totalPaid += Number(inv.paidAmount) || 0;
    totalOutstanding += Number(inv.outstandingAmount) || 0;
  }
  return {
    totalFees,
    totalPaid,
    totalOutstanding,
    transactionCount: payments.length,
  };
}