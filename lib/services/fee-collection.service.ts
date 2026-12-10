import type { Prisma } from "@prisma/client";
import db from "@/lib/db";
import { isValidUuid } from "@/lib/utils/credential-helpers";

export class FeeCollectionError extends Error {
  constructor(message: string, public readonly statusCode: number) {
    super(message);
    this.name = "FeeCollectionError";
  }
}

const OFFLINE_PAYMENT_METHODS = new Set([
  "CASH",
  "UPI",
  "CARD_POS",
  "CHEQUE",
  "BANK_TRANSFER",
]);

// Accept legacy/canonical spellings from older clients but always persist the
// canonical method understood by the single write path.
const PAYMENT_METHOD_ALIASES: Record<string, string> = {
  CARD: "CARD_POS",
  CREDIT_CARD: "CARD_POS",
  DEBIT_CARD: "CARD_POS",
  POS: "CARD_POS",
  NET_BANKING: "BANK_TRANSFER",
  NETBANKING: "BANK_TRANSFER",
  NEFT: "BANK_TRANSFER",
  RTGS: "BANK_TRANSFER",
  IMPS: "BANK_TRANSFER",
  DD: "CHEQUE",
  DEMAND_DRAFT: "CHEQUE",
};

export function normalizeOfflinePaymentMethod(value: unknown): string {
  const raw = typeof value === "string" ? value.trim().toUpperCase() : "";
  return PAYMENT_METHOD_ALIASES[raw] || raw;
}

function readText(value: unknown, maxLength = 160): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLength);
}

