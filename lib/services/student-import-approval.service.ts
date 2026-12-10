import "server-only";
import crypto from "node:crypto";
import { Prisma } from "@prisma/client";
import db from "@/lib/db";
import { signPasswordSetupToken } from "@/lib/auth/jwt";
import {
  getAppBaseUrl,
  getRolePortalLoginUrl,
  sendDirectEmail,
  sendRoleCredentialInvitation,
  type EmailSendResult,
} from "@/lib/services/email.service";
import { recordAuditLog } from "@/lib/services/institution-admin.service";
import { assertStudentRegistrationCapacity } from "@/lib/billing/student-capacity";
import { studentNamePhoneKey } from "@/lib/services/student-import-identity";

export type ApprovalDecision = "APPROVE" | "REJECT";

export interface ImportedStudentApprovalFilters {
  status?: string;
  importJobId?: string;
  operation?: string;
  search?: string;
  take?: number;
}

export interface AdjudicateResultItem {
  recordId: string;
  rollNumber?: string;
  admissionNumber?: string;
  status: "APPROVED" | "REJECTED" | "SKIPPED_ALREADY_DECIDED" | "FAILED";
  accountProvisionStatus?: string | null;
  outboxJobId?: string | null;
  error?: string;
}

function createApprovalValidationError(message: string, statusCode = 400): Error {
  const err = new Error(message);
  err.name = "ValidationError";
  (err as unknown as { statusCode: number }).statusCode = statusCode;
  return err;
}

function splitNameParts(fullName: string): { firstName: string; lastName: string } {
  const parts = fullName.trim().split(/\s+/);
  return {
    firstName: parts[0] || "",
    lastName: parts.slice(1).join(" "),
  };
}

function buildStudentProfileUpdateData(record: {
  changedFieldsJson: string | null;
  fullName: string;
  email: string | null;
  phone: string | null;
  gender: string | null;
  dateOfBirth: Date | null;
  academicYearId: string | null;
  courseId: string | null;
  departmentId: string | null;
  semester: number;
  section: string;
  batch: string | null;
  addressLine: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
}): Prisma.StudentUncheckedUpdateInput {
  let changedFields: unknown;
  try {
    changedFields = JSON.parse(record.changedFieldsJson || "null");
  } catch {
    throw createApprovalValidationError("Imported student update has invalid staged field data.", 409);
  }

  const fieldNames = [
    "fullName",
    "email",
    "phone",
    "gender",
    "dateOfBirth",
    "academicYear",
    "courseCode",
    "department",
    "semester",
    "section",
    "batch",
    "addressLine",
    "city",
    "state",
    "postalCode",
  ];
  if (
    !Array.isArray(changedFields) ||
    changedFields.some((field) => typeof field !== "string" || !fieldNames.includes(field))
  ) {
    throw createApprovalValidationError("Imported student update contains unsupported staged fields.", 409);
  }

  const changed = new Set(changedFields as string[]);
  const updateData: Prisma.StudentUncheckedUpdateInput = {};
  if (changed.has("fullName")) {
    const { firstName, lastName } = splitNameParts(record.fullName);
    updateData.fullName = record.fullName;
    updateData.firstName = firstName;
    updateData.lastName = lastName;
  }
  if (changed.has("email")) updateData.email = record.email;
  if (changed.has("phone")) updateData.phone = record.phone;
  if (changed.has("gender")) updateData.gender = normalizeGender(record.gender);
  if (changed.has("dateOfBirth")) updateData.dateOfBirth = record.dateOfBirth;
  if (changed.has("academicYear")) updateData.currentAcademicYearId = record.academicYearId;
  if (changed.has("courseCode")) updateData.currentCourseId = record.courseId;
  if (changed.has("department")) updateData.currentDepartmentId = record.departmentId;
  if (changed.has("semester")) updateData.currentSemester = record.semester;
  if (changed.has("section")) updateData.currentSection = record.section;
  if (changed.has("batch")) updateData.batch = record.batch;
  if (changed.has("addressLine")) updateData.addressLine = record.addressLine;
  if (changed.has("city")) updateData.city = record.city;
  if (changed.has("state")) updateData.state = record.state;
  if (changed.has("postalCode")) updateData.postalCode = record.postalCode;
  return updateData;
}

function normalizeGender(value?: string | null): "MALE" | "FEMALE" | "OTHER" {
  const raw = (value || "MALE").trim().toUpperCase();
  if (raw === "M" || raw === "MALE") return "MALE";
  if (raw === "F" || raw === "FEMALE") return "FEMALE";
  return "OTHER";
}

