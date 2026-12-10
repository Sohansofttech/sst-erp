import crypto from "crypto";
import { Prisma, PrismaClient } from "@prisma/client";
import type { ApplyResult, ImportPlan, MappedFeeRow, PlannedFeeRow, SheetImportConfig } from "./types";
import { reconcileImportedFee, parseImportedFeeAmount } from "./reconcile";
import { studentNamePhoneKey } from "@/lib/services/student-import-identity";

export interface AcademicContext {
  academicYearId?: string | null;
  divisionId?: string | null;
  courseId?: string | null;
  classId?: string | null;
  sectionId?: string | null;
}

export interface ApplyParams {
  institutionId: string;
  actorUserId: string;
  config: SheetImportConfig;
  plan: ImportPlan;
  academicContext?: AcademicContext;
  mode?: "INVOICE_ONLY" | "INVOICE_WITH_PAYMENTS";
}

interface StudentMatchResult {
  studentId: string;
  isNew: boolean;
  matchedBy: "ADMISSION_NUMBER" | "ROLL_NUMBER" | "NAME_PHONE" | "STUDENT_UNIQUE_ID";
}

interface InvoiceData {
  studentId: string;
  academicYearId: string;
  divisionId?: string | null;
  classId?: string | null;
  totalAmount: Prisma.Decimal;
  dueDate: Date;
  invoiceNumber: string;
  title: string;
  items: { description: string; amount: Prisma.Decimal }[];
}

interface ReceiptData {
  studentId: string;
  invoiceId: string;
  receiptNumber: string;
  amount: Prisma.Decimal;
  paymentMode: string;
  refDate: Date;
  referenceNo?: string;
}

interface ExpenseData {
  vendorName: string;
  title: string;
  amount: Prisma.Decimal;
  expenseDate: Date;
  referenceNumber?: string;
  paymentMode?: string;
}

function generateInvoiceNumber(institutionId: string, year: number, sequence: number): string {
  return `INV-${year}-${String(sequence).padStart(4, "0")}`;
}

function generateReceiptNumber(institutionId: string, year: number, sequence: number): string {
  return `REC-${year}-${String(sequence).padStart(4, "0")}`;
}

async function getNextInvoiceSequence(tx: Prisma.TransactionClient, institutionId: string, year: number): Promise<number> {
  const result = await tx.$queryRaw<{ seq: bigint }[]>`
    SELECT COALESCE(MAX(CAST(SUBSTRING("invoiceNumber" FROM 'INV-\d{4}-(\d+)') AS INTEGER)), 0) as seq
    FROM "fee_invoices"
    WHERE "institutionId" = ${institutionId} AND "invoiceNumber" LIKE ${`INV-${year}-%`}
  `;
  return Number(result[0]?.seq || 0) + 1;
}

async function getNextReceiptSequence(tx: Prisma.TransactionClient, institutionId: string, year: number): Promise<number> {
  const result = await tx.$queryRaw<{ seq: bigint }[]>`
    SELECT COALESCE(MAX(CAST(SUBSTRING("receiptNumber" FROM 'REC-\d{4}-(\d+)') AS INTEGER)), 0) as seq
    FROM "fee_receipts"
    WHERE "institutionId" = ${institutionId} AND "receiptNumber" LIKE ${`REC-${year}-%`}
  `;
  return Number(result[0]?.seq || 0) + 1;
}

