import type { Prisma } from "@prisma/client";
import db from "@/lib/db";

export class FeeCollectionError extends Error {
  constructor(message: string, public readonly statusCode: number) {
    super(message);
    this.name = "FeeCollectionError";
  }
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
        include: {
          items: true,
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