async function recalculateJobApprovalSummary(
  tx: Prisma.TransactionClient | typeof db,
  institutionId: string,
  importJobId: string,
) {
  let hasDraft = false;
  let hasPending = false;
  let hasDecided = false;
  let totalCount = 0;

  if (typeof (tx as any).studentImportRecord?.groupBy === "function") {
    const groups = await (tx as any).studentImportRecord.groupBy({
      by: ["approvalStatus"],
      where: { institutionId, importJobId },
      _count: { _all: true },
    });
    for (const g of groups || []) {
      const count = g?._count?._all ?? 0;
      totalCount += count;
      if (count > 0) {
        if (g.approvalStatus === "DRAFT") hasDraft = true;
        else if (g.approvalStatus === "PENDING_APPROVAL") hasPending = true;
        else if (g.approvalStatus === "APPROVED" || g.approvalStatus === "REJECTED") hasDecided = true;
      }
    }
  } else {
    const rows = await tx.studentImportRecord.findMany({
      where: { institutionId, importJobId },
      select: { approvalStatus: true },
    });
    totalCount = rows.length;
    hasDraft = rows.some((r) => r.approvalStatus === "DRAFT");
    hasPending = rows.some((r) => r.approvalStatus === "PENDING_APPROVAL");
    hasDecided = rows.some(
      (r) => r.approvalStatus === "APPROVED" || r.approvalStatus === "REJECTED",
    );
  }

  if (totalCount === 0) return;

  let nextStatus = "NOT_SUBMITTED";
  if (hasPending && hasDecided) {
    nextStatus = "PARTIALLY_REVIEWED";
  } else if (hasPending) {
    nextStatus = "PENDING_APPROVAL";
  } else if (hasDecided && !hasDraft) {
    nextStatus = "REVIEWED";
  } else if (hasDraft && hasDecided) {
    nextStatus = "PARTIALLY_REVIEWED";
  }

  await tx.studentImportJob.update({
    where: { id: importJobId },
    data: { approvalSummaryStatus: nextStatus },
  });
}