async function findOrCreateStudent(
  tx: Prisma.TransactionClient,
  institutionId: string,
  row: MappedFeeRow,
  academicContext: AcademicContext | undefined
): Promise<StudentMatchResult> {
  const admissionNumber = row.admissionNumber.trim();
  const rollNumber = row.rollNumber.trim();
  const studentUniqueId = row.studentUniqueId?.trim();
  const fullName = row.fullName.trim();
  const phone = row.phone?.trim();
  const email = row.email?.trim();
  const dateOfBirth = row.dateOfBirth ? new Date(row.dateOfBirth) : null;
  const gender = row.gender ? (row.gender.toUpperCase() as "MALE" | "FEMALE" | "OTHER") : null;

  // 1. Try exact admission number match
  if (admissionNumber) {
    const existing = await tx.student.findFirst({
      where: { institutionId, admissionNumber: { equals: admissionNumber, mode: "insensitive" } },
      select: { id: true, admissionNumber: true, rollNumber: true },
    });
    if (existing) {
      return { studentId: existing.id, isNew: false, matchedBy: "ADMISSION_NUMBER" };
    }
  }

  // 2. Try roll number match
  if (rollNumber) {
    const existing = await tx.student.findFirst({
      where: { institutionId, rollNumber: { equals: rollNumber, mode: "insensitive" } },
      select: { id: true, admissionNumber: true, rollNumber: true },
    });
    if (existing) {
      return { studentId: existing.id, isNew: false, matchedBy: "ROLL_NUMBER" };
    }
  }

  // 3. Try studentUniqueId match
  if (studentUniqueId) {
    const existing = await tx.student.findFirst({
      where: { institutionId, studentUniqueId: { equals: studentUniqueId, mode: "insensitive" } },
      select: { id: true, admissionNumber: true, rollNumber: true },
    });
    if (existing) {
      return { studentId: existing.id, isNew: false, matchedBy: "STUDENT_UNIQUE_ID" };
    }
  }

  // 4. Try name + phone match
  const identityKey = studentNamePhoneKey(fullName, phone);
  if (identityKey) {
    const candidates = await tx.student.findMany({
      where: { institutionId, phone: { not: null } },
      select: { id: true, fullName: true, firstName: true, lastName: true, phone: true },
    });
    for (const candidate of candidates) {
      const candidateName = candidate.fullName || `${candidate.firstName || ""} ${candidate.lastName || ""}`;
      if (studentNamePhoneKey(candidateName, candidate.phone) === identityKey) {
        return { studentId: candidate.id, isNew: false, matchedBy: "NAME_PHONE" };
      }
    }
  }

  // 5. Create new student
  const academicYearId = academicContext?.academicYearId;
  const courseId = academicContext?.courseId;
  const classId = academicContext?.classId;
  const sectionId = academicContext?.sectionId;
  const divisionId = academicContext?.divisionId;

  // Generate roll number if not provided
  let finalRollNumber = rollNumber;
  if (!finalRollNumber) {
    const year = new Date().getFullYear();
    const studentCount = await tx.student.count({ where: { institutionId } });
    finalRollNumber = `ROLL-${year}-${String(studentCount + 1).padStart(4, "0")}`;
    // Ensure uniqueness
    for (let attempt = 0; attempt < 10; attempt++) {
      const dup = await tx.student.findFirst({
        where: { institutionId, rollNumber: finalRollNumber },
        select: { id: true },
      });
      if (!dup) break;
      finalRollNumber = `ROLL-${year}-${String(studentCount + attempt + 2).padStart(4, "0")}`;
    }
  }

  // Generate admission number if not provided
  let finalAdmissionNumber = admissionNumber;
  if (!finalAdmissionNumber) {
    const year = new Date().getFullYear();
    const studentCount = await tx.student.count({ where: { institutionId } });
    finalAdmissionNumber = `ADM-${year}-${String(studentCount + 1).padStart(4, "0")}`;
  }

  const studentId = crypto.randomUUID();

  await tx.$executeRaw`
    INSERT INTO students (
      "id", "institutionId", "userId", "firstName", "lastName", "fullName",
      "email", "rollNumber", "admissionNumber", "phone", "gender", "status",
      "dateOfBirth", "currentCourseId", "currentAcademicYearId",
      "currentClassId", "currentSectionId", "currentDivisionId",
      "addressLine", "city", "state", "postalCode", "batch",
      "currentSemester", "currentSection", "createdAt", "updatedAt"
    ) VALUES (
      ${studentId}, ${institutionId}, NULL,
      ${fullName.split(" ")[0] || fullName},
      ${fullName.split(" ").slice(1).join(" ") || ""},
      ${fullName},
      ${email || null}, ${finalRollNumber}, ${finalAdmissionNumber}, ${phone || null},
      ${gender || "OTHER"}, 'ACTIVE',
      ${dateOfBirth}, ${courseId}, ${academicYearId},
      ${classId}, ${sectionId}, ${divisionId},
      NULL, NULL, NULL, NULL, ${new Date().getFullYear().toString()},
      1, ${sectionId || "A"}, NOW(), NOW()
    )
  `;

  // Create enrollment if academic context provided
  if (academicYearId && courseId) {
    await tx.$executeRaw`
      INSERT INTO enrollments (
        "id", "institutionId", "studentId", "academicYearId", "courseId",
        "semester", "section", "status", "enrolledDate"
      ) VALUES (
        ${crypto.randomUUID()}, ${institutionId}, ${studentId}, ${academicYearId}, ${courseId},
        1, ${sectionId || "A"}, 'ACTIVE', NOW()
      )
    `;
  }

  return { studentId, isNew: true, matchedBy: "ADMISSION_NUMBER" };
}

