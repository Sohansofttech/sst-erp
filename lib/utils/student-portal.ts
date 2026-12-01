/**
 * Shared normalization, projection, and sanitization helpers for Student Portal
 * profile, academic context, and fee displays.
 *
 * Strictly ensures placeholder strings ("TO BE UPDATED", "TBG", "NA", blank)
 * become `null` / "Not updated" instead of rendering fake defaults or raw garbage,
 * and strips internal-only finance/admin fields before returning student payloads.
 */

const PLACEHOLDER_VALUES = new Set([
  "na",
  "n/a",
  "tbg",
  "tbd",
  "to be updated",
  "not updated",
  "not available",
  "none",
  "null",
  "undefined",
  "-",
  "--",
]);

const INTERNAL_FINANCE_KEYS = new Set([
  "paidToPrincipal",
  "paid_to_principal",
  "principalAmount",
  "principalShare",
  "principalAllocation",
  "settlementSplit",
  "actorUserId",
  "adminUserId",
]);

export function cleanPortalText(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") {
    const str = String(value).trim();
    if (!str) return null;
    return PLACEHOLDER_VALUES.has(str.toLowerCase()) ? null : str;
  }
  const trimmed = value.trim();
  if (!trimmed) return null;
  return PLACEHOLDER_VALUES.has(trimmed.toLowerCase()) ? null : trimmed;
}

export function formatPortalValue(
  value: unknown,
  fallback = "Not updated"
): string {
  return cleanPortalText(value) ?? fallback;
}

export function isValidImageUrl(url: unknown): string | null {
  const cleaned = cleanPortalText(url);
  if (!cleaned) return null;
  if (
    cleaned.startsWith("https://") ||
    cleaned.startsWith("http://") ||
    cleaned.startsWith("/") ||
    cleaned.startsWith("data:image/")
  ) {
    return cleaned;
  }
  return null;
}