export async function listImportedStudentApprovals(
  institutionId: string,
  filters: ImportedStudentApprovalFilters = {},
) {
  const take = Math.min(250, Math.max(1, filters.take ?? 100));
  const statusFilter = (filters.status || "").trim().toUpperCase();
  const operationFilter = (filters.operation || "").trim().toUpperCase();
  const search = (filters.search || "").trim();

  const where: Prisma.StudentImportRecordWhereInput = {
    institutionId,
    ...(statusFilter && statusFilter !== "ALL"
      ? { approvalStatus: statusFilter }
      : { approvalStatus: { in: ["PENDING_APPROVAL", "APPROVED", "REJECTED"] } }),
    ...(operationFilter === "CREATE" || operationFilter === "UPDATE"
      ? { operation: operationFilter }
      : {}),
    ...(filters.importJobId ? { importJobId: filters.importJobId } : {}),
    ...(search
      ? {
          OR: [
            { fullName: { contains: search, mode: "insensitive" } },
            { rollNumber: { contains: search, mode: "insensitive" } },
            { admissionNumber: { contains: search, mode: "insensitive" } },
            { email: { contains: search, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const [records, institution, allCounts, pendingOperationCounts, submittedJobs] = await Promise.all([
    db.studentImportRecord.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { rowNumber: "asc" }],
      take,
      include: {
        importJob: {
          select: {
            id: true,
            fileName: true,
            fileType: true,
            createdAt: true,
            approvalSummaryStatus: true,
          },
        },
        emailJobs: {
          orderBy: { createdAt: "desc" },
          take: 1,
          select: {
            id: true,
            purpose: true,
            status: true,
            attempts: true,
            maxAttempts: true,
            providerUsed: true,
            lastError: true,
            lastAttemptAt: true,
            sentAt: true,
          },
        },
      },
    }),
    db.institution.findUnique({
      where: { id: institutionId },
      select: { id: true, name: true, code: true },
    }),
    db.studentImportRecord.groupBy({
      by: ["approvalStatus"],
      where: { institutionId },
      _count: { _all: true },
    }),
    db.studentImportRecord.groupBy({
      by: ["operation"],
      where: { institutionId, approvalStatus: "PENDING_APPROVAL" },
      _count: { _all: true },
    }),
    db.studentImportJob.findMany({
      where: { institutionId, submittedForApprovalAt: { not: null } },
      orderBy: { submittedForApprovalAt: "desc" },
      take: 20,
      select: {
        id: true,
        fileName: true,
        fileType: true,
        totalRows: true,
        successCount: true,
        submittedForApprovalAt: true,
        submittedByUserId: true,
        approvalSummaryStatus: true,
        createdAt: true,
      },
    }),
  ]);

  const studentIds = Array.from(
    new Set(records.map((r) => r.studentId).filter((id): id is string => Boolean(id))),
  );
  const linkedStudents =
    studentIds.length > 0
      ? await db.student.findMany({
          where: { institutionId, id: { in: studentIds } },
          select: {
            id: true,
            userId: true,
            status: true,
            user: {
              select: {
                id: true,
                isActive: true,
                status: true,
              },
            },
          },
        })
      : [];
  const studentMap = new Map(linkedStudents.map((s) => [s.id, s]));

  const outboxStats = await db.emailOutboxJob.groupBy({
    by: ["status"],
    where: { institutionId },
    _count: { _all: true },
  });

  const approvalCounts = { pending: 0, approved: 0, rejected: 0, draft: 0 };
  for (const row of allCounts) {
    if (row.approvalStatus === "PENDING_APPROVAL") approvalCounts.pending += row._count._all;
    else if (row.approvalStatus === "APPROVED") approvalCounts.approved += row._count._all;
    else if (row.approvalStatus === "REJECTED") approvalCounts.rejected += row._count._all;
    else if (row.approvalStatus === "DRAFT") approvalCounts.draft += row._count._all;
  }

  const emailCounts = { pending: 0, sent: 0, failed: 0 };
  for (const row of outboxStats) {
    if (row.status === "PENDING" || row.status === "PROCESSING") emailCounts.pending += row._count._all;
    else if (row.status === "SENT") emailCounts.sent += row._count._all;
    else if (row.status === "FAILED") emailCounts.failed += row._count._all;
  }

  const sanitizedRecords = records.map((rec) => {
    const stu = rec.studentId ? studentMap.get(rec.studentId) : undefined;
    const latestEmail = rec.emailJobs[0] ?? null;
    return {
      id: rec.id,
      institutionId: rec.institutionId,
      institutionName: institution?.name || "Institution",
      importJobId: rec.importJobId,
      importBatchName: rec.importJob.fileName,
      importFileType: rec.importJob.fileType,
      rowNumber: rec.rowNumber,
      operation: rec.operation,
      approvalStatus: rec.approvalStatus,
      studentId: rec.studentId,
      fullName: rec.fullName,
      rollNumber: rec.rollNumber,
      admissionNumber: rec.admissionNumber,
      email: rec.email,
      phone: rec.phone,
      gender: rec.gender,
      academicYearId: rec.academicYearId,
      academicYearName: rec.academicYearName,
      courseId: rec.courseId,
      courseCode: rec.courseCode,
      departmentId: rec.departmentId,
      departmentName: rec.departmentName,
      semester: rec.semester,
      section: rec.section,
      batch: rec.batch,
      submittedAt: rec.submittedAt,
      reviewedByUserId: rec.reviewedByUserId,
      reviewedByName: rec.reviewedByName,
      reviewedAt: rec.reviewedAt,
      rejectionReason: rec.rejectionReason,
      accountProvisionStatus: rec.accountProvisionStatus,
      studentStatus: stu?.status ?? null,
      hasLinkedAccount: Boolean(stu?.userId),
      linkedAccountActive: Boolean(stu?.user?.isActive),
      latestEmailJob: latestEmail
        ? {
            id: latestEmail.id,
            purpose: latestEmail.purpose,
            status: latestEmail.status,
            attempts: latestEmail.attempts,
            maxAttempts: latestEmail.maxAttempts,
            providerUsed: latestEmail.providerUsed,
            lastError: latestEmail.lastError,
            lastAttemptAt: latestEmail.lastAttemptAt,
            sentAt: latestEmail.sentAt,
          }
        : null,
      createdAt: rec.createdAt,
    };
  });

  const submittedJobIds = submittedJobs.map((j) => j.id);
  const jobBreakdownRows =
    submittedJobIds.length > 0
      ? await db.studentImportRecord.groupBy({
          by: ["importJobId", "approvalStatus", "operation"],
          where: { institutionId, importJobId: { in: submittedJobIds } },
          _count: { _all: true },
        })
      : [];

  const batchSummaryMap = new Map<
    string,
    { pending: number; approved: number; rejected: number; createCount: number; updateCount: number }
  >();
  for (const row of jobBreakdownRows) {
    const entry = batchSummaryMap.get(row.importJobId) || {
      pending: 0,
      approved: 0,
      rejected: 0,
      createCount: 0,
      updateCount: 0,
    };
    const c = row._count._all;
    if (row.approvalStatus === "PENDING_APPROVAL") entry.pending += c;
    else if (row.approvalStatus === "APPROVED") entry.approved += c;
    else if (row.approvalStatus === "REJECTED") entry.rejected += c;
    if (row.operation === "CREATE") entry.createCount += c;
    else if (row.operation === "UPDATE") entry.updateCount += c;
    batchSummaryMap.set(row.importJobId, entry);
  }

  let pendingCreateCount = 0;
  let pendingUpdateCount = 0;
  for (const row of pendingOperationCounts) {
    if (row.operation === "CREATE") pendingCreateCount += row._count._all;
    else if (row.operation === "UPDATE") pendingUpdateCount += row._count._all;
  }

  return {
    institution: institution ? { id: institution.id, name: institution.name, code: institution.code } : null,
    batches: submittedJobs.map((job) => {
      const stats = batchSummaryMap.get(job.id) || {
        pending: 0,
        approved: 0,
        rejected: 0,
        createCount: 0,
        updateCount: 0,
      };
      return {
        id: job.id,
        institutionId,
        institutionName: institution?.name || "Institution",
        fileName: job.fileName,
        fileType: job.fileType,
        totalRows: job.totalRows,
        stagedRows: job.successCount,
        submittedAt: job.submittedForApprovalAt,
        approvalSummaryStatus: job.approvalSummaryStatus,
        pendingCount: stats.pending,
        approvedCount: stats.approved,
        rejectedCount: stats.rejected,
        createCount: stats.createCount,
        updateCount: stats.updateCount,
      };
    }),
    records: sanitizedRecords,
    summary: {
      ...approvalCounts,
      pendingCreateCount,
      pendingUpdateCount,
      emailPendingCount: emailCounts.pending,
      emailSentCount: emailCounts.sent,
      emailFailedCount: emailCounts.failed,
    },
  };
}

export async function adjudicateImportedStudentRecords(params: {
  institutionId: string;
  recordIds: string[];
  decision: ApprovalDecision;
  actorUserId: string;
  actorName?: string | null;
  rejectionReason?: string | null;
  dispatchEmails?: boolean;
}) {
  const { institutionId, decision, actorUserId } = params;
  const uniqueIds = Array.from(new Set(params.recordIds.filter((id) => typeof id === "string" && id.trim())));
  if (uniqueIds.length === 0) {
    throw createApprovalValidationError("At least one imported student record ID is required.");
  }
  if (decision !== "APPROVE" && decision !== "REJECT") {
    throw createApprovalValidationError("Invalid decision. Expected APPROVE or REJECT.");
  }

  const trimmedReason = (params.rejectionReason || "").trim().slice(0, 500);
  if (decision === "REJECT" && !trimmedReason) {
    throw createApprovalValidationError("A rejection reason is required when rejecting imported student records.");
  }

  const actor = await db.user.findUnique({
    where: { id: actorUserId },
    select: { id: true, fullName: true, email: true, institutionId: true },
  });
  const reviewerName = params.actorName || actor?.fullName || actor?.email || "Institution Admin";

  const results: AdjudicateResultItem[] = [];
  const enqueuedOutboxIds: string[] = [];
  const touchedJobIds = new Set<string>();
  let approvedCount = 0;
  let rejectedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;

  for (const recordId of uniqueIds) {
    try {
      const outcome = await db.$transaction(
        async (tx) => {
          // Lock the staged record inside the current institution to eliminate duplicate approvals.
          await tx.$queryRaw(
            Prisma.sql`SELECT id FROM "student_import_records" WHERE id = ${recordId}::uuid AND "institutionId" = ${institutionId}::uuid FOR UPDATE`,
          );

          const rec = await tx.studentImportRecord.findFirst({
            where: { id: recordId, institutionId },
          });
          if (!rec) {
            return {
              kind: "FAILED" as const,
              error: "Imported student record not found for this institution.",
            };
          }

          if (rec.approvalStatus === "APPROVED" || rec.approvalStatus === "REJECTED") {
            return {
              kind: "SKIPPED_ALREADY_DECIDED" as const,
              rollNumber: rec.rollNumber,
              admissionNumber: rec.admissionNumber,
              error: `Record already ${rec.approvalStatus.toLowerCase()}.`,
            };
          }

          if (rec.approvalStatus !== "PENDING_APPROVAL") {
            return {
              kind: "FAILED" as const,
              rollNumber: rec.rollNumber,
              admissionNumber: rec.admissionNumber,
              error: `Record is in '${rec.approvalStatus}' status and must be submitted for approval first.`,
            };
          }

          const now = new Date();

          if (decision === "REJECT") {
            let createdOutboxId: string | null = null;
            if (rec.email) {
              const outbox = await tx.emailOutboxJob.create({
                data: {
                  id: crypto.randomUUID(),
                  institutionId,
                  studentImportRecordId: rec.id,
                  studentId: rec.studentId,
                  recipientEmail: rec.email,
                  recipientName: rec.fullName,
                  purpose: "STUDENT_IMPORT_REJECTED",
                  subject: "Student Onboarding Application Status Update",
                  payloadJson: JSON.stringify({
                    studentName: rec.fullName,
                    rollNumber: rec.rollNumber,
                    admissionNumber: rec.admissionNumber,
                    rejectionReason: trimmedReason,
                  }),
                  status: "PENDING",
                },
                select: { id: true },
              });
              createdOutboxId = outbox.id;
            }

            await tx.studentImportRecord.update({
              where: { id: rec.id },
              data: {
                approvalStatus: "REJECTED",
                reviewedByUserId: actorUserId,
                reviewedByName: reviewerName,
                reviewedAt: now,
                rejectionReason: trimmedReason,
                accountProvisionStatus: "NOT_REQUIRED_REJECTED",
              },
            });

            await recordAuditLog(tx, {
              institutionId,
              actorUserId,
              action: "BULK_IMPORT_STUDENT_REJECTED",
              entityType: "STUDENT_IMPORT_RECORD",
              entityId: rec.id,
              newValuesJson: JSON.stringify({
                rollNumber: rec.rollNumber,
                admissionNumber: rec.admissionNumber,
                rejectionReason: trimmedReason,
              }),
            }).catch(() => {});

            return {
              kind: "REJECTED" as const,
              importJobId: rec.importJobId,
              rollNumber: rec.rollNumber,
              admissionNumber: rec.admissionNumber,
              accountProvisionStatus: "NOT_REQUIRED_REJECTED",
              outboxJobId: createdOutboxId,
            };
          }

          // --- APPROVE PATH ---
          if (rec.academicYearId) {
            const ay = await tx.academicYear.findFirst({
              where: { id: rec.academicYearId, institutionId },
              select: { id: true },
            });
            if (!ay) {
              throw createApprovalValidationError("Academic year does not belong to this institution.", 409);
            }
          }
          if (rec.courseId) {
            const course = await tx.course.findFirst({
              where: { id: rec.courseId, institutionId },
              select: { id: true, departmentId: true },
            });
            if (!course) {
              throw createApprovalValidationError("Course does not belong to this institution.", 409);
            }
            if (rec.departmentId && course.departmentId && course.departmentId !== rec.departmentId) {
              throw createApprovalValidationError("Course does not belong to the specified department.", 409);
            }
          }
          if (rec.departmentId) {
            const dept = await tx.department.findFirst({
              where: { id: rec.departmentId, institutionId },
              select: { id: true },
            });
            if (!dept) {
              throw createApprovalValidationError("Department does not belong to this institution.", 409);
            }
          }

          let student: Awaited<ReturnType<typeof tx.student.findFirst>> = null;
          if (rec.operation === "UPDATE") {
            if (!rec.studentId) {
              throw createApprovalValidationError("Imported student update is missing its student reference.", 409);
            }
            student = await tx.student.findFirst({
              where: { id: rec.studentId, institutionId },
            });
            if (
              !student ||
              student.rollNumber.toLowerCase() !== rec.rollNumber.toLowerCase() ||
              student.admissionNumber.toLowerCase() !== rec.admissionNumber.toLowerCase()
            ) {
              throw createApprovalValidationError("The matched student changed after this import was staged.", 409);
            }

            const updateData = buildStudentProfileUpdateData(rec);
            if (Object.keys(updateData).length > 0) {
              student = await tx.student.update({
                where: { id: student.id },
                data: updateData,
              });
            }
          } else if (rec.operation === "CREATE") {
            const job = await tx.studentImportJob.findFirst({
              where: { id: rec.importJobId, institutionId },
              select: { fileType: true },
            });
            if (!job) throw createApprovalValidationError("Import job not found for this institution.", 409);
            const isPdf = job.fileType === "PDF";
            await assertStudentRegistrationCapacity(tx, institutionId);
            const existingStudent = await tx.student.findFirst({
              where: {
                institutionId,
                OR: [
                  { rollNumber: { equals: rec.rollNumber, mode: "insensitive" } },
                  { admissionNumber: { equals: rec.admissionNumber, mode: "insensitive" } },
                ],
              },
            });
            if (existingStudent) {
              throw createApprovalValidationError("A student with this roll or admission number already exists.", 409);
            }
            if (isPdf) {
              const students = await tx.student.findMany({
                where: { institutionId },
                select: { fullName: true, firstName: true, lastName: true },
              });
              const normalizeName = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase();
              if (students.some((candidate) =>
                normalizeName(candidate.fullName || `${candidate.firstName} ${candidate.lastName}`) === normalizeName(rec.fullName))) {
                throw createApprovalValidationError("A student with this name already exists; reconcile the identity before approval.", 409);
              }
            }

            const parts = rec.fullName.trim().split(/\s+/);
            const { firstName, lastName } = isPdf
              ? { firstName: parts[0], lastName: parts.slice(1).join(" ") }
              : splitNameParts(rec.fullName);
            student = await tx.student.create({
              data: {
                id: crypto.randomUUID(),
                institutionId,
                userId: null,
                firstName,
                lastName,
                fullName: rec.fullName,
                email: rec.email,
                phone: rec.phone,
                gender: rec.gender ? normalizeGender(rec.gender) : null,
                dateOfBirth: rec.dateOfBirth,
                rollNumber: rec.rollNumber,
                admissionNumber: rec.admissionNumber,
                currentAcademicYearId: rec.academicYearId,
                currentCourseId: rec.courseId,
                currentDepartmentId: rec.departmentId,
                currentSemester: rec.semester,
                currentSection: rec.section,
                batch: rec.batch,
                addressLine: rec.addressLine,
                city: rec.city,
                state: rec.state,
                postalCode: rec.postalCode,
                status: "ACTIVE",
              },
            });
          } else {
            throw createApprovalValidationError("Imported student record has an invalid operation.", 409);
          }

          if (!student) {
            throw createApprovalValidationError("Imported student could not be resolved.", 409);
          }

          const identity = studentNamePhoneKey(
            student.fullName || `${student.firstName} ${student.lastName}`,
            student.phone,
          );
          if (identity) {
            const lockKey = JSON.stringify([institutionId, identity]);
            await tx.$queryRaw(
              Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`,
            );
            const candidates = await tx.student.findMany({
              where: { institutionId, id: { not: student.id }, phone: { not: null } },
              select: { id: true, fullName: true, firstName: true, lastName: true, phone: true },
            });
            if (candidates.some((candidate) =>
              candidate.id !== student?.id &&
              studentNamePhoneKey(candidate.fullName || `${candidate.firstName} ${candidate.lastName}`, candidate.phone) === identity
            )) {
              throw createApprovalValidationError(
                "Another student has the same normalized name and phone; reconcile the identity before approval.",
                409,
              );
            }
          }

          if (rec.academicYearId && rec.courseId) {
            const existingEnr = await tx.enrollment.findFirst({
              where: {
                institutionId,
                studentId: student.id,
                academicYearId: rec.academicYearId,
                courseId: rec.courseId,
              },
              select: { id: true },
            });
            if (!existingEnr) {
              await tx.enrollment.create({
                data: {
                  id: crypto.randomUUID(),
                  institutionId,
                  studentId: student.id,
                  academicYearId: rec.academicYearId,
                  courseId: rec.courseId,
                  semester: rec.semester,
                  section: rec.section,
                  status: "ACTIVE",
                },
              });
            }
          }

          const effectiveEmail = (rec.email || student.email || "").trim().toLowerCase();
          let linkedUserId: string | null = student.userId ?? null;
          let accountProvisionStatus = "SKIPPED_NO_EMAIL";
          let outboxPurpose: "STUDENT_ACCOUNT_ACTIVATION" | "STUDENT_IMPORT_APPROVED" | null = null;
          let recipientName = rec.fullName;

          if (linkedUserId) {
            const existingLinkedUser = await tx.user.findUnique({
              where: { id: linkedUserId },
              select: {
                id: true,
                email: true,
                fullName: true,
                institutionId: true,
                role: true,
                isActive: true,
                passwordHash: true,
              },
            });
            if (!existingLinkedUser) {
              linkedUserId = null;
            } else {
              if (existingLinkedUser.institutionId && existingLinkedUser.institutionId !== institutionId) {
                throw createApprovalValidationError(
                  "Student is linked to a login account outside this institution.",
                  409,
                );
              }
              if (existingLinkedUser.role && existingLinkedUser.role !== "STUDENT") {
                throw createApprovalValidationError(
                  `Linked account has non-student role '${existingLinkedUser.role}'.`,
                  409,
                );
              }
              recipientName = existingLinkedUser.fullName || rec.fullName;
              if (existingLinkedUser.passwordHash && existingLinkedUser.isActive) {
                // Never reset an already active student's credentials
                accountProvisionStatus = "ALREADY_ACTIVE_PRESERVED";
                outboxPurpose = rec.operation === "CREATE" && existingLinkedUser.email ? "STUDENT_IMPORT_APPROVED" : null;
              } else {
                if (!existingLinkedUser.institutionId) {
                  await tx.user.update({
                    where: { id: existingLinkedUser.id },
                    data: { institutionId, role: "STUDENT" },
                  });
                }
                accountProvisionStatus = "LINKED_EXISTING";
                outboxPurpose = existingLinkedUser.email ? "STUDENT_ACCOUNT_ACTIVATION" : null;
              }
            }
          }

          if (!linkedUserId && effectiveEmail) {
            const userByEmail = await tx.user.findUnique({
              where: { email: effectiveEmail },
              include: { studentProfile: { select: { id: true, institutionId: true } } },
            });

            if (userByEmail) {
              if (userByEmail.institutionId && userByEmail.institutionId !== institutionId) {
                throw createApprovalValidationError(
                  `An account with email '${effectiveEmail}' belongs to another institution.`,
                  409,
                );
              }
              if (userByEmail.role && userByEmail.role !== "STUDENT") {
                throw createApprovalValidationError(
                  `An account with email '${effectiveEmail}' exists with role '${userByEmail.role}'.`,
                  409,
                );
              }
              if (userByEmail.studentProfile && userByEmail.studentProfile.id !== student.id) {
                throw createApprovalValidationError(
                  `An account with email '${effectiveEmail}' is already linked to another student.`,
                  409,
                );
              }

              if (!userByEmail.institutionId) {
                await tx.user.update({
                  where: { id: userByEmail.id },
                  data: { institutionId, role: "STUDENT" },
                });
              }

              await tx.student.update({
                where: { id: student.id },
                data: { userId: userByEmail.id },
              });
              linkedUserId = userByEmail.id;

              if (userByEmail.passwordHash && userByEmail.isActive) {
                accountProvisionStatus = "ALREADY_ACTIVE_PRESERVED";
                outboxPurpose = "STUDENT_IMPORT_APPROVED";
              } else {
                accountProvisionStatus = "LINKED_EXISTING";
                outboxPurpose = "STUDENT_ACCOUNT_ACTIVATION";
              }
            } else {
              // Create dormant student login account (never stores plaintext password; redeemed via single-use token)
              const createdUser = await tx.user.create({
                data: {
                  institutionId,
                  email: effectiveEmail,
                  fullName: rec.fullName,
                  phone: rec.phone || null,
                  role: "STUDENT",
                  status: "ACTIVE",
                  isActive: false,
                  passwordHash: null,
                },
                select: { id: true },
              });

              await tx.student.update({
                where: { id: student.id },
                data: { userId: createdUser.id },
              });
              linkedUserId = createdUser.id;
              accountProvisionStatus = "CREATED";
              outboxPurpose = "STUDENT_ACCOUNT_ACTIVATION";
            }
          }

          let outboxJobId: string | null = null;
          if (outboxPurpose && effectiveEmail) {
            const outbox = await tx.emailOutboxJob.create({
              data: {
                id: crypto.randomUUID(),
                institutionId,
                studentImportRecordId: rec.id,
                studentId: student.id,
                userId: linkedUserId,
                recipientEmail: effectiveEmail,
                recipientName,
                purpose: outboxPurpose,
                subject:
                  outboxPurpose === "STUDENT_ACCOUNT_ACTIVATION"
                    ? "Activate Your Student Portal Account"
                    : "Student Enrollment Approved",
                payloadJson: JSON.stringify({
                  studentName: rec.fullName,
                  rollNumber: rec.rollNumber,
                  admissionNumber: rec.admissionNumber,
                  operation: rec.operation,
                }),
                status: "PENDING",
              },
              select: { id: true },
            });
            outboxJobId = outbox.id;
          }

          await tx.studentImportRecord.update({
            where: { id: rec.id },
            data: {
              approvalStatus: "APPROVED",
              studentId: student.id,
              reviewedByUserId: actorUserId,
              reviewedByName: reviewerName,
              reviewedAt: now,
              rejectionReason: null,
              accountProvisionStatus,
            },
          });

          await recordAuditLog(tx, {
            institutionId,
            userId: linkedUserId,
            actorUserId,
            action: "BULK_IMPORT_STUDENT_APPROVED",
            entityType: "STUDENT_IMPORT_RECORD",
            entityId: rec.id,
            newValuesJson: JSON.stringify({
              studentId: student.id,
              rollNumber: rec.rollNumber,
              admissionNumber: rec.admissionNumber,
              operation: rec.operation,
              accountProvisionStatus,
            }),
          }).catch(() => {});

          return {
            kind: "APPROVED" as const,
            importJobId: rec.importJobId,
            rollNumber: rec.rollNumber,
            admissionNumber: rec.admissionNumber,
            accountProvisionStatus,
            outboxJobId,
          };
        },
        { maxWait: 10000, timeout: 25000 },
      );

      if ("importJobId" in outcome && outcome.importJobId) {
        touchedJobIds.add(outcome.importJobId);
      }

      if (outcome.kind === "APPROVED") {
        approvedCount++;
        if (outcome.outboxJobId) enqueuedOutboxIds.push(outcome.outboxJobId);
        results.push({
          recordId,
          rollNumber: outcome.rollNumber,
          admissionNumber: outcome.admissionNumber,
          status: "APPROVED",
          accountProvisionStatus: outcome.accountProvisionStatus,
          outboxJobId: outcome.outboxJobId,
        });
      } else if (outcome.kind === "REJECTED") {
        rejectedCount++;
        if (outcome.outboxJobId) enqueuedOutboxIds.push(outcome.outboxJobId);
        results.push({
          recordId,
          rollNumber: outcome.rollNumber,
          admissionNumber: outcome.admissionNumber,
          status: "REJECTED",
          accountProvisionStatus: outcome.accountProvisionStatus,
          outboxJobId: outcome.outboxJobId,
        });
      } else if (outcome.kind === "SKIPPED_ALREADY_DECIDED") {
        skippedCount++;
        results.push({
          recordId,
          rollNumber: outcome.rollNumber,
          admissionNumber: outcome.admissionNumber,
          status: "SKIPPED_ALREADY_DECIDED",
          error: outcome.error,
        });
      } else {
        failedCount++;
        results.push({
          recordId,
          rollNumber: outcome.rollNumber,
          admissionNumber: outcome.admissionNumber,
          status: "FAILED",
          error: outcome.error,
        });
      }
    } catch (err: unknown) {
      failedCount++;
      results.push({
        recordId,
        status: "FAILED",
        error: err instanceof Error ? err.message : "Failed to adjudicate student record.",
      });
    }
  }

  if (touchedJobIds.size > 0) {
    await Promise.all(
      Array.from(touchedJobIds).map((jobId) =>
        recalculateJobApprovalSummary(db, institutionId, jobId)
      )
    );
  }

  let emailDispatch = { attempted: 0, sent: 0, failed: 0 };
  if (params.dispatchEmails !== false && enqueuedOutboxIds.length > 0) {
    emailDispatch = await dispatchEmailOutboxJobs({
      institutionId,
      outboxJobIds: enqueuedOutboxIds,
    });
  }

  return {
    approvedCount,
    rejectedCount,
    skippedCount,
    failedCount,
    results,
    emailDispatch,
  };
}

export async function dispatchEmailOutboxJobs(params: {
  institutionId: string;
  outboxJobIds?: string[];
  limit?: number;
}) {
  const { institutionId, outboxJobIds, limit = 50 } = params;
  const jobs = await db.emailOutboxJob.findMany({
    where: {
      institutionId,
      ...(outboxJobIds && outboxJobIds.length > 0
        ? { id: { in: outboxJobIds }, status: { in: ["PENDING", "FAILED"] } }
        : { status: { in: ["PENDING", "FAILED"] } }),
    },
    orderBy: { createdAt: "asc" },
    take: limit,
  });

  if (jobs.length === 0) {
    return { attempted: 0, sent: 0, failed: 0 };
  }

  const institution = await db.institution.findUnique({
    where: { id: institutionId },
    select: { name: true, slug: true },
  });
  const institutionName = institution?.name || "Campus Administration";
  const appUrl = getAppBaseUrl();
  const studentPortalLoginUrl = getRolePortalLoginUrl("STUDENT", institution?.slug, appUrl);

  let attempted = 0;
  let sent = 0;
  let failed = 0;

  for (const job of jobs) {
    if (job.attempts >= job.maxAttempts) {
      continue;
    }

    const claimed = await db.emailOutboxJob.updateMany({
      where: {
        id: job.id,
        institutionId,
        status: { in: ["PENDING", "FAILED"] },
      },
      data: {
        status: "PROCESSING",
        attempts: { increment: 1 },
        lastAttemptAt: new Date(),
      },
    });
    if (claimed.count !== 1) {
      continue;
    }

    attempted++;
    let payload: Record<string, unknown> = {};
    try {
      payload = JSON.parse(job.payloadJson || "{}");
    } catch {
      payload = {};
    }

    let emailResult: EmailSendResult;
    try {
      const recipient = await resolveStudentImportOutboxRecipient(job, institutionId);
      if (!recipient) {
        emailResult = {
          success: false,
          status: "DELIVERY_FAILED",
          provider: "validation",
          error: "The student import record and recipient could not be verified for this institution.",
        };
      } else if (job.purpose === "STUDENT_ACCOUNT_ACTIVATION") {
        if (recipient.isActive && recipient.passwordHash) {
          emailResult = await sendDirectEmail(
            { email: recipient.email, name: recipient.name },
            {
              recipientName: recipient.name || recipient.email,
              subject: `${institutionName}: Student Enrollment Confirmed`,
              message: `Your student record (${String(payload.rollNumber || "")}) at ${institutionName} has been approved. Your existing portal account remains active.`,
              institutionName,
              actionLabel: "Open Student Portal",
              actionUrl: studentPortalLoginUrl,
              institutionId,
            },
          );
        } else {
          const setupToken = await signPasswordSetupToken({
            userId: recipient.userId!,
            email: recipient.email,
            institutionId,
            passwordHash: recipient.passwordHash || null,
          });
          const setupUrl = `${appUrl}/auth/setup-password?token=${encodeURIComponent(setupToken)}`;

          emailResult = await sendRoleCredentialInvitation(
            { email: recipient.email, name: recipient.name },
            {
              setupUrl,
              institutionName,
              expiresIn: "24 hours",
              role: "STUDENT",
              loginUrl: studentPortalLoginUrl,
              username: recipient.email,
              institutionId,
            },
          );
        }
      } else if (job.purpose === "STUDENT_IMPORT_REJECTED") {
        const reason = String(payload.rejectionReason || "Rejected by administration.");
        emailResult = await sendDirectEmail(
          { email: recipient.email, name: recipient.name },
          {
            recipientName: recipient.name || recipient.email,
            subject: job.subject || `${institutionName}: Onboarding Status Update`,
            message: `Your imported student record (${String(payload.rollNumber || "")}) was not approved by ${institutionName}. Reason: ${reason}`,
            institutionName,
            institutionId,
          },
        );
      } else if (job.purpose === "STUDENT_IMPORT_APPROVED") {
        emailResult = await sendDirectEmail(
          { email: recipient.email, name: recipient.name },
          {
            recipientName: recipient.name || recipient.email,
            subject: job.subject || `${institutionName}: Student Profile Approved`,
            message: `Your student record (${String(payload.rollNumber || "")}) at ${institutionName} has been approved by administration.`,
            institutionName,
            actionLabel: "Open Student Portal",
            actionUrl: `${appUrl}/student/dashboard`,
            institutionId,
          },
        );
      } else {
        emailResult = {
          success: false,
          status: "DELIVERY_FAILED",
          provider: "validation",
          error: "Unsupported student import notification purpose.",
        };
      }
    } catch (err: unknown) {
      emailResult = {
        success: false,
        status: "DELIVERY_FAILED",
        provider: "exception",
        error: err instanceof Error ? err.message : "Email dispatch threw an unexpected error.",
      };
    }

    const actuallyDelivered =
      emailResult.success === true &&
      !emailResult.simulated &&
      emailResult.provider !== "ethereal";

    if (actuallyDelivered) {
      sent++;
      await db.emailOutboxJob.update({
        where: { id: job.id },
        data: {
          status: "SENT",
          sentAt: new Date(),
          providerUsed: emailResult.provider || "email",
          providerMessageId: emailResult.messageId || null,
          lastError: null,
          nextRetryAt: null,
        },
      });
    } else {
      failed++;
      const errorMsg = emailResult.simulated || emailResult.provider === "ethereal"
        ? "Simulated/Ethereal transport used; real transactional email provider required."
        : emailResult.error || "Email provider failed to accept message.";
      await db.emailOutboxJob.update({
        where: { id: job.id },
        data: {
          status: "FAILED",
          providerUsed: emailResult.provider || "unconfigured",
          lastError: errorMsg.slice(0, 500),
          nextRetryAt: new Date(Date.now() + 5 * 60 * 1000),
        },
      });
    }
  }

  return { attempted, sent, failed };
}

export async function resolveStudentImportOutboxRecipient(
  job: {
    purpose: string;
    studentImportRecordId?: string | null;
    studentId?: string | null;
    userId?: string | null;
  },
  institutionId: string,
): Promise<{
  email: string;
  name?: string;
  userId?: string;
  isActive?: boolean;
  passwordHash?: string | null;
} | null> {
  if (!institutionId || !job.studentImportRecordId) return null;

  if (job.purpose === "STUDENT_IMPORT_REJECTED") {
    const record = await db.studentImportRecord.findFirst({
      where: {
        id: job.studentImportRecordId,
        institutionId,
        approvalStatus: "REJECTED",
      },
      select: { id: true, institutionId: true, studentId: true, email: true, fullName: true },
    });
    if (
      !record ||
      record.institutionId !== institutionId ||
      (record.studentId || null) !== (job.studentId || null) ||
      !record.email?.trim()
    ) {
      return null;
    }
    return { email: record.email.trim().toLowerCase(), name: record.fullName || undefined };
  }

  if (
    job.purpose !== "STUDENT_ACCOUNT_ACTIVATION" &&
    job.purpose !== "STUDENT_IMPORT_APPROVED"
  ) {
    return null;
  }
  if (!job.studentId || !job.userId) return null;

  const record = await db.studentImportRecord.findFirst({
    where: {
      id: job.studentImportRecordId,
      institutionId,
      approvalStatus: "APPROVED",
      studentId: job.studentId,
    },
    select: { id: true, institutionId: true, studentId: true },
  });
  if (!record || record.institutionId !== institutionId || record.studentId !== job.studentId) {
    return null;
  }

  const student = await db.student.findFirst({
    where: { id: job.studentId, institutionId, userId: job.userId },
    select: {
      id: true,
      institutionId: true,
      userId: true,
      user: {
        select: {
          id: true,
          email: true,
          fullName: true,
          institutionId: true,
          role: true,
          isActive: true,
          passwordHash: true,
        },
      },
    },
  });
  const user = student?.user;
  if (
    !student ||
    student.institutionId !== institutionId ||
    student.userId !== job.userId ||
    !user ||
    user.id !== job.userId ||
    user.institutionId !== institutionId ||
    user.role !== "STUDENT" ||
    !user.email?.trim()
  ) {
    return null;
  }

  return {
    email: user.email.trim().toLowerCase(),
    name: user.fullName || undefined,
    userId: user.id,
    isActive: user.isActive,
    passwordHash: user.passwordHash,
  };
}