async function createFeeInvoice(
  tx: Prisma.TransactionClient,
  institutionId: string,
  data: InvoiceData
): Promise<string> {
  const invoiceId = crypto.randomUUID();
  const outstandingAmount = data.totalAmount; // Initially full amount outstanding

  await tx.$executeRaw`
    INSERT INTO fee_invoices (
      "id", "institutionId", "divisionId", "studentId", "enrollmentId",
      "invoiceNumber", "title", "totalAmount", "paidAmount", "outstandingAmount",
      "dueDate", "status", "createdAt", "updatedAt"
    ) VALUES (
      ${invoiceId}, ${institutionId}, ${data.divisionId}, ${data.studentId}, NULL,
      ${data.invoiceNumber}, ${data.title}, ${data.totalAmount}, ${new Prisma.Decimal(0)},
      ${outstandingAmount}, ${data.dueDate}, 'UNPAID', NOW(), NOW()
    )
  `;

  // Create invoice items
  for (const item of data.items) {
    await tx.$executeRaw`
      INSERT INTO fee_invoice_items ("id", "invoiceId", "description", "amount")
      VALUES (${crypto.randomUUID()}, ${invoiceId}, ${item.description}, ${item.amount})
    `;
  }

  return invoiceId;
}

async function recordOpeningBalance(
  tx: Prisma.TransactionClient,
  institutionId: string,
  assignmentId: string,
  amount: Prisma.Decimal,
  actorUserId: string
): Promise<void> {
  await tx.$executeRaw`
    INSERT INTO student_fee_opening_balances (
      "id", "institutionId", "assignmentId", "amount", "asOfDate",
      "reviewedByUserId", "reviewedAt", "createdAt"
    ) VALUES (
      ${crypto.randomUUID()}, ${institutionId}, ${assignmentId}, ${amount},
      NOW(), ${actorUserId}, NOW(), NOW()
    )
  `;
}

async function createStudentFeeAssignment(
  tx: Prisma.TransactionClient,
  institutionId: string,
  studentId: string,
  academicYearId: string,
  classId: string | null,
  invoiceId: string,
  sourceFeeDetailId: string,
  feeKey: string
): Promise<void> {
  await tx.$executeRaw`
    INSERT INTO student_fee_assignments (
      "id", "institutionId", "institutionUuid", "studentId", "academicYearId",
      "classId", "invoiceId", "sourceFeeDetailId", "feeKey", "createdAt"
    ) VALUES (
      ${crypto.randomUUID()}, ${institutionId}, ${institutionId}::uuid, ${studentId}, ${academicYearId}::uuid,
      ${classId ? `${classId}::uuid` : "NULL"}, ${invoiceId}::uuid, ${sourceFeeDetailId}::uuid, ${feeKey}, NOW()
    )
  `;
}

