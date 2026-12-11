import { Prisma } from "@prisma/client";
import db from "@/lib/db";

export interface PucFinancialSummary {
  puc: "1st PUC" | "2nd PUC" | "Combined";
  studentCount: number;
  totalFeeDemand: number;
  totalCollected: number;
  totalOutstanding: number;
  totalOverdue: number;
  collectionRate: number;
  openingBalances: number;
  verifiedOpeningBalances: number;
  pendingOpeningBalances: number;
}

export interface ExpenseSummary {
  totalExpenses: number;
  totalAmount: number;
  pendingApproval: number;
  approvedUnpaid: number;
  paid: number;
  byCategory: Array<{ category: string; amount: number; count: number }>;
  byVendor: Array<{ vendor: string; amount: number; count: number }>;
  monthly: Array<{ month: string; amount: number }>;
}

export interface OverallFinancialSummary {
  combinedPuc: PucFinancialSummary;
  pucBreakdown: {
    "1st PUC": PucFinancialSummary;
    "2nd PUC": PucFinancialSummary;
  };
  expenses: ExpenseSummary;
  netPosition: number;
  cashFlow: {
    totalInflow: number;
    totalOutflow: number;
    netFlow: number;
  };
  keyMetrics: {
    feeCollectionRate: number;
    expenseRatio: number;
    outstandingRatio: number;
    overdueRatio: number;
  };
}

export function calculateCashOutflow(expenses: Array<{ amount: unknown; paymentStatus: string }>): number {
  return expenses.reduce(
    (sum, expense) => sum + (expense.paymentStatus === "PAID" ? Number(expense.amount) : 0),
    0
  );
}

function classifyStudentPuc(
  className: string | null,
  admissionNumber: string | null,
  rollNumber: string | null
): "1st PUC" | "2nd PUC" | "Unknown" {
  const name = (className || "").toLowerCase();
  const adm = (admissionNumber || "").toUpperCase();
  const roll = (rollNumber || "").toUpperCase();

  if (name.includes("xi") || name.includes("11") || name.includes("1st") || name.includes("1 puc")) {
    return "1st PUC";
  }
  if (name.includes("xii") || name.includes("12") || name.includes("2nd") || name.includes("2 puc")) {
    return "2nd PUC";
  }
  if (adm.includes("XI") || adm.includes("11") || roll.includes("XI") || roll.includes("11")) return "1st PUC";
  if (adm.includes("XII") || adm.includes("12") || roll.includes("XII") || roll.includes("12")) return "2nd PUC";
  return "Unknown";
}

