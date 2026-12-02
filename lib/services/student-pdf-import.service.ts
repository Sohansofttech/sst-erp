import { createHash } from "crypto";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import db from "@/lib/db";
import { recordAuditLog } from "@/lib/services/institution-admin.service";
import { isMissingPdfValue, type PdfStudentRow } from "@/lib/student-pdf-import";

const text = z.string().max(2000);
export const pdfStudentRowsSchema = z.array(z.object({
  page: z.number().int().min(1).max(200),
  name: text,
  rollNumber: text,
  admissionNumber: text,
  sourceAdmission: text,
  phone: text,
  dateOfBirth: text,
  fatherName: text,
  course: text,
  academicFee: text,
  feePaid: text,
  feeBalance: text,
  paidToPrincipal: text,
  photoFragment: text,
})).min(1).max(5000);

export async function getPdfStudentImportSchemaIssue(): Promise<string | null> {
  const columns = await db.$queryRaw<Array<{ column_name: string; is_nullable: string; column_default: string | null }>>`
    SELECT column_name, is_nullable, column_default
    FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'students'
      AND column_name IN ('dateOfBirth', 'gender')
  `;
  const birth = columns.find((column) => column.column_name === "dateOfBirth");
  const gender = columns.find((column) => column.column_name === "gender");
  if (!birth || !gender) throw new Error("Student demographic columns could not be inspected.");
  if (birth.is_nullable !== "YES" || gender.is_nullable !== "YES" || gender.column_default !== null) {
    return "Import unavailable: the database requires a birth date or assigns a default gender. Apply the 20261202_student_optional_demographics migration before importing.";
  }
  const approvalSchema = await db.$queryRaw<Array<{ table_name: string; column_name: string }>>`
    SELECT table_name, column_name FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND ((table_name = 'student_import_jobs' AND column_name IN ('submittedForApprovalAt', 'submittedByUserId', 'approvalSummaryStatus'))
        OR (table_name IN ('student_import_records', 'email_outbox_jobs') AND column_name = 'id'))
  `;
  if (approvalSchema.length !== 5) {
    return "Import unavailable: the student import approval schema is missing. Review and apply the required approval migrations before importing.";
  }
  return null;
}

type Status = "valid" | "skipped" | "failed";
type ExistingStudent = { fullName: string | null; firstName: string; lastName: string; rollNumber: string; admissionNumber: string };
type Course = { id: string; name: string; code: string };
export type PdfStudentResult = {
  row: PdfStudentRow;
  status: Status;
  issues: string[];
  warnings: string[];
  mapped: { rollNumber: string; admissionNumber: string; phone: string | null; dateOfBirth: string | null; courseId: string | null };
};

function normalized(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

function provisionalId(name: string, field: "R" | "A"): string {
  const hash = createHash("sha256").update(normalized(name)).digest("hex").slice(0, 24).toUpperCase();
  return `PDF-TEMP-${field}-${hash}`;
}

function dateFromPdf(value: string): { date: string | null; warning?: string } {
  if (isMissingPdfValue(value)) return { date: null };
  const match = value.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!match) return { date: null, warning: "Birth date format could not be verified; not saved." };
  const first = Number(match[1]);
  const second = Number(match[2]);
  if (first <= 12 && second <= 12 && first !== second) {
    return { date: null, warning: "Birth date is ambiguous (day/month); not saved." };
  }
  const day = first > 12 ? first : second > 12 ? second : first;
  const month = first > 12 ? second : second > 12 ? first : second;
  const year = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return { date: null, warning: "Invalid birth date; not saved." };
  }
  return { date: date.toISOString().slice(0, 10) };
}

export async function validatePdfStudents(institutionId: string, rows: PdfStudentRow[], includePending = true): Promise<PdfStudentResult[]> {
  return validatePdfStudentsWithClient(db, institutionId, rows, includePending);
}

async function validatePdfStudentsWithClient(client: Prisma.TransactionClient, institutionId: string, rows: PdfStudentRow[], includePending = true): Promise<PdfStudentResult[]> {
  const [existing, pending, courses] = await Promise.all([
    client.student.findMany({
      where: { institutionId },
      select: { fullName: true, firstName: true, lastName: true, rollNumber: true, admissionNumber: true },
    }),
    includePending ? client.studentImportRecord.findMany({
      where: { institutionId, operation: "CREATE", approvalStatus: { in: ["DRAFT", "PENDING_APPROVAL"] } },
      select: { fullName: true, rollNumber: true, admissionNumber: true },
    }) : Promise.resolve([]),
    client.course.findMany({ where: { institutionId }, select: { id: true, name: true, code: true } }),
  ]);
  return classifyPdfStudents(rows, [
    ...existing,
    ...pending.map((record) => ({ ...record, firstName: "", lastName: "" })),
  ], courses);
}