export function toValidDateIso(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  const cleaned = cleanPortalText(value);
  if (!cleaned) return null;
  const parsed = new Date(cleaned);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

export function amountInWordsINR(amount: number): string {
  const safeAmount = Number(amount);
  if (!Number.isFinite(safeAmount) || safeAmount <= 0) {
    return "Zero Rupees";
  }

  const ones = [
    "",
    "One",
    "Two",
    "Three",
    "Four",
    "Five",
    "Six",
    "Seven",
    "Eight",
    "Nine",
    "Ten",
    "Eleven",
    "Twelve",
    "Thirteen",
    "Fourteen",
    "Fifteen",
    "Sixteen",
    "Seventeen",
    "Eighteen",
    "Nineteen",
  ];
  const tens = [
    "",
    "",
    "Twenty",
    "Thirty",
    "Forty",
    "Fifty",
    "Sixty",
    "Seventy",
    "Eighty",
    "Ninety",
  ];
  const twoDigits = (n: number) =>
    n < 20 ? ones[n] : `${tens[Math.floor(n / 10)]}${n % 10 ? ` ${ones[n % 10]}` : ""}`;
  const threeDigits = (n: number) =>
    n >= 100
      ? `${ones[Math.floor(n / 100)]} Hundred${n % 100 ? " " : ""}${twoDigits(n % 100)}`
      : twoDigits(n);

  const totalPaise = Math.round(safeAmount * 100);
  const whole = Math.floor(totalPaise / 100);
  const paise = totalPaise % 100;
  if (whole === 0) {
    return paise > 0 ? `Rupees Zero and ${twoDigits(paise)} Paise Only` : "Zero Rupees";
  }

  let result = "";
  const crore = Math.floor(whole / 10000000);
  const lakh = Math.floor((whole % 10000000) / 100000);
  const thousand = Math.floor((whole % 100000) / 1000);
  const remainder = whole % 1000;
  if (crore) result += `${threeDigits(crore)} Crore `;
  if (lakh) result += `${threeDigits(lakh)} Lakh `;
  if (thousand) result += `${threeDigits(thousand)} Thousand `;
  if (remainder) result += threeDigits(remainder);

  return `Rupees ${result.trim()}${paise ? ` and ${twoDigits(paise)} Paise` : ""} Only`;
}

export function resolveActiveStudentEnrollment<
  T extends {
    id?: string | null;
    status?: string | null;
    divisionId?: string | null;
    isPrimary?: boolean | null;
    semester?: number | null;
    section?: string | null;
    enrolledDate?: Date | string | null;
    course?: any;
    academicYear?: any;
    class?: any;
    division?: any;
  }
>(enrollments: T[] | null | undefined, requestedDivisionId?: string | null): T | null {
  if (!Array.isArray(enrollments) || enrollments.length === 0) {
    return null;
  }

  const sorted = [...enrollments].sort((a, b) => {
    const primaryDiff = (b.isPrimary ? 1 : 0) - (a.isPrimary ? 1 : 0);
    if (primaryDiff !== 0) return primaryDiff;
    const semDiff = (b.semester ?? 0) - (a.semester ?? 0);
    if (semDiff !== 0) return semDiff;
    const dateA = a.enrolledDate ? new Date(a.enrolledDate).getTime() : 0;
    const dateB = b.enrolledDate ? new Date(b.enrolledDate).getTime() : 0;
    return dateB - dateA;
  });

  if (requestedDivisionId) {
    const divisionMatch = sorted.find(
      (e) => e.status === "ACTIVE" && e.divisionId === requestedDivisionId
    );
    if (divisionMatch) return divisionMatch;
  }

  return (
    sorted.find((e) => e.status === "ACTIVE" && e.isPrimary) ||
    sorted.find((e) => e.status === "ACTIVE") ||
    sorted[0] ||
    null
  );
}

export function extractFatherName(
  student: any
): string | null {
  const directFather = cleanPortalText(student?.fatherName);
  if (directFather) return directFather;

  const links = Array.isArray(student?.guardianLinks) ? student.guardianLinks : [];
  const verifiedLinks = links.filter((gl: any) => gl?.isVerified !== false);

  const fatherLink =
    verifiedLinks.find(
      (gl: any) =>
        String(gl?.relationship || gl?.guardianAccount?.relationship || "").toUpperCase() ===
        "FATHER"
    ) || null;

  if (fatherLink?.guardianAccount?.fullName) {
    return cleanPortalText(fatherLink.guardianAccount.fullName);
  }

  return null;
}

export function buildStudentProfileProjection(
  student: any,
  institutionOverride?: any,
  requestedDivisionId?: string | null
) {
  const inst = institutionOverride || student?.institution || null;
  const activeEnrollment = resolveActiveStudentEnrollment(
    student?.enrollments,
    requestedDivisionId
  );

  const fullName =
    cleanPortalText(student?.fullName) ||
    cleanPortalText(student?.user?.fullName) ||
    cleanPortalText([student?.firstName, student?.lastName].filter(Boolean).join(" "));

  const course = activeEnrollment?.course || student?.currentCourse || null;
  const academicYear =
    activeEnrollment?.academicYear || student?.currentAcademicYear || null;
  const classObj = activeEnrollment?.class || student?.currentClass || null;
  const divisionObj = activeEnrollment?.division || student?.currentDivision || null;
  const departmentObj = student?.currentDepartment || null;

  const courseName = cleanPortalText(course?.name);
  const courseCode = cleanPortalText(course?.code);
  const academicYearName = cleanPortalText(academicYear?.name);
  const className = cleanPortalText(classObj?.name);
  const section =
    cleanPortalText(activeEnrollment?.section) ||
    cleanPortalText(student?.currentSection);
  const semester =
    activeEnrollment?.semester ??
    (typeof student?.currentSemester === "number" ? student.currentSemester : null);

  const rawDob = student?.dateOfBirth || student?.dob || null;
  const rawAdmissionDate = student?.admissionDate || null;

  const addressParts = [
    cleanPortalText(student?.addressLine),
    cleanPortalText(student?.city),
    cleanPortalText(student?.state),
    cleanPortalText(student?.postalCode || student?.pincode),
  ].filter(Boolean);

  return {
    id: student?.id ?? null,
    institutionId: student?.institutionId ?? inst?.id ?? null,
    institutionName: cleanPortalText(inst?.name),
    institutionCode: cleanPortalText(inst?.code),
    fullName,
    firstName: cleanPortalText(student?.firstName),
    lastName: cleanPortalText(student?.lastName),
    photoUrl: isValidImageUrl(student?.user?.avatarUrl ?? student?.photoUrl),
    admissionNumber: cleanPortalText(student?.admissionNumber),
    rollNumber: cleanPortalText(student?.rollNumber),
    studentUniqueId: cleanPortalText(student?.studentUniqueId),
    fatherName: extractFatherName(student),
    phone: cleanPortalText(student?.phone) || cleanPortalText(student?.user?.phone),
    email: cleanPortalText(student?.email) || cleanPortalText(student?.user?.email),
    institutionalEmail:
      cleanPortalText(student?.institutionalEmail) ||
      cleanPortalText(student?.user?.email) ||
      cleanPortalText(student?.email),
    dateOfBirth: toValidDateIso(rawDob),
    admissionDate: toValidDateIso(rawAdmissionDate),
    gender: cleanPortalText(student?.gender),
    bloodGroup: cleanPortalText(student?.bloodGroup),
    category: cleanPortalText(student?.category),
    emergencyPhone: cleanPortalText(student?.emergencyPhone),
    emergencyContact: cleanPortalText(student?.emergencyContact),
    addressLine: cleanPortalText(student?.addressLine),
    city: cleanPortalText(student?.city),
    state: cleanPortalText(student?.state),
    postalCode: cleanPortalText(student?.postalCode || student?.pincode),
    fullAddress: addressParts.length > 0 ? addressParts.join(", ") : null,
    batch: cleanPortalText(student?.batch),
    status: cleanPortalText(student?.status),
    enrolledCourse: courseName || courseCode || null,
    courseCode,
    courseName,
    departmentName: cleanPortalText(departmentObj?.name) || cleanPortalText(course?.department),
    academicYear: academicYearName,
    className,
    semester,
    section,
    divisionName: cleanPortalText(divisionObj?.name),
    divisionCode: cleanPortalText(divisionObj?.code),
    activeEnrollmentId: activeEnrollment?.id ?? null,
  };
}

export interface StudentConcessionItem {
  id: string;
  invoiceId: string;
  invoiceNumber: string;
  invoiceTitle: string;
  amount: number;
  reason: string;
  appliedAt: string;
}

export function parseConcessionsFromAuditLogs(
  logs: any[],
  invoices: Array<{ id: string; invoiceNumber: string; title: string }>
): StudentConcessionItem[] {
  const invoiceMap = new Map(invoices.map((inv) => [inv.id, inv]));
  const items: StudentConcessionItem[] = [];

  for (const log of Array.isArray(logs) ? logs : []) {
    const inv = invoiceMap.get(log?.entityId);
    if (!inv || !log?.newValuesJson) continue;
    try {
      const parsed = JSON.parse(log.newValuesJson);
      const amount = Number(parsed?.concessionAmount || 0);
      if (!Number.isFinite(amount) || amount <= 0) continue;
      items.push({
        id: String(log.id),
        invoiceId: inv.id,
        invoiceNumber: inv.invoiceNumber,
        invoiceTitle: inv.title,
        amount,
        reason: cleanPortalText(parsed?.reason) || "Institutional fee concession",
        appliedAt: toValidDateIso(log.createdAt) || new Date().toISOString(),
      });
    } catch {
      // Ignore malformed audit JSON
    }
  }

  return items;
}

function stripForbiddenFeeFields<T extends Record<string, any>>(record: T): T {
  const cleaned: Record<string, any> = {};
  for (const [k, v] of Object.entries(record)) {
    if (!INTERNAL_FINANCE_KEYS.has(k)) {
      cleaned[k] = v;
    }
  }
  return cleaned as T;
}

export function buildStudentFeeProjection(params: {
  institutionName?: string | null;
  institution?: any;
  student?: any;
  invoices: any[];
  payments: any[];
  concessions?: StudentConcessionItem[];
}) {
  const { institutionName, institution, student, invoices, payments } = params;
  const concessions = params.concessions || [];

  const profileSummary = student
    ? buildStudentProfileProjection(student, institution)
    : null;

  const concessionByInvoice = new Map<string, number>();
  for (const c of concessions) {
    concessionByInvoice.set(
      c.invoiceId,
      (concessionByInvoice.get(c.invoiceId) || 0) + Number(c.amount || 0)
    );
  }

  const normalizedInvoices = (Array.isArray(invoices) ? invoices : []).map((inv) => {
    const concessionAmount = concessionByInvoice.get(inv.id) || 0;
    const totalAmount = Number(inv.totalAmount || 0);
    const paidAmount = Number(inv.paidAmount || 0);
    const outstandingAmount = Math.max(0, Number(inv.outstandingAmount ?? totalAmount - paidAmount));
    return stripForbiddenFeeFields({
      id: inv.id,
      invoiceNumber: inv.invoiceNumber,
      title: inv.title,
      totalAmount,
      originalAmount: totalAmount + concessionAmount,
      concessionAmount,
      paidAmount,
      outstandingAmount,
      dueDate: inv.dueDate,
      status: inv.status,
      items: Array.isArray(inv.items)
        ? inv.items.map((item: any) => ({
            id: item.id,
            description: item.description,
            amount: Number(item.amount || 0),
          }))
        : [],
      invoiceDownloadUrl: `/api/student/fees/invoice?invoiceId=${encodeURIComponent(inv.id)}&format=pdf`,
    });
  });

  const normalizedPayments = (Array.isArray(payments) ? payments : []).map((p) => {
    const amount = Number(p.amount || 0);
    const receiptNumber = p.receipt?.receiptNumber || null;
    return stripForbiddenFeeFields({
      id: p.id,
      invoiceId: p.invoiceId,
      invoiceNumber: p.invoice?.invoiceNumber || null,
      invoiceTitle: p.invoice?.title || "Institutional Fee",
      amount,
      amountInWords: amountInWordsINR(amount),
      paymentMethod: p.paymentMethod,
      transactionRef: p.transactionRef,
      status: p.status,
      backendVerified: Boolean(p.backendVerified),
      paidAt: p.verifiedAt || p.createdAt,
      receiptNumber,
      receiptPdfUrl:
        receiptNumber
          ? `/api/student/fees/receipt?receiptNumber=${encodeURIComponent(receiptNumber)}&format=pdf`
          : p.receipt?.pdfUrl || null,
    });
  });

  const totalFees = normalizedInvoices.reduce((sum, inv) => sum + inv.totalAmount, 0);
  const totalPaid = normalizedInvoices.reduce((sum, inv) => sum + inv.paidAmount, 0);
  const totalOutstanding = normalizedInvoices.reduce((sum, inv) => sum + inv.outstandingAmount, 0);
  const totalConcessions = concessions.reduce((sum, c) => sum + Number(c.amount || 0), 0);
  const grossFees = totalFees + totalConcessions;

  const nextUnpaidInvoice = normalizedInvoices
    .filter((inv) => inv.outstandingAmount > 0 && inv.dueDate)
    .sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime())[0];

  return {
    institutionName:
      cleanPortalText(institution?.name) ||
      cleanPortalText(institutionName) ||
      profileSummary?.institutionName ||
      null,
    studentContext: profileSummary
      ? {
          id: profileSummary.id,
          fullName: profileSummary.fullName,
          rollNumber: profileSummary.rollNumber,
          admissionNumber: profileSummary.admissionNumber,
          enrolledCourse: profileSummary.enrolledCourse,
          courseCode: profileSummary.courseCode,
          academicYear: profileSummary.academicYear,
          className: profileSummary.className,
          semester: profileSummary.semester,
          section: profileSummary.section,
          institutionName: profileSummary.institutionName,
        }
      : null,
    summary: {
      totalFees,
      grossFees,
      totalConcessions,
      totalPaid,
      totalOutstanding,
      nextDueDate: nextUnpaidInvoice ? toValidDateIso(nextUnpaidInvoice.dueDate) : null,
    },
    concessions,
    invoices: normalizedInvoices,
    payments: normalizedPayments,
  };
}