export async function getFinancialDashboardSummary(institutionId: string): Promise<OverallFinancialSummary> {
  const now = new Date();

  // Fetch all students with their class info and fee invoices
  const students = await db.student.findMany({
    where: { institutionId, status: "ACTIVE" },
    select: {
      id: true,
      admissionNumber: true,
      rollNumber: true,
      currentClass: { select: { name: true } },
      feeInvoices: {
        where: { institutionId, status: { notIn: ["CANCELLED", "VOID"] } },
        select: {
          id: true,
          totalAmount: true,
          paidAmount: true,
          outstandingAmount: true,
          dueDate: true,
          status: true,
        },
      },
      studentFeeAssignments: {
        where: { institutionId },
        select: {
          openingBalance: { select: { amount: true, reviewedAt: true } },
        },
      },
    },
  });

  // Fetch expenses
  const expenses = await db.expense.findMany({
    where: { institutionId, isArchived: false },
    include: { category: true, vendor: true },
  });

  // Classify students by PUC
  const pucStudents = {
    "1st PUC": [] as typeof students,
    "2nd PUC": [] as typeof students,
    "Unknown": [] as typeof students,
  };

  for (const student of students) {
    const puc = classifyStudentPuc(
      student.currentClass?.name || null,
      student.admissionNumber,
      student.rollNumber
    );
    pucStudents[puc].push(student);
  }

  // Calculate PUC summaries
  const pucSummaries: Record<string, PucFinancialSummary> = {};

  for (const [puc, pucStudentList] of Object.entries(pucStudents)) {
    if (puc === "Unknown") continue;

    let totalFeeDemand = 0;
    let totalCollected = 0;
    let totalOutstanding = 0;
    let totalOverdue = 0;
    let openingBalances = 0;
    let verifiedOpeningBalances = 0;
    let pendingOpeningBalances = 0;

    for (const student of pucStudentList) {
      for (const invoice of student.feeInvoices) {
        totalFeeDemand += Number(invoice.totalAmount);
        totalCollected += Number(invoice.paidAmount);
        totalOutstanding += Number(invoice.outstandingAmount);

        if (invoice.dueDate < now && invoice.outstandingAmount > 0) {
          totalOverdue += Number(invoice.outstandingAmount);
        }
      }

      for (const assignment of student.studentFeeAssignments) {
        if (assignment.openingBalance) {
          const amount = Number(assignment.openingBalance.amount);
          openingBalances += amount;
          if (assignment.openingBalance.reviewedAt) {
            verifiedOpeningBalances += amount;
          } else {
            pendingOpeningBalances += amount;
          }
        }
      }
    }

    const collectionRate = totalFeeDemand > 0 ? (totalCollected / totalFeeDemand) * 100 : 0;

    pucSummaries[puc] = {
      puc: puc as "1st PUC" | "2nd PUC",
      studentCount: pucStudentList.length,
      totalFeeDemand,
      totalCollected,
      totalOutstanding,
      totalOverdue,
      collectionRate: Math.round(collectionRate * 10) / 10,
      openingBalances,
      verifiedOpeningBalances,
      pendingOpeningBalances,
    };
  }

  // Combined PUC
  const combinedFeeDemand = (pucSummaries["1st PUC"]?.totalFeeDemand || 0) + (pucSummaries["2nd PUC"]?.totalFeeDemand || 0);
  const combinedCollected = (pucSummaries["1st PUC"]?.totalCollected || 0) + (pucSummaries["2nd PUC"]?.totalCollected || 0);
  const combinedOutstanding = (pucSummaries["1st PUC"]?.totalOutstanding || 0) + (pucSummaries["2nd PUC"]?.totalOutstanding || 0);
  const combinedOverdue = (pucSummaries["1st PUC"]?.totalOverdue || 0) + (pucSummaries["2nd PUC"]?.totalOverdue || 0);
  const combinedOpening = (pucSummaries["1st PUC"]?.openingBalances || 0) + (pucSummaries["2nd PUC"]?.openingBalances || 0);
  const combinedVerified = (pucSummaries["1st PUC"]?.verifiedOpeningBalances || 0) + (pucSummaries["2nd PUC"]?.verifiedOpeningBalances || 0);
  const combinedPending = (pucSummaries["1st PUC"]?.pendingOpeningBalances || 0) + (pucSummaries["2nd PUC"]?.pendingOpeningBalances || 0);
  const combinedStudents = (pucSummaries["1st PUC"]?.studentCount || 0) + (pucSummaries["2nd PUC"]?.studentCount || 0);

  pucSummaries["Combined"] = {
    puc: "Combined",
    studentCount: combinedStudents,
    totalFeeDemand: combinedFeeDemand,
    totalCollected: combinedCollected,
    totalOutstanding: combinedOutstanding,
    totalOverdue: combinedOverdue,
    collectionRate: combinedFeeDemand > 0 ? Math.round((combinedCollected / combinedFeeDemand) * 1000) / 10 : 0,
    openingBalances: combinedOpening,
    verifiedOpeningBalances: combinedVerified,
    pendingOpeningBalances: combinedPending,
  };

  // Expense summary
  let totalExpenses = 0;
  let totalExpenseAmount = 0;
  let pendingApproval = 0;
  let approvedUnpaid = 0;
  let paid = 0;
  const categoryMap = new Map<string, { amount: number; count: number }>();
  const vendorMap = new Map<string, { amount: number; count: number }>();
  const monthlyMap = new Map<string, number>();

  for (const exp of expenses) {
    const amount = Number(exp.amount);
    totalExpenses++;
    totalExpenseAmount += amount;

    if (exp.status === "PENDING") pendingApproval += amount;
    else if (exp.status === "APPROVED" && exp.paymentStatus === "UNPAID") approvedUnpaid += amount;
    else if (exp.paymentStatus === "PAID") paid += amount;

    const catName = exp.category?.name || "Uncategorized";
    const cat = categoryMap.get(catName) || { amount: 0, count: 0 };
    cat.amount += amount;
    cat.count++;
    categoryMap.set(catName, cat);

    const venName = exp.vendor?.name || "Unknown Vendor";
    const ven = vendorMap.get(venName) || { amount: 0, count: 0 };
    ven.amount += amount;
    ven.count++;
    vendorMap.set(venName, ven);

    const month = `${exp.expenseDate.getFullYear()}-${String(exp.expenseDate.getMonth() + 1).padStart(2, "0")}`;
    monthlyMap.set(month, (monthlyMap.get(month) || 0) + amount);
  }

  const expenseSummary: ExpenseSummary = {
    totalExpenses,
    totalAmount: totalExpenseAmount,
    pendingApproval,
    approvedUnpaid,
    paid,
    byCategory: Array.from(categoryMap.entries()).map(([category, data]) => ({
      category,
      amount: data.amount,
      count: data.count,
    })),
    byVendor: Array.from(vendorMap.entries()).map(([vendor, data]) => ({
      vendor,
      amount: data.amount,
      count: data.count,
    })),
    monthly: Array.from(monthlyMap.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([month, amount]) => ({ month, amount })),
  };

  // Overall metrics
  const totalInflow = combinedCollected;
  // Cash outflow reflects money actually paid. Pending and approved-unpaid
  // amounts remain visible in the expense summary but have not left cash.
  const totalOutflow = calculateCashOutflow(expenses);
  const netPosition = totalInflow - totalOutflow;

  const feeCollectionRate = combinedFeeDemand > 0 ? (combinedCollected / combinedFeeDemand) * 100 : 0;
  const expenseRatio = totalInflow > 0 ? (totalExpenseAmount / totalInflow) * 100 : 0;
  const outstandingRatio = combinedFeeDemand > 0 ? (combinedOutstanding / combinedFeeDemand) * 100 : 0;
  const overdueRatio = combinedFeeDemand > 0 ? (combinedOverdue / combinedFeeDemand) * 100 : 0;

  return {
    combinedPuc: pucSummaries["Combined"],
    pucBreakdown: {
      "1st PUC": pucSummaries["1st PUC"] || {
        puc: "1st PUC",
        studentCount: 0,
        totalFeeDemand: 0,
        totalCollected: 0,
        totalOutstanding: 0,
        totalOverdue: 0,
        collectionRate: 0,
        openingBalances: 0,
        verifiedOpeningBalances: 0,
        pendingOpeningBalances: 0,
      },
      "2nd PUC": pucSummaries["2nd PUC"] || {
        puc: "2nd PUC",
        studentCount: 0,
        totalFeeDemand: 0,
        totalCollected: 0,
        totalOutstanding: 0,
        totalOverdue: 0,
        collectionRate: 0,
        openingBalances: 0,
        verifiedOpeningBalances: 0,
        pendingOpeningBalances: 0,
      },
    },
    expenses: expenseSummary,
    netPosition,
    cashFlow: {
      totalInflow,
      totalOutflow,
      netFlow: netPosition,
    },
    keyMetrics: {
      feeCollectionRate: Math.round(feeCollectionRate * 10) / 10,
      expenseRatio: Math.round(expenseRatio * 10) / 10,
      outstandingRatio: Math.round(outstandingRatio * 10) / 10,
      overdueRatio: Math.round(overdueRatio * 10) / 10,
    },
  };
}

export async function getStudentFeeDirectory(institutionId: string, pucFilter?: "1st PUC" | "2nd PUC") {
  const students = await db.student.findMany({
    where: { institutionId, status: "ACTIVE" },
    select: {
      id: true,
      fullName: true,
      admissionNumber: true,
      rollNumber: true,
      phone: true,
      email: true,
      currentClass: { select: { name: true } },
      currentSectionRel: { select: { name: true } },
      currentAcademicYear: { select: { name: true } },
      feeInvoices: {
        where: { institutionId, status: { notIn: ["CANCELLED", "VOID"] } },
        select: {
          id: true,
          invoiceNumber: true,
          title: true,
          totalAmount: true,
          paidAmount: true,
          outstandingAmount: true,
          dueDate: true,
          status: true,
        },
        orderBy: { dueDate: "asc" },
      },
      studentFeeAssignments: {
        where: { institutionId },
        select: {
          openingBalance: { select: { amount: true, reviewedAt: true } },
        },
      },
    },
  });

  const result = students.map((student) => {
    const puc = classifyStudentPuc(
      student.currentClass?.name || null,
      student.admissionNumber,
      student.rollNumber
    );

    const totalFeeDemand = student.feeInvoices.reduce((sum, inv) => sum + Number(inv.totalAmount), 0);
    const totalCollected = student.feeInvoices.reduce((sum, inv) => sum + Number(inv.paidAmount), 0);
    const totalOutstanding = student.feeInvoices.reduce((sum, inv) => sum + Number(inv.outstandingAmount), 0);
    const openingBalance = student.studentFeeAssignments.reduce(
      (sum, a) => sum + (a.openingBalance ? Number(a.openingBalance.amount) : 0),
      0
    );
    const verifiedOpeningBalance = student.studentFeeAssignments.reduce(
      (sum, a) => sum + (a.openingBalance?.reviewedAt ? Number(a.openingBalance.amount) : 0),
      0
    );

    return {
      id: student.id,
      fullName: student.fullName,
      admissionNumber: student.admissionNumber,
      rollNumber: student.rollNumber,
      phone: student.phone,
      email: student.email,
      className: student.currentClass?.name,
      section: student.currentSectionRel?.name,
      academicYear: student.currentAcademicYear?.name,
      puc,
      totalFeeDemand,
      totalCollected,
      totalOutstanding,
      openingBalance,
      verifiedOpeningBalance,
      pendingOpeningBalance: openingBalance - verifiedOpeningBalance,
      invoices: student.feeInvoices.map((inv) => ({
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        title: inv.title,
        totalAmount: Number(inv.totalAmount),
        paidAmount: Number(inv.paidAmount),
        outstandingAmount: Number(inv.outstandingAmount),
        dueDate: inv.dueDate.toISOString(),
        status: inv.status,
      })),
    };
  });

  if (pucFilter) {
    return result.filter((s) => s.puc === pucFilter);
  }
  return result;
}
