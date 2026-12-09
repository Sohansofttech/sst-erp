import { ExpenseStatus, ExpensePaymentStatus } from "@prisma/client";
import type { ListExpensesOptions } from "@/lib/services/expense.service";

function parseDateParam(value: string | null, endOfDay = false): Date | undefined {
  if (!value) return undefined;
  const d = new Date(value);
  if (endOfDay && !Number.isNaN(d.getTime())) d.setHours(23, 59, 59, 999);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

export function parseExpenseListOptions(sp: URLSearchParams): ListExpensesOptions {
  const status = sp.get("status");
  const paymentStatus = sp.get("paymentStatus");
  const sortDir = sp.get("sortDir");

  return {
    page: Number(sp.get("page")) || undefined,
    limit: Number(sp.get("limit")) || undefined,
    search: sp.get("search") || undefined,
    status: status ? (status.toUpperCase() as ExpenseStatus) : undefined,
    paymentStatus: paymentStatus ? (paymentStatus.toUpperCase() as ExpensePaymentStatus) : undefined,
    categoryId: sp.get("categoryId") || undefined,
    vendorId: sp.get("vendorId") || undefined,
    dateFrom: parseDateParam(sp.get("dateFrom")),
    dateTo: parseDateParam(sp.get("dateTo"), true),
    includeArchived: sp.get("includeArchived") === "true",
    sortBy: sp.get("sortBy") || undefined,
    sortDir: sortDir === "asc" ? "asc" : sortDir === "desc" ? "desc" : undefined,
  };
}