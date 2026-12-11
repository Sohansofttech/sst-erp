import { Prisma } from "@prisma/client";

export interface ImportedFeeAmounts {
  totalAmount: number | null;
  suppliedHistoricalPaid: number | null;
  suppliedBalance: number | null;
}

export interface FeeReconciliation {
  calculatedBalance: string | null;
  issues: string[];
}

export function parseImportedFeeAmount(value: string): number | null {
  const cleaned = value.trim().replace(/^(?:₹|INR)\s*/i, "");
  if (!cleaned) return null;
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})*,\d{3})(?:\.\d+)?$/.test(cleaned)) return Number.NaN;
  const amount = Number(cleaned.replace(/,/g, ""));
  return Number.isFinite(amount) ? amount : Number.NaN;
}

export function reconcileImportedFee(amounts: ImportedFeeAmounts): FeeReconciliation {
  const issues: string[] = [];
  const parse = (value: number | null, label: string): Prisma.Decimal | null => {
    if (value === null) return null;
    if (!Number.isFinite(value)) {
      issues.push(`${label} must be a valid amount.`);
      return null;
    }
    const decimal = new Prisma.Decimal(value);
    if (decimal.isNegative() || decimal.decimalPlaces() > 2 || decimal.greaterThan("9999999999.99")) {
      issues.push(`${label} must be non-negative and have at most two decimal places.`);
      return null;
    }
    return decimal;
  };

  const total = parse(amounts.totalAmount, "Total fee");
  const paid = parse(amounts.suppliedHistoricalPaid, "Historical paid amount");
  const supplied = parse(amounts.suppliedBalance, "Supplied balance");
  if (amounts.totalAmount === null) issues.push("Total fee is missing.");
  if (amounts.suppliedHistoricalPaid === null) issues.push("Historical paid amount is missing; review it before importing.");

  let calculatedBalance: string | null = null;
  if (total && paid) {
    if (paid.greaterThan(total)) {
      issues.push("Historical paid amount exceeds the total fee.");
    } else {
      const balance = total.minus(paid);
      calculatedBalance = balance.toFixed(2);
      if (supplied && !supplied.equals(balance)) {
        issues.push("Supplied balance does not match total fee minus historical paid amount.");
      }
    }
  }
  return { calculatedBalance, issues };
}