function isValidDateOnly(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export interface OfflineCollectionRequest {
  studentId: string;
  invoiceId: string;
  paymentMethod: string;
  /** Amount in rupees (2-decimal precision enforced). */
  amount: number;
  idempotencyKey?: string;
  remarks: string;
  confirmed?: boolean;
  methodDetails: Record<string, string>;
  transactionRef: string;
}

/**
 * Single parser shared by `/api/admin/fees/collection` (canonical) and the
 * legacy `/api/admin/fees` PAYMENT action. Keeping one parser guarantees both
 * entry points enforce the same reference/amount rules and feed the same
 * `recordFeePayment` write path.
 */
export function parseOfflineCollectionRequest(body: any): OfflineCollectionRequest {
  const studentId = readText(body?.studentId, 64);
  const invoiceId = readText(body?.invoiceId, 64);
  const paymentMethod = normalizeOfflinePaymentMethod(body?.paymentMethod);
  const amountPaise = parseAmountInPaise(body?.amount);
  const idempotencyKey = readText(body?.idempotencyKey, 120) || undefined;
  const remarks = readText(body?.remarks, 500);
  const rawDetails =
    body?.methodDetails && typeof body.methodDetails === "object"
      ? body.methodDetails
      : {};
  const confirmed =
    typeof body?.confirmed === "boolean" ? body.confirmed : undefined;
  // Backwards compatibility for older clients that sent a bare transactionRef.
  const directRef = readText(body?.transactionRef, 200);

  if (!studentId || !invoiceId || !paymentMethod) {
    throw new FeeCollectionError(
      "Student, invoice, and a valid payment method are required.",
      400,
    );
  }
  if (!isValidUuid(studentId) || !isValidUuid(invoiceId)) {
    throw new FeeCollectionError("Invalid student or invoice ID.", 400);
  }
  if (!OFFLINE_PAYMENT_METHODS.has(paymentMethod)) {
    throw new FeeCollectionError("Unsupported payment method.", 400);
  }
  if (!amountPaise) {
    throw new FeeCollectionError(
      "Enter a valid payment amount greater than zero with up to two decimals.",
      400,
    );
  }

  const methodDetails: Record<string, string> = {};
  let transactionRef = "";

  if (paymentMethod === "CASH") {
    methodDetails.counterReference =
      readText(rawDetails.counterReference, 120) || directRef;
    transactionRef =
      methodDetails.counterReference ||
      (idempotencyKey ? `CASH-${idempotencyKey}` : "");
  } else if (paymentMethod === "CHEQUE") {
    methodDetails.chequeNumber =
      readText(rawDetails.chequeNumber, 64) || directRef;
    methodDetails.bankName = readText(rawDetails.bankName, 100);
    methodDetails.chequeDate = readText(rawDetails.chequeDate, 10);
    if (
      !methodDetails.chequeNumber ||
      !methodDetails.bankName ||
      !isValidDateOnly(methodDetails.chequeDate)
    ) {
      throw new FeeCollectionError(
        "Cheque number, bank name, and a valid cheque date are required.",
        400,
      );
    }
    transactionRef = `CHEQUE-${methodDetails.chequeNumber}`;
  } else {
    methodDetails.reference = readText(rawDetails.reference, 120) || directRef;
    if (!methodDetails.reference) {
      throw new FeeCollectionError(
        "A transaction or bank reference is required for this payment method.",
        400,
      );
    }
    if (paymentMethod === "BANK_TRANSFER") {
      methodDetails.transferDate = readText(rawDetails.transferDate, 10);
      methodDetails.bankName = readText(rawDetails.bankName, 100);
      if (!isValidDateOnly(methodDetails.transferDate)) {
        throw new FeeCollectionError("Enter a valid bank transfer date.", 400);
      }
    }
    transactionRef = `${paymentMethod}-${methodDetails.reference}`;
  }

  if (!transactionRef || transactionRef.length > 200) {
    throw new FeeCollectionError("A valid payment reference is required.", 400);
  }

  return {
    studentId,
    invoiceId,
    paymentMethod,
    amount: amountPaise / 100,
    idempotencyKey,
    remarks,
    confirmed,
    methodDetails,
    transactionRef,
  };
}

export function parseAmountInPaise(value: unknown) {
  const raw =
    typeof value === "number"
      ? String(value)
      : typeof value === "string"
        ? value.trim()
        : "";
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(raw);
  if (!match) return null;
  const paise =
    Number(match[1]) * 100 +
    Number((match[2] || "").padEnd(2, "0") || "0");
  return Number.isSafeInteger(paise) && paise > 0 ? paise : null;
}

export type FeeCollectionStatusFilter =
  | "ALL"
  | "OUTSTANDING"
  | "PARTIAL"
  | "PAID"
  | "OVERDUE";

export interface FeeCollectionStudentFilters {
  search?: string;
  academicYearId?: string;
  classId?: string;
  sectionId?: string;
  feeStatus?: FeeCollectionStatusFilter;
}

const excludedInvoiceStatuses = ["CANCELLED", "VOID"];

export function buildFeeInvoiceScopeWhere(
  institutionId: string,
  studentId?: string,
  divisionId?: string,
): Prisma.FeeInvoiceWhereInput {
  return {
    institutionId,
    ...(studentId ? { studentId } : {}),
    ...(divisionId
      ? { OR: [{ divisionId }, { divisionId: null, student: { currentDivisionId: divisionId } }] }
      : {}),
  };
}

export async function getFeeInvoiceSummary(
  institutionId: string,
  studentId?: string,
  divisionId?: string,
  now = new Date(),
) {
  const where: Prisma.FeeInvoiceWhereInput = {
    ...buildFeeInvoiceScopeWhere(institutionId, studentId, divisionId),
    status: { notIn: excludedInvoiceStatuses },
  };
  const [totals, overdue] = await Promise.all([
    db.feeInvoice.aggregate({
      where,
      _count: { _all: true },
      _sum: { totalAmount: true, paidAmount: true, outstandingAmount: true },
    }),
    db.feeInvoice.aggregate({
      where: { ...where, dueDate: { lt: now }, outstandingAmount: { gt: 0 } },
      _sum: { outstandingAmount: true },
    }),
  ]);
  const totalBilled = totals._sum.totalAmount ?? 0;
  const totalCollected = totals._sum.paidAmount ?? 0;
  return {
    totalInvoices: totals._count._all,
    totalBilled,
    totalCollected,
    totalOutstanding: totals._sum.outstandingAmount ?? 0,
    totalOverdue: overdue._sum.outstandingAmount ?? 0,
    collectionRate: totalBilled > 0 ? Number(((totalCollected / totalBilled) * 100).toFixed(1)) : 0,
  };
}

export function buildFeeCollectionStudentWhere(
  institutionId: string,
  filters: FeeCollectionStudentFilters,
  now = new Date(),
): Prisma.StudentWhereInput {
  const where: Prisma.StudentWhereInput = { institutionId };
  const search = filters.search?.trim();

  if (search) {
    where.OR = [
      { fullName: { contains: search, mode: "insensitive" } },
      { firstName: { contains: search, mode: "insensitive" } },
      { lastName: { contains: search, mode: "insensitive" } },
      { admissionNumber: { contains: search, mode: "insensitive" } },
      { studentUniqueId: { contains: search, mode: "insensitive" } },
      { rollNumber: { contains: search, mode: "insensitive" } },
      { phone: { contains: search, mode: "insensitive" } },
      {
        guardianLinks: {
          some: {
            institutionId,
            guardianAccount: { fullName: { contains: search, mode: "insensitive" } },
          },
        },
      },
    ];
  }

  if (filters.academicYearId) where.currentAcademicYearId = filters.academicYearId;
  if (filters.classId) where.currentClassId = filters.classId;
  if (filters.sectionId) where.currentSectionId = filters.sectionId;

  const invoiceWhere: Prisma.FeeInvoiceWhereInput = {
    institutionId,
    status: { notIn: excludedInvoiceStatuses },
  };
  switch (filters.feeStatus) {
    case "OUTSTANDING":
      invoiceWhere.outstandingAmount = { gt: 0 };
      where.feeInvoices = { some: invoiceWhere };
      break;
    case "PARTIAL":
      invoiceWhere.status = "PARTIAL";
      where.feeInvoices = { some: invoiceWhere };
      break;
    case "PAID":
      invoiceWhere.status = "PAID";
      where.feeInvoices = { some: invoiceWhere };
      break;
    case "OVERDUE":
      invoiceWhere.outstandingAmount = { gt: 0 };
      invoiceWhere.dueDate = { lt: now };
      invoiceWhere.status = { notIn: [...excludedInvoiceStatuses, "PAID"] };
      where.feeInvoices = { some: invoiceWhere };
      break;
  }

  return where;
}

export async function getFeeCollectionOptions(
  institutionId: string,
  academicYearId?: string,
  classId?: string,
) {
  const [academicYears, classes, sections] = await Promise.all([
    db.academicYear.findMany({
      where: { institutionId, status: "ACTIVE" },
      select: { id: true, name: true, isCurrent: true },
      orderBy: { startDate: "desc" },
    }),
    db.class.findMany({
      where: {
        institutionId,
        isActive: true,
        ...(academicYearId ? { academicYearId } : {}),
      },
      select: { id: true, name: true, academicYearId: true },
      orderBy: { name: "asc" },
    }),
    db.section.findMany({
      where: {
        institutionId,
        status: "ACTIVE",
        ...(classId ? { classId } : {}),
      },
      select: { id: true, name: true, classId: true },
      orderBy: { name: "asc" },
    }),
  ]);

  return { academicYears, classes, sections };
}

function getStudentFeeStatus(
  invoices: Array<{ status: string; outstandingAmount: number }>,
  isOverdue: boolean,
) {
  if (!invoices.length) return "NO_DUES";
  if (isOverdue) return "OVERDUE";
  if (invoices.some((invoice) => invoice.outstandingAmount > 0)) {
    return invoices.some((invoice) => invoice.status === "PARTIAL")
      ? "PARTIAL"
      : "OUTSTANDING";
  }
  return "PAID";
}

export async function searchFeeCollectionStudents(
  institutionId: string,
  filters: FeeCollectionStudentFilters,
) {
  const [students, options] = await Promise.all([
    filters.search?.trim()
      ? db.student.findMany({
          where: buildFeeCollectionStudentWhere(institutionId, filters),
          select: {
            id: true,
            fullName: true,
            firstName: true,
            lastName: true,
            studentUniqueId: true,
            rollNumber: true,
            admissionNumber: true,
            phone: true,
            status: true,
            currentAcademicYear: { select: { id: true, name: true } },
            currentClass: { select: { id: true, name: true } },
            currentSectionRel: { select: { id: true, name: true } },
            guardianLinks: {
              where: { institutionId },
              select: {
                relationship: true,
                guardianAccount: { select: { fullName: true, phone: true } },
              },
              orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
              take: 1,
            },
          },
          orderBy: [{ fullName: "asc" }, { id: "asc" }],
          take: 20,
        })
      : Promise.resolve([]),
    getFeeCollectionOptions(
      institutionId,
      filters.academicYearId,
      filters.classId,
    ),
  ]);

  const studentIds = students.map((student) => student.id);
  if (!studentIds.length) return { students: [], options };

  const now = new Date();
  const [invoiceGroups, overdueRows] = await Promise.all([
    db.feeInvoice.groupBy({
      by: ["studentId", "status"],
      where: {
        institutionId,
        studentId: { in: studentIds },
        status: { notIn: excludedInvoiceStatuses },
      },
      _sum: { outstandingAmount: true },
    }),
    db.feeInvoice.findMany({
      where: {
        institutionId,
        studentId: { in: studentIds },
        outstandingAmount: { gt: 0 },
        dueDate: { lt: now },
        status: { notIn: [...excludedInvoiceStatuses, "PAID"] },
      },
      select: { studentId: true },
      distinct: ["studentId"],
    }),
  ]);

  const overdueStudentIds = new Set(overdueRows.map((row) => row.studentId));
  const groupedByStudent = new Map<string, Array<{ status: string; outstandingAmount: number }>>();
  for (const group of invoiceGroups) {
    const entries = groupedByStudent.get(group.studentId) || [];
    entries.push({
      status: group.status,
      outstandingAmount: Number(group._sum.outstandingAmount || 0),
    });
    groupedByStudent.set(group.studentId, entries);
  }

  return {
    students: students.map((student) => {
      const invoices = groupedByStudent.get(student.id) || [];
      const primaryGuardian = student.guardianLinks[0];
      return {
        id: student.id,
        fullName:
          student.fullName ||
          [student.firstName, student.lastName].filter(Boolean).join(" "),
        studentId: student.studentUniqueId || student.rollNumber,
        admissionNumber: student.admissionNumber,
        rollNumber: student.rollNumber,
        phone: student.phone,
        status: student.status,
        academicYearName: student.currentAcademicYear?.name || null,
        className: student.currentClass?.name || null,
        sectionName: student.currentSectionRel?.name || null,
        guardianName: primaryGuardian?.guardianAccount.fullName || null,
        guardianPhone: primaryGuardian?.guardianAccount.phone || null,
        feeStatus: getStudentFeeStatus(invoices, overdueStudentIds.has(student.id)),
        outstandingAmount: invoices.reduce(
          (total, invoice) => total + invoice.outstandingAmount,
          0,
        ),
      };
    }),
    options,
  };
}

export async function getFeeCollectionStudentDetails(
  institutionId: string,
  studentId: string,
) {
  const student = await db.student.findFirst({
    where: { id: studentId, institutionId },
    select: {
      id: true,
      fullName: true,
      firstName: true,
      lastName: true,
      studentUniqueId: true,
      admissionNumber: true,
      rollNumber: true,
      phone: true,
      addressLine: true,
      city: true,
      state: true,
      postalCode: true,
      pincode: true,
      status: true,
      currentAcademicYear: { select: { id: true, name: true } },
      currentClass: { select: { id: true, name: true } },
      currentSectionRel: { select: { id: true, name: true } },
      guardianLinks: {
        where: { institutionId },
        select: {
          relationship: true,
          guardianAccount: {
            select: {
              fullName: true,
              phone: true,
              user: { select: { email: true } },
            },
          },
        },
        orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
      },
      feeInvoices: {
        where: { institutionId },
        // Explicit legacy-safe select: an `include` would make Prisma request
        // Stage-1 invoice columns (e.g. academicYearId) that do not exist until
        // the additive fee migration is applied, failing with P2022.
        select: {
          id: true,
          institutionId: true,
          invoiceNumber: true,
          title: true,
          totalAmount: true,
          paidAmount: true,
          outstandingAmount: true,
          dueDate: true,
          status: true,
          createdAt: true,
          updatedAt: true,
          items: {
            select: { id: true, invoiceId: true, description: true, amount: true },
          },
          payments: {
            where: { institutionId },
            orderBy: { createdAt: "desc" },
            take: 3,
            select: {
              id: true,
              amount: true,
              paymentMethod: true,
              status: true,
              transactionRef: true,
              createdAt: true,
              receipt: { select: { receiptNumber: true } },
            },
          },
          enrollment: {
            select: {
              academicYear: { select: { id: true, name: true } },
            },
          },
        },
        orderBy: { dueDate: "asc" },
      },
    },
  });

  if (!student) return null;

  const now = new Date();
  const invoices = student.feeInvoices.map((invoice) => ({
    ...invoice,
    displayStatus:
      invoice.outstandingAmount > 0 &&
      new Date(invoice.dueDate) < now &&
      !excludedInvoiceStatuses.includes(invoice.status)
        ? "OVERDUE"
        : invoice.status,
    academicYearName: invoice.enrollment?.academicYear?.name || null,
  }));
  const address = [
    student.addressLine,
    student.city,
    student.state,
    student.postalCode || student.pincode,
  ]
    .filter(Boolean)
    .join(", ");

  return {
    id: student.id,
    fullName:
      student.fullName ||
      [student.firstName, student.lastName].filter(Boolean).join(" "),
    studentId: student.studentUniqueId || student.rollNumber,
    admissionNumber: student.admissionNumber,
    rollNumber: student.rollNumber,
    phone: student.phone,
    address,
    status: student.status,
    academicYear: student.currentAcademicYear,
    class: student.currentClass,
    section: student.currentSectionRel,
    guardians: student.guardianLinks.map((link) => ({
      name: link.guardianAccount.fullName,
      relationship: link.relationship,
      phone: link.guardianAccount.phone,
      alternatePhone: null,
      email: link.guardianAccount.user?.email || null,
    })),
    invoices,
  };
}