async function processStudentFeeSheet(
  tx: Prisma.TransactionClient,
  params: ApplyParams,
  createRows: PlannedFeeRow[]
): Promise<{ studentIds: string[]; invoiceIds: string[]; openingBalanceIds: string[] }> {
  const { institutionId, actorUserId, academicContext, config } = params;
  const studentIds: string[] = [];
  const invoiceIds: string[] = [];
  const openingBalanceIds: string[] = [];

  // Get next invoice sequence
  const year = new Date().getFullYear();
  let invoiceSeq = await getNextInvoiceSequence(tx, institutionId, year);

  // Get or create source fee detail records for tracking
  const sourceFeeDetails = new Map<string, string>(); // feeKey -> sourceFeeDetailId

  for (const row of createRows) {
    const data = row.data;
    const feeKey = `${config.sheetName}-${data.admissionNumber || data.rollNumber || data.studentUniqueId || data.fullName}`.slice(0, 100);

    // Create source fee detail record for audit trail
    let sourceFeeDetailId = sourceFeeDetails.get(feeKey);
    if (!sourceFeeDetailId) {
      sourceFeeDetailId = crypto.randomUUID();
      await tx.$executeRaw`
        INSERT INTO student_import_fee_details (
          "id", "institutionId", "studentImportRecordId", "sourceSheet", "sourceRow",
          "academicYearId", "classId", "feeKey", "totalAmount", "suppliedHistoricalPaid",
          "suppliedBalance", "dueDate", "createdAt"
        ) VALUES (
          ${sourceFeeDetailId}::uuid, ${institutionId}::uuid, ${crypto.randomUUID()}::uuid, ${config.sheetName}, ${row.rowNumber},
          ${academicContext?.academicYearId || ""}::uuid, ${academicContext?.classId || ""}::uuid, ${feeKey},
          ${new Prisma.Decimal(data.academicFee || 0)}, ${new Prisma.Decimal(data.paidAmount || 0)},
          ${data.outstandingAmount !== null ? new Prisma.Decimal(data.outstandingAmount) : null},
          ${data.refDate ? new Date(data.refDate) : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)}, NOW()
        )
      `;
      sourceFeeDetails.set(feeKey, sourceFeeDetailId);
    }

    // Find or create student
    const match = await findOrCreateStudent(tx, institutionId, data, academicContext);
    if (match.isNew) studentIds.push(match.studentId);

    // Calculate due date
    const dueDate = data.refDate ? new Date(data.refDate) : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

    // Create invoice
    const invoiceNumber = generateInvoiceNumber(institutionId, year, invoiceSeq++);
    const title = `${config.sheetName} - ${data.fullName} (${data.admissionNumber || data.rollNumber})`;
    const totalAmount = new Prisma.Decimal(data.academicFee || 0);
    const historicalPaid = new Prisma.Decimal(data.paidAmount || 0);

    const invoiceId = await createFeeInvoice(tx, institutionId, {
      studentId: match.studentId,
      academicYearId: academicContext?.academicYearId || "",
      divisionId: academicContext?.divisionId || null,
      classId: academicContext?.classId || null,
      totalAmount,
      dueDate,
      invoiceNumber,
      title,
      items: [{ description: "Academic Fee", amount: totalAmount }],
    });
    invoiceIds.push(invoiceId);

    // Create student fee assignment linking invoice to source
    await createStudentFeeAssignment(
      tx, institutionId, match.studentId,
      academicContext?.academicYearId || "",
      academicContext?.classId || null,
      invoiceId, sourceFeeDetailId, feeKey
    );

    // Record historical paid amount as opening balance (requires admin review)
    if (historicalPaid.greaterThan(0)) {
      await recordOpeningBalance(tx, institutionId, crypto.randomUUID(), historicalPaid, actorUserId);
      openingBalanceIds.push(invoiceId); // Track by invoice for reference
    }
  }

  return { studentIds, invoiceIds, openingBalanceIds };
}