export function classifyPdfStudents(rows: PdfStudentRow[], existing: ExistingStudent[], courses: Course[]): PdfStudentResult[] {
  const count = (values: string[]) => {
    const result = new Map<string, number>();
    for (const value of values.filter(Boolean)) result.set(value, (result.get(value) ?? 0) + 1);
    return result;
  };
  const nameCounts = count(rows.map((row) => normalized(row.name)));
  const admissionCounts = count(rows.map((row) => isMissingPdfValue(row.admissionNumber) ? "" : normalized(row.admissionNumber)));
  const rollCounts = count(rows.map((row) => isMissingPdfValue(row.rollNumber) ? "" : normalized(row.rollNumber)));

  return rows.map((row) => {
    const name = normalized(row.name);
    const roll = isMissingPdfValue(row.rollNumber) ? provisionalId(row.name, "R") : row.rollNumber.trim();
    const admission = isMissingPdfValue(row.admissionNumber) ? provisionalId(row.name, "A") : row.admissionNumber.trim();
    const issues: string[] = [];
    const warnings: string[] = [];
    if (!name) issues.push("Student name is required.");
    if ((nameCounts.get(name) ?? 0) > 1) issues.push("Repeated name in the PDF; identity must be reconciled before import.");
    if (!isMissingPdfValue(row.admissionNumber) && (admissionCounts.get(normalized(row.admissionNumber)) ?? 0) > 1) {
      issues.push("Admission number occurs on multiple PDF rows; identity must be reconciled.");
    }
    if (!isMissingPdfValue(row.rollNumber) && (rollCounts.get(normalized(row.rollNumber)) ?? 0) > 1) {
      issues.push("Roll number occurs on multiple PDF rows; identity must be reconciled.");
    }
    const matchesById = existing.filter((student) =>
      normalized(student.rollNumber) === normalized(roll) || normalized(student.admissionNumber) === normalized(admission));
    const matchesByName = existing.filter((student) =>
      normalized(student.fullName || `${student.firstName} ${student.lastName}`) === name);
    let status: Status = issues.length ? "failed" : "valid";
    if (!issues.length && matchesById.length) {
      if (matchesById.every((student) => normalized(student.fullName || `${student.firstName} ${student.lastName}`) === name)) {
        status = "skipped";
        issues.push("Student with this identifier already exists or is awaiting approval.");
      } else {
        status = "failed";
        issues.push("Identifier belongs to a different existing or staged student.");
      }
    } else if (!issues.length && matchesByName.length) {
      status = "failed";
      issues.push("An existing or staged student has the same name; identity must be reconciled.");
    }

    if (isMissingPdfValue(row.rollNumber)) warnings.push("Provisional roll number generated.");
    if (isMissingPdfValue(row.admissionNumber)) warnings.push("Provisional admission number generated.");
    const phone = row.phone.trim();
    const validPhone = !phone || /^\+?[0-9\s()-]{7,18}$/.test(phone);
    if (!validPhone) warnings.push("Phone number could not be verified; not saved.");
    const birth = dateFromPdf(row.dateOfBirth);
    if (birth.warning) warnings.push(birth.warning);
    const matchingCourses = isMissingPdfValue(row.course) ? [] : courses.filter((course) =>
      normalized(course.name) === normalized(row.course) || normalized(course.code) === normalized(row.course));
    if (!isMissingPdfValue(row.course) && matchingCourses.length !== 1) {
      warnings.push("Course has no unique match in this institution; not assigned.");
    }
    if (!isMissingPdfValue(row.fatherName)) warnings.push("Father's name not saved: guardian contact details are not identified.");
    if (row.photoFragment) warnings.push("Photo URL is clipped in the PDF; not saved.");
    return {
      row, status, issues, warnings,
      mapped: {
        rollNumber: roll, admissionNumber: admission, phone: validPhone && phone ? phone : null,
        dateOfBirth: birth.date, courseId: matchingCourses.length === 1 ? matchingCourses[0].id : null,
      },
    };
  });
}

export async function importPdfStudents(institutionId: string, rows: PdfStudentRow[], actorUserId: string) {
  return db.$transaction(async (tx) => {
    const institutions = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM institutions WHERE id::text = ${institutionId}::text FOR UPDATE
    `;
    if (!institutions.length) throw new Error("The authenticated institution is unavailable.");
    const results = await validatePdfStudentsWithClient(tx, institutionId, rows);
    const submitted = results.filter((result) => result.status === "valid").length;
    const skipped = results.filter((result) => result.status === "skipped").length;
    const failed = results.filter((result) => result.status === "failed").length;
    if (!submitted) return { submitted, skipped, failed, results };
    const now = new Date();
    const job = await tx.studentImportJob.create({
      data: {
        institutionId, actorUserId, fileName: "Student PDF", fileType: "PDF",
        status: failed ? "PARTIAL" : "COMPLETED", totalRows: rows.length, processedRows: rows.length,
        successCount: submitted, skippedCount: skipped, failedCount: failed, completedAt: now,
        submittedForApprovalAt: now, submittedByUserId: actorUserId, approvalSummaryStatus: "PENDING_APPROVAL",
      },
    });
    await tx.studentImportRecord.createMany({
      data: results.flatMap(({ row, mapped, status }, index) => status !== "valid" ? [] : [{
        institutionId, importJobId: job.id, rowNumber: index + 1, operation: "CREATE",
        approvalStatus: "PENDING_APPROVAL", submittedAt: now, submittedByUserId: actorUserId,
        fullName: row.name.trim().replace(/\s+/g, " "), rollNumber: mapped.rollNumber,
        admissionNumber: mapped.admissionNumber, phone: mapped.phone, gender: null,
        dateOfBirth: mapped.dateOfBirth ? new Date(`${mapped.dateOfBirth}T00:00:00Z`) : null,
        courseId: mapped.courseId,
      }]),
    });
    await recordAuditLog(tx, {
      institutionId, actorUserId, action: "STUDENTS_BULK_IMPORT_SUBMITTED_FOR_APPROVAL",
      entityType: "STUDENT_IMPORT_JOB", entityId: job.id,
      newValuesJson: JSON.stringify({ submittedCount: submitted, skippedCount: skipped, failedCount: failed, source: "PDF" }),
    });
    return { submitted, skipped, failed, results };
  }, { timeout: 30000 });
}