async function processReceiptSheet(
  tx: Prisma.TransactionClient,
  params: ApplyParams,
  createRows: PlannedFeeRow[],
  existingInvoiceMap: Map<string, string> // studentId -> invoiceId
): Promise<{ paymentIds: string[]; receiptIds: string[] }> {
  const { institutionId, actorUserId, config } = params;
  const paymentIds: string[] = [];
  const receiptIds: string[] = [];

  const year = new Date().getFullYear();
  let receiptSeq = await getNextReceiptSequence(tx, institutionId, year);

  for (const row of createRows) {
    const data = row.data;

    // Find student by admission/roll/name+phone
    let studentId = row.matchedStudentId;
    if (!studentId) {
      const match = await findOrCreateStudent(tx, institutionId, data, undefined);
      studentId = match.studentId;
    }

    // Find the relevant invoice for this student
    let invoiceId = existingInvoiceMap.get(studentId);
    if (!invoiceId) {
      const invoice = await tx.feeInvoice.findFirst({
        where: { institutionId, studentId, status: { notIn: ["PAID", "CANCELLED", "VOID"] } },
        orderBy: { dueDate: "asc" },
        select: { id: true },
      });
      if (invoice) {
        invoiceId = invoice.id;
        existingInvoiceMap.set(studentId, invoiceId);
      }
    }

    if (!invoiceId) {
      // No invoice found - skip this receipt
      continue;
    }

    const amount = new Prisma.Decimal(data.paidAmount || 0);
    if (amount.lessThanOrEqualTo(0)) continue;

    const receiptNumber = data.receiptNumber?.trim() || generateReceiptNumber(institutionId, year, receiptSeq++);
    const refDate = data.refDate ? new Date(data.refDate) : new Date();
    const paymentMode = data.paymentMode || "UNKNOWN";
    const referenceNo = data.referenceNo?.trim() || null;

    // Check for duplicate receipt
    const existingReceipt = await tx.feeReceipt.findFirst({
      where: { institutionId, receiptNumber },
      select: { id: true },
    });
    if (existingReceipt) {
      continue; // Skip duplicate
    }

    // Create payment record
    const paymentId = crypto.randomUUID();
    await tx.$executeRaw`
      INSERT INTO fee_payments (
        "id", "institutionId", "invoiceId", "studentId",
        "amount", "paymentMethod", "transactionRef", "gatewayOrderId",
        "gatewaySignature", "status", "verifiedAt", "backendVerified", "createdAt"
      ) VALUES (
        ${paymentId}::uuid, ${institutionId}::uuid, ${invoiceId}::uuid, ${studentId}::uuid,
        ${amount}, ${paymentMode}, ${referenceNo || crypto.randomUUID()}, NULL,
        NULL, 'SUCCESS', NOW(), true, NOW()
      )
    `;
    paymentIds.push(paymentId);

    // Create receipt
    const receiptId = crypto.randomUUID();
    await tx.$executeRaw`
      INSERT INTO fee_receipts (
        "id", "institutionId", "feePaymentId", "receiptNumber",
        "issuedDate", "amountPaid", "paymentMode", "pdfUrl", "createdAt"
      ) VALUES (
        ${receiptId}::uuid, ${institutionId}::uuid, ${paymentId}::uuid, ${receiptNumber},
        ${refDate}, ${amount}, ${paymentMode}, NULL, NOW()
      )
    `;
    receiptIds.push(receiptId);

    // Update invoice paid/outstanding amounts
    await tx.$executeRaw`
      UPDATE fee_invoices
      SET "paidAmount" = "paidAmount" + ${amount},
          "outstandingAmount" = "outstandingAmount" - ${amount},
          "status" = CASE
            WHEN "outstandingAmount" - ${amount} <= 0 THEN 'PAID'
            ELSE 'PARTIAL'
          END,
          "updatedAt" = NOW()
      WHERE id = ${invoiceId}::uuid
    `;
  }

  return { paymentIds, receiptIds };
}

async function processExpenseSheet(
  tx: Prisma.TransactionClient,
  params: ApplyParams,
  createRows: PlannedFeeRow[]
): Promise<number> {
  const { institutionId, actorUserId, config } = params;
  let created = 0;

  for (const row of createRows) {
    const data = row.data;
    const amount = new Prisma.Decimal(data.expenseAmount || 0);
    if (amount.lessThanOrEqualTo(0)) continue;

    const vendorName = data.vendorName.trim();
    const title = data.expenseReferenceNumber || vendorName;
    const expenseDate = data.expenseDate ? new Date(data.expenseDate) : new Date();
    const referenceNumber = data.expenseReferenceNumber?.trim() || null;

    // Find or create vendor
    let vendor = await tx.expenseVendor.findFirst({
      where: { institutionId, name: { equals: vendorName, mode: "insensitive" } },
      select: { id: true },
    });
    if (!vendor) {
      vendor = await tx.expenseVendor.create({
        data: { institutionId, name: vendorName, isActive: true },
      });
    }

    // Check for duplicate
    const existing = await tx.expense.findFirst({
      where: {
        institutionId,
        vendorId: vendor.id,
        expenseDate,
        amount,
        ...(referenceNumber ? { referenceNumber } : {}),
        isArchived: false,
      },
      select: { id: true },
    });
    if (existing) continue;

    await tx.expense.create({
      data: {
        institutionId,
        vendorId: vendor.id,
        title: title.trim() || vendorName,
        amount,
        currency: "INR",
        expenseDate,
        referenceNumber,
        notes: `Imported from ${config.sheetName} worksheet.`,
        status: "PENDING",
        paymentStatus: "UNPAID",
        paymentMode: "UNKNOWN",
        createdBy: actorUserId,
      },
    });
    created++;
  }

  return created;
}

export async function applyFeeImport(client: PrismaClient, params: ApplyParams): Promise<ApplyResult> {
  if (params.mode === "INVOICE_ONLY") {
    throw new Error("INVOICE_ONLY mode is disabled; use INVOICE_WITH_PAYMENTS");
  }
  const { plan } = params;
  const createRows = plan.rows.filter((r) => r.action === "CREATE");
  const skipCount = plan.rows.filter((r) => r.action === "SKIP").length;
  const rejectCount = plan.rows.filter((r) => r.action === "REJECT").length;

  if (createRows.length === 0) {
    return { created: 0, skipped: skipCount, rejected: rejectCount, studentIds: [], invoiceIds: [], paymentIds: [], receiptIds: [] };
  }

  // Group rows by sheet config target
  const studentFeeRows = createRows.filter((r) => params.config.target === "STUDENT_FEE");
  const receiptRows = createRows.filter((r) => params.config.target === "RECEIPT");
  const expenseRows = createRows.filter((r) => params.config.target === "EXPENSE");

  let studentIds: string[] = [];
  let invoiceIds: string[] = [];
  let paymentIds: string[] = [];
  let receiptIds: string[] = [];

  await client.$transaction(async (tx) => {
    const existingInvoiceMap = new Map<string, string>();

    // Build existing invoice map from student fee rows
    for (const row of studentFeeRows) {
      if (row.matchedStudentId) {
        const invoice = await tx.feeInvoice.findFirst({
          where: { institutionId: params.institutionId, studentId: row.matchedStudentId, status: { notIn: ["PAID", "CANCELLED", "VOID"] } },
          orderBy: { dueDate: "asc" },
          select: { id: true },
        });
        if (invoice) existingInvoiceMap.set(row.matchedStudentId, invoice.id);
      }
    }

    // Process STUDENT_FEE sheets (Fee Class XI, Fee Class XII)
    if (studentFeeRows.length > 0) {
      const result = await processStudentFeeSheet(tx, params, studentFeeRows);
      studentIds = result.studentIds;
      invoiceIds = result.invoiceIds;

      // Update invoice map with newly created invoices
      for (const row of studentFeeRows) {
        if (row.matchedStudentId && invoiceIds.length > 0) {
          existingInvoiceMap.set(row.matchedStudentId, invoiceIds[invoiceIds.length - 1]);
        }
      }
    }

    // Process RECEIPT sheets (1st PUC receipts, 2nd PUC receipts) - reconcile without double-counting
    if (receiptRows.length > 0) {
      const result = await processReceiptSheet(tx, params, receiptRows, existingInvoiceMap);
      paymentIds = result.paymentIds;
      receiptIds = result.receiptIds;
    }

    // Process EXPENSE sheet separately
    if (expenseRows.length > 0) {
      await processExpenseSheet(tx, params, expenseRows);
    }
  });

  return {
    created: studentFeeRows.length + receiptRows.length + expenseRows.length,
    skipped: skipCount,
    rejected: rejectCount,
    studentIds,
    invoiceIds,
    paymentIds,
    receiptIds,
  };
}
