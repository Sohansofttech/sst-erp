import db from "@/lib/db";
import { acquireInstitutionAdvisoryLock, generateSecureHexCode } from "@/lib/db/concurrency";
import {
  resolveCertificateTypeForDb,
  resolveIssuedCertificateStatusForDb,
} from "@/lib/db/enum-capabilities";
import {
  getCertificateTypeDefaultMeta,
  getCertificateTypeLabel,
  isValidApplicationTransition,
  normalizeApplicationStatusKey,
  normalizeCertificateTypeKey,
  type CanonicalApplicationStatus,
} from "@/lib/certificates/types";

export class CertificateServiceError extends Error {
  statusCode: number;
  code: string;

  constructor(message: string, statusCode = 400, code = "CERTIFICATE_ERROR") {
    super(message);
    this.name = "CertificateServiceError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_RESET_PERIODS = new Set(["YEARLY", "ACADEMIC_YEAR", "MONTHLY", "NEVER"]);
const ALLOWED_DELIMITERS = new Set(["/", "-", "."]);

function sanitizeTemplateCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

function sanitizeNumberPrefix(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]+/g, "")
    .slice(0, 20);
}

function sanitizeSuffix(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9/-]+/g, "")
    .slice(0, 20);
  return trimmed || null;
}

async function resolveValidActorUserId(tx: any, userId?: string | null): Promise<string | null> {
  if (!userId || !UUID_RE.test(userId.trim())) return null;
  const existing = await tx.user.findUnique({
    where: { id: userId.trim() },
    select: { id: true },
  });
  return existing?.id ?? null;
}

async function writeCertificateAuditLog(
  tx: any,
  params: {
    institutionId: string;
    applicationId?: string | null;
    issuedCertificateId?: string | null;
    studentId?: string | null;
    action: string;
    previousStatus?: string | null;
    newStatus?: string | null;
    reason: string;
    actorUserId?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
  }
) {
  const performedByUserId = await resolveValidActorUserId(tx, params.actorUserId);
  if (!performedByUserId) return;

  try {
    await tx.certificateAuditLog.create({
      data: {
        institutionId: params.institutionId,
        applicationId: params.applicationId ?? null,
        issuedCertificateId: params.issuedCertificateId ?? null,
        studentId: params.studentId ?? null,
        action: params.action,
        previousStatus: params.previousStatus ?? null,
        newStatus: params.newStatus ?? null,
        reason: params.reason.slice(0, 500),
        performedByUserId,
        ipAddress: params.ipAddress ?? null,
        userAgent: params.userAgent ?? null,
      },
    });
  } catch (err) {
    console.warn("Non-fatal CertificateAuditLog write failure:", err);
  }
}

export async function createCertificateTemplate(
  institutionId: string,
  userId: string | undefined,
  input: Record<string, any>
) {
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const rawType = input.certificateType ?? input.type;
  const templateBody = typeof input.templateBody === "string" ? input.templateBody.trim() : "";

  if (!name || name.length < 2) {
    throw new CertificateServiceError("Template name is required (min 2 characters).", 400);
  }
  if (!rawType || typeof rawType !== "string" || !rawType.trim()) {
    throw new CertificateServiceError("Certificate type is required.", 400);
  }

  const normalizedType = normalizeCertificateTypeKey(rawType);
  const resolvedType = await resolveCertificateTypeForDb(normalizedType);
  const meta = getCertificateTypeDefaultMeta(normalizedType);

  const rawCode = typeof input.code === "string" ? input.code : "";
  const code = rawCode.trim()
    ? sanitizeTemplateCode(rawCode)
    : `${meta.defaultCode}-${Date.now().toString().slice(-4)}`;

  if (code.length < 2 || code.length > 32) {
    throw new CertificateServiceError(
      "Template code must be between 2 and 32 characters (letters, numbers, hyphens, underscores).",
      400
    );
  }

  const effectiveBody = templateBody || meta.defaultBody;
  const description = typeof input.description === "string" ? input.description.trim() || null : null;
  const headerHtml = typeof input.headerHtml === "string" ? input.headerHtml.trim() || null : null;
  const footerHtml = typeof input.footerHtml === "string" ? input.footerHtml.trim() || null : null;
  const requiresApproval = typeof input.requiresApproval === "boolean" ? input.requiresApproval : true;
  const isActive = typeof input.isActive === "boolean" ? input.isActive : true;

  let validityMonths: number | null = null;
  if (input.validityMonths !== null && input.validityMonths !== undefined && input.validityMonths !== "") {
    const parsed = Number(input.validityMonths);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 120) {
      throw new CertificateServiceError("Validity months must be a whole number between 1 and 120.", 400);
    }
    validityMonths = parsed;
  }

  const existingCode = await db.certificateTemplate.findFirst({
    where: { institutionId, code },
    select: { id: true },
  });
  if (existingCode) {
    throw new CertificateServiceError(
      `A certificate template with code "${code}" already exists in this institution.`,
      409,
      "DUPLICATE_TEMPLATE_CODE"
    );
  }

  try {
    return await db.$transaction(async (tx) => {
      const created = await tx.certificateTemplate.create({
        data: {
          institutionId,
          name: name.slice(0, 120),
          code,
          type: resolvedType as any,
          description,
          templateBody: effectiveBody,
          headerHtml,
          footerHtml,
          requiresApproval,
          validityMonths,
          isActive,
        },
      });

      await writeCertificateAuditLog(tx, {
        institutionId,
        action: "TEMPLATE_CREATED",
        newStatus: isActive ? "ACTIVE" : "INACTIVE",
        reason: `Created certificate template ${created.name} (${created.code}) [${created.type}].`,
        actorUserId: userId,
      });

      return created;
    });
  } catch (error: any) {
    if (error?.code === "P2002") {
      throw new CertificateServiceError(
        `A certificate template with code "${code}" already exists in this institution.`,
        409,
        "DUPLICATE_TEMPLATE_CODE"
      );
    }
    throw error;
  }
}

export async function updateCertificateTemplate(
  institutionId: string,
  userId: string | undefined,
  input: Record<string, any>
) {
  const id = typeof input.id === "string" ? input.id.trim() : "";
  if (!UUID_RE.test(id)) {
    throw new CertificateServiceError("Valid template ID is required.", 400);
  }

  const existing = await db.certificateTemplate.findFirst({
    where: { id, institutionId },
  });
  if (!existing) {
    throw new CertificateServiceError("Certificate template not found or access denied.", 404);
  }

  const name =
    typeof input.name === "string" ? input.name.trim() : existing.name;
  if (!name || name.length < 2) {
    throw new CertificateServiceError("Template name is required (min 2 characters).", 400);
  }

  const code =
    typeof input.code === "string" && input.code.trim()
      ? sanitizeTemplateCode(input.code)
      : existing.code;
  if (code.length < 2 || code.length > 32) {
    throw new CertificateServiceError(
      "Template code must be between 2 and 32 characters (letters, numbers, hyphens, underscores).",
      400
    );
  }

  const rawType = input.certificateType ?? input.type ?? existing.type;
  const normalizedType = normalizeCertificateTypeKey(String(rawType));
  const resolvedType = await resolveCertificateTypeForDb(normalizedType);

  const templateBody =
    typeof input.templateBody === "string"
      ? input.templateBody.trim()
      : existing.templateBody;
  if (!templateBody || templateBody.length < 10) {
    throw new CertificateServiceError("Template body text is required (min 10 characters).", 400);
  }

  const description =
    input.description !== undefined
      ? typeof input.description === "string"
        ? input.description.trim() || null
        : null
      : existing.description;
  const headerHtml =
    input.headerHtml !== undefined
      ? typeof input.headerHtml === "string"
        ? input.headerHtml.trim() || null
        : null
      : existing.headerHtml;
  const footerHtml =
    input.footerHtml !== undefined
      ? typeof input.footerHtml === "string"
        ? input.footerHtml.trim() || null
        : null
      : existing.footerHtml;

  const requiresApproval =
    typeof input.requiresApproval === "boolean"
      ? input.requiresApproval
      : existing.requiresApproval;
  const isActive =
    typeof input.isActive === "boolean" ? input.isActive : existing.isActive;

  let validityMonths: number | null = existing.validityMonths;
  if (input.validityMonths !== undefined) {
    if (input.validityMonths === null || input.validityMonths === "") {
      validityMonths = null;
    } else {
      const parsed = Number(input.validityMonths);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 120) {
        throw new CertificateServiceError("Validity months must be a whole number between 1 and 120.", 400);
      }
      validityMonths = parsed;
    }
  }

  const duplicateCode = await db.certificateTemplate.findFirst({
    where: { institutionId, code, id: { not: id } },
    select: { id: true },
  });
  if (duplicateCode) {
    throw new CertificateServiceError(
      `A certificate template with code "${code}" already exists in this institution.`,
      409,
      "DUPLICATE_TEMPLATE_CODE"
    );
  }

  try {
    return await db.$transaction(async (tx) => {
      const res = await tx.certificateTemplate.updateMany({
        where: { id, institutionId },
        data: {
          name: name.slice(0, 120),
          code,
          type: resolvedType as any,
          description,
          templateBody,
          headerHtml,
          footerHtml,
          requiresApproval,
          validityMonths,
          isActive,
        },
      });
      if (res.count === 0) {
        throw new CertificateServiceError("Certificate template not found or access denied.", 404);
      }

      const updated = await tx.certificateTemplate.findFirst({
        where: { id, institutionId },
      });

      await writeCertificateAuditLog(tx, {
        institutionId,
        action: "TEMPLATE_UPDATED",
        previousStatus: existing.isActive ? "ACTIVE" : "INACTIVE",
        newStatus: isActive ? "ACTIVE" : "INACTIVE",
        reason: `Updated certificate template ${name} (${code}) [${resolvedType}].`,
        actorUserId: userId,
      });

      return updated;
    });
  } catch (error: any) {
    if (error?.code === "P2002") {
      throw new CertificateServiceError(
        `A certificate template with code "${code}" already exists in this institution.`,
        409,
        "DUPLICATE_TEMPLATE_CODE"
      );
    }
    throw error;
  }
}

export async function getCertificateNumberConfigs(institutionId: string) {
  return db.certificateNumberConfig.findMany({
    where: { institutionId },
    include: {
      template: {
        select: { id: true, name: true, code: true, type: true },
      },
    },
    orderBy: [{ certificateType: "asc" }, { updatedAt: "desc" }],
  });
}

export async function saveCertificateNumberConfig(
  institutionId: string,
  userId: string | undefined,
  input: Record<string, any>
) {
  const rawType = typeof input.certificateType === "string" ? input.certificateType.trim() : "ALL";
  const certificateType =
    !rawType || rawType.toUpperCase() === "ALL"
      ? "ALL"
      : await resolveCertificateTypeForDb(normalizeCertificateTypeKey(rawType));

  let templateId: string | null = null;
  if (typeof input.templateId === "string" && input.templateId.trim()) {
    const candidateTemplateId = input.templateId.trim();
    if (!UUID_RE.test(candidateTemplateId)) {
      throw new CertificateServiceError("Valid template ID is required.", 400);
    }
    const tpl = await db.certificateTemplate.findFirst({
      where: { id: candidateTemplateId, institutionId },
      select: { id: true, type: true },
    });
    if (!tpl) {
      throw new CertificateServiceError("Selected template not found for this institution.", 404);
    }
    templateId = tpl.id;
  }

  const prefix = sanitizeNumberPrefix(typeof input.prefix === "string" ? input.prefix : "");
  if (!prefix) {
    throw new CertificateServiceError(
      "Prefix is required (letters, numbers, or hyphens, max 20 characters).",
      400
    );
  }

  const suffix = sanitizeSuffix(input.suffix);
  const delimiter = typeof input.delimiter === "string" ? input.delimiter.trim() : "/";
  if (!ALLOWED_DELIMITERS.has(delimiter)) {
    throw new CertificateServiceError("Delimiter must be one of '/', '-', or '.'.", 400);
  }

  const sequenceLength = Number(input.sequenceLength ?? input.sequencePadding ?? 4);
  if (!Number.isInteger(sequenceLength) || sequenceLength < 3 || sequenceLength > 8) {
    throw new CertificateServiceError("Sequence padding length must be between 3 and 8 digits.", 400);
  }

  const includeYear =
    typeof input.includeYear === "boolean"
      ? input.includeYear
      : typeof input.useAcademicYear === "boolean"
      ? input.useAcademicYear
      : true;

  const resetPeriod =
    typeof input.resetPeriod === "string" && input.resetPeriod.trim()
      ? input.resetPeriod.trim().toUpperCase()
      : input.useAcademicYear
      ? "ACADEMIC_YEAR"
      : "YEARLY";
  if (!VALID_RESET_PERIODS.has(resetPeriod)) {
    throw new CertificateServiceError(
      "Reset period must be YEARLY, ACADEMIC_YEAR, MONTHLY, or NEVER.",
      400
    );
  }

  const isActive = typeof input.isActive === "boolean" ? input.isActive : true;

  return db.$transaction(async (tx) => {
    await acquireInstitutionAdvisoryLock(tx, institutionId, "cert_number_config");

    const existing = await tx.certificateNumberConfig.findFirst({
      where: {
        institutionId,
        certificateType,
        templateId,
      },
    });

    // Preserve monotonic sequence counter when updating an existing rule so numbers never reset or collide.
    let nextSequenceFloor = existing ? existing.currentSequence : 0;
    if (!existing) {
      const issuedCount = await tx.issuedCertificate.count({
        where: {
          institutionId,
          ...(certificateType !== "ALL" ? { certificateType: certificateType as any } : {}),
        },
      });
      nextSequenceFloor = Math.max(0, issuedCount);
    }

    let saved;
    if (existing) {
      saved = await tx.certificateNumberConfig.update({
        where: { id: existing.id },
        data: {
          prefix,
          suffix,
          includeYear,
          delimiter,
          sequenceLength,
          currentSequence: nextSequenceFloor,
          resetPeriod,
          isActive,
        },
      });
    } else {
      saved = await tx.certificateNumberConfig.create({
        data: {
          institutionId,
          templateId,
          certificateType,
          prefix,
          suffix,
          includeYear,
          delimiter,
          sequenceLength,
          currentSequence: nextSequenceFloor,
          resetPeriod,
          isActive,
        },
      });
    }

    await writeCertificateAuditLog(tx, {
      institutionId,
      action: existing ? "NUMBER_CONFIG_UPDATED" : "NUMBER_CONFIG_CREATED",
      reason: `Saved numbering policy ${prefix}${delimiter}... (scope=${certificateType}, pad=${sequenceLength}, seq=${nextSequenceFloor}).`,
      actorUserId: userId,
    });

    return saved;
  });
}

async function resolveActiveAcademicYearToken(tx: any, institutionId: string): Promise<string> {
  const nowYear = new Date().getFullYear();
  try {
    const ay = await tx.academicYear.findFirst({
      where: { institutionId, isActive: true },
      orderBy: { startDate: "desc" },
      select: { name: true },
    });
    if (ay?.name) {
      return String(ay.name)
        .trim()
        .replace(/[^A-Za-z0-9-]+/g, "-")
        .replace(/-+/g, "-");
    }
  } catch {
    // Fallback cleanly to calendar year if AcademicYear lookup fails
  }
  return String(nowYear);
}

export async function allocateNextCertificateNumber(
  tx: any,
  institutionId: string,
  params: {
    certificateType: string;
    templateId?: string | null;
    templateCode?: string | null;
  }
): Promise<{ certificateNumber: string; configId: string | null; sequenceUsed: number }> {
  await acquireInstitutionAdvisoryLock(tx, institutionId, "cert_number");

  const configs = await tx.certificateNumberConfig.findMany({
    where: {
      institutionId,
      isActive: true,
      OR: [
        ...(params.templateId ? [{ templateId: params.templateId }] : []),
        { certificateType: params.certificateType, templateId: null },
        { certificateType: "ALL", templateId: null },
      ],
    },
  });

  const matchedConfig =
    configs.find((c: any) => params.templateId && c.templateId === params.templateId) ||
    configs.find((c: any) => c.certificateType === params.certificateType && !c.templateId) ||
    configs.find((c: any) => c.certificateType === "ALL" && !c.templateId) ||
    null;

  const prefix = matchedConfig?.prefix || "CERT";
  const suffix = matchedConfig?.suffix || null;
  const delimiter = matchedConfig?.delimiter || "-";
  const sequenceLength = Math.max(3, Number(matchedConfig?.sequenceLength ?? 5));
  const includeYear = matchedConfig ? Boolean(matchedConfig.includeYear) : true;
  const resetPeriod = matchedConfig?.resetPeriod || "YEARLY";

  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;

  let baseSeq = Number(matchedConfig?.currentSequence ?? 0);
  if (!matchedConfig) {
    baseSeq = await tx.issuedCertificate.count({ where: { institutionId } });
  } else if (resetPeriod === "YEARLY" && matchedConfig.lastResetYear && matchedConfig.lastResetYear !== currentYear) {
    baseSeq = 0;
  } else if (
    resetPeriod === "MONTHLY" &&
    matchedConfig.lastResetYear &&
    matchedConfig.lastResetMonth &&
    (matchedConfig.lastResetYear !== currentYear || matchedConfig.lastResetMonth !== currentMonth)
  ) {
    baseSeq = 0;
  }

  let yearToken = "";
  if (includeYear) {
    yearToken =
      resetPeriod === "ACADEMIC_YEAR"
        ? await resolveActiveAcademicYearToken(tx, institutionId)
        : String(currentYear);
  }

  const typePart =
    matchedConfig && matchedConfig.certificateType === "ALL" && params.templateCode
      ? sanitizeTemplateCode(params.templateCode).slice(0, 12)
      : null;

  const buildCandidate = (seq: number) => {
    const seqStr = String(seq).padStart(sequenceLength, "0");
    const parts = [prefix, typePart, yearToken || null, seqStr, suffix].filter(
      (part): part is string => Boolean(part)
    );
    return parts.join(delimiter);
  };

  let nextSeq = Math.max(0, baseSeq) + 1;
  let candidate = buildCandidate(nextSeq);

  while (
    await tx.issuedCertificate.findFirst({
      where: { institutionId, certificateNumber: candidate },
      select: { id: true },
    })
  ) {
    nextSeq += 1;
    candidate = buildCandidate(nextSeq);
  }

  if (matchedConfig) {
    await tx.certificateNumberConfig.update({
      where: { id: matchedConfig.id },
      data: {
        currentSequence: nextSeq,
        lastResetYear: currentYear,
        lastResetMonth: currentMonth,
      },
    });
  }

  return {
    certificateNumber: candidate,
    configId: matchedConfig?.id ?? null,
    sequenceUsed: nextSeq,
  };
}

function renderTemplateBodyText(templateBody: string, student: any, purpose?: string | null) {
  const fullName =
    student?.fullName || `${student?.firstName || ""} ${student?.lastName || ""}`.trim() || "Student";
  const courseName = student?.currentCourse?.name || "Enrolled Program";
  const academicYear = student?.currentAcademicYear?.name || String(new Date().getFullYear());
  const departmentName = student?.currentDepartment?.name || "";
  const className = student?.currentClass?.name || "";
  const rollNumber = student?.rollNumber || student?.admissionNumber || "—";

  return (templateBody || "This is to certify that {{studentName}} is a student of this institution.")
    .replace(/\{\{studentName\}\}|\[STUDENT_NAME\]/g, fullName)
    .replace(/\{\{rollNumber\}\}|\[ROLL_NUMBER\]/g, rollNumber)
    .replace(/\{\{studentId\}\}|\[STUDENT_ID\]/g, student?.studentUniqueId || student?.id || "—")
    .replace(/\{\{courseName\}\}|\[COURSE_NAME\]/g, courseName)
    .replace(/\{\{departmentName\}\}|\[DEPARTMENT_NAME\]/g, departmentName)
    .replace(/\{\{academicYear\}\}|\[ACADEMIC_YEAR\]/g, academicYear)
    .replace(/\{\{className\}\}|\[CLASS_NAME\]/g, className)
    .replace(/\{\{purpose\}\}|\[PURPOSE\]/g, purpose || "");
}

export async function createCertificateApplication(
  institutionId: string,
  userId: string | undefined,
  input: Record<string, any>
) {
  const studentId = typeof input.studentId === "string" ? input.studentId.trim() : "";
  const requestedTemplateId = typeof input.templateId === "string" ? input.templateId.trim() : "";
  const purpose = typeof input.purpose === "string" ? input.purpose.trim() : "";
  const remarks = typeof input.remarks === "string" ? input.remarks.trim() || null : null;

  if (!studentId) {
    throw new CertificateServiceError("Student ID is required.", 400);
  }
  if (!purpose) {
    throw new CertificateServiceError("Purpose of certificate request is required.", 400);
  }

  const student = await db.student.findFirst({
    where: { id: studentId, institutionId },
    select: { id: true, firstName: true, lastName: true, fullName: true },
  });
  if (!student) {
    throw new CertificateServiceError("Student not found in this institution.", 404);
  }

  let template: any = null;
  if (requestedTemplateId) {
    if (!UUID_RE.test(requestedTemplateId)) {
      throw new CertificateServiceError("Valid certificate template ID is required.", 400);
    }
    template = await db.certificateTemplate.findFirst({
      where: { id: requestedTemplateId, institutionId },
    });
    if (!template) {
      throw new CertificateServiceError("Certificate template not found or access denied.", 404);
    }
    if (!template.isActive) {
      throw new CertificateServiceError("Selected certificate template is inactive and cannot be used.", 400);
    }
  } else if (input.certificateType) {
    const resolvedType = await resolveCertificateTypeForDb(
      normalizeCertificateTypeKey(String(input.certificateType))
    );
    template = await db.certificateTemplate.findFirst({
      where: { institutionId, type: resolvedType as any, isActive: true },
      orderBy: { name: "asc" },
    });
    if (!template) {
      throw new CertificateServiceError(
        `No active template found for certificate type "${resolvedType}".`,
        400
      );
    }
  } else {
    throw new CertificateServiceError("Certificate template is required.", 400);
  }

  const duplicate = await db.certificateApplication.findFirst({
    where: {
      institutionId,
      studentId: student.id,
      templateId: template.id,
      status: {
        in: ["SUBMITTED", "UNDER_VERIFICATION", "UNDER_REVIEW", "DOCUMENTS_REQUIRED", "APPROVED", "GENERATED"],
      },
    },
    select: { applicationNumber: true },
  });
  if (duplicate) {
    throw new CertificateServiceError(
      `An active application (${duplicate.applicationNumber}) already exists for this student and template.`,
      409,
      "DUPLICATE_ACTIVE_APPLICATION"
    );
  }

  return db.$transaction(async (tx) => {
    await acquireInstitutionAdvisoryLock(tx, institutionId, "cert_app");
    const year = new Date().getFullYear();
    let seq = (await tx.certificateApplication.count({ where: { institutionId } })) + 1;
    let applicationNumber = `APP-${year}-${String(seq).padStart(5, "0")}`;

    while (
      await tx.certificateApplication.findFirst({
        where: { institutionId, applicationNumber },
        select: { id: true },
      })
    ) {
      seq += 1;
      applicationNumber = `APP-${year}-${String(seq).padStart(5, "0")}`;
    }

    const created = await tx.certificateApplication.create({
      data: {
        institutionId,
        templateId: template.id,
        studentId: student.id,
        applicationNumber,
        purpose,
        additionalData:
          input.priority || remarks
            ? JSON.stringify({
                priority: input.priority || "Normal",
                remarks,
              })
            : null,
        status: "SUBMITTED",
        remarks,
      },
      include: {
        template: { select: { id: true, name: true, code: true, type: true } },
      },
    });

    await writeCertificateAuditLog(tx, {
      institutionId,
      applicationId: created.id,
      studentId: student.id,
      action: "APPLICATION_CREATED",
      newStatus: "SUBMITTED",
      reason: `Submitted request ${applicationNumber} for ${template.name}.`,
      actorUserId: userId,
    });

    return created;
  });
}

export async function transitionCertificateApplication(
  institutionId: string,
  userId: string | undefined,
  input: Record<string, any>
) {
  const applicationId = typeof input.applicationId === "string" ? input.applicationId.trim() : "";
  const requestedStatus = normalizeApplicationStatusKey(
    typeof input.newStatus === "string" ? input.newStatus : input.status
  );
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  const notes = typeof input.notes === "string" ? input.notes.trim() : "";
  const overrideDues = Boolean(input.overrideDues);
  const overrideReason = typeof input.overrideReason === "string" ? input.overrideReason.trim() : "";

  if (!UUID_RE.test(applicationId)) {
    throw new CertificateServiceError("Valid certificate application ID is required.", 400);
  }
  if (!requestedStatus) {
    throw new CertificateServiceError("Invalid target application status.", 400);
  }

  return db.$transaction(async (tx) => {
    await acquireInstitutionAdvisoryLock(tx, institutionId, "cert_app_transition");

    const app = await tx.certificateApplication.findFirst({
      where: { id: applicationId, institutionId },
      include: {
        template: true,
        student: {
          include: {
            currentCourse: { select: { name: true } },
            currentDepartment: { select: { name: true } },
            currentAcademicYear: { select: { name: true } },
            currentClass: { select: { name: true } },
          },
        },
        issuedCertificates: {
          where: { isRevoked: false },
          select: { id: true, certificateNumber: true, status: true },
        },
      },
    });

    if (!app) {
      throw new CertificateServiceError("Certificate application not found or access denied.", 404);
    }

    if (overrideDues && requestedStatus === (normalizeApplicationStatusKey(app.status) || "SUBMITTED")) {
      if (overrideReason.length < 5) {
        throw new CertificateServiceError("Override justification must be at least 5 characters.", 400);
      }
      const updatedOverride = await tx.certificateApplication.update({
        where: { id: app.id },
        data: {
          feeCleared: true,
          duesCleared: true,
          remarks: app.remarks
            ? `${app.remarks}\n[Override]: ${overrideReason}`
            : `[Override]: ${overrideReason}`,
        },
      });
      await writeCertificateAuditLog(tx, {
        institutionId,
        applicationId: app.id,
        studentId: app.studentId,
        action: "ELIGIBILITY_OVERRIDDEN",
        previousStatus: app.status,
        newStatus: app.status,
        reason: overrideReason,
        actorUserId: userId,
      });
      return { application: updatedOverride, issuedCertificate: null };
    }

    if (!isValidApplicationTransition(app.status, requestedStatus)) {
      throw new CertificateServiceError(
        `Invalid status transition from "${app.status}" to "${requestedStatus}".`,
        409,
        "INVALID_APPLICATION_TRANSITION"
      );
    }

    if ((requestedStatus === "REJECTED" || requestedStatus === "CANCELLED") && reason.length < 5) {
      throw new CertificateServiceError(
        `A mandatory reason (min 5 characters) is required to set status to ${requestedStatus}.`,
        400
      );
    }

    if (requestedStatus === "DOCUMENTS_REQUIRED" && (notes || reason).length < 3) {
      throw new CertificateServiceError(
        "Please specify requested information or document notes (min 3 characters).",
        400
      );
    }

    const effectiveFeeCleared = overrideDues ? true : app.feeCleared;
    const effectiveDuesCleared = overrideDues ? true : app.duesCleared;
    if (requestedStatus === "APPROVED" && (!effectiveFeeCleared || !effectiveDuesCleared)) {
      if (!overrideDues || overrideReason.length < 5) {
        throw new CertificateServiceError(
          "Cannot approve application until fee/dues clearances pass or an authorized override reason (min 5 chars) is provided.",
          409,
          "ELIGIBILITY_NOT_CLEARED"
        );
      }
    }

    const validActorId = await resolveValidActorUserId(tx, userId);
    const now = new Date();
    const updateData: Record<string, any> = {
      status: requestedStatus,
      feeCleared: effectiveFeeCleared,
      duesCleared: effectiveDuesCleared,
    };

    if (requestedStatus === "UNDER_VERIFICATION" || requestedStatus === "DOCUMENTS_REQUIRED") {
      updateData.reviewedByUserId = validActorId;
      updateData.reviewedAt = now;
      if (notes || reason) {
        updateData.remarks = notes || reason;
      }
    } else if (requestedStatus === "APPROVED") {
      updateData.approvedByUserId = validActorId;
      updateData.approvedAt = now;
      if (overrideReason) {
        updateData.remarks = app.remarks
          ? `${app.remarks}\n[Approved w/ Override]: ${overrideReason}`
          : `[Approved w/ Override]: ${overrideReason}`;
      }
    } else if (requestedStatus === "REJECTED") {
      updateData.rejectionReason = reason;
    } else if (requestedStatus === "CANCELLED") {
      updateData.remarks = `Cancelled: ${reason}`;
    }

    let issuedCertificate: any = null;
    if (requestedStatus === "GENERATED" || requestedStatus === "ISSUED") {
      const existingActiveCert = (app.issuedCertificates || []).find(
        (c: any) => c.status === "ACTIVE" || c.status === "REISSUED"
      );
      if (existingActiveCert) {
        throw new CertificateServiceError(
          `Certificate ${existingActiveCert.certificateNumber} has already been issued for this application.`,
          409,
          "DUPLICATE_CERTIFICATE_ISSUANCE"
        );
      }

      if (!app.template.isActive) {
        throw new CertificateServiceError(
          "Cannot issue certificate because its template is currently inactive.",
          400
        );
      }

      if (!validActorId) {
        throw new CertificateServiceError(
          "Authenticated user record is required to issue certificates.",
          403
        );
      }

      const resolvedCertType = await resolveCertificateTypeForDb(app.template.type);
      const allocation = await allocateNextCertificateNumber(tx, institutionId, {
        certificateType: resolvedCertType,
        templateId: app.template.id,
        templateCode: app.template.code,
      });

      const bodyText = renderTemplateBodyText(app.template.templateBody, app.student, app.purpose);
      const expiresAt = app.template.validityMonths
        ? new Date(Date.now() + app.template.validityMonths * 30 * 24 * 60 * 60 * 1000)
        : null;

      issuedCertificate = await tx.issuedCertificate.create({
        data: {
          institutionId,
          applicationId: app.id,
          templateId: app.template.id,
          studentId: app.studentId,
          certificateNumber: allocation.certificateNumber,
          verificationCode: `VER-${Date.now()}-${generateSecureHexCode(4)}`,
          certificateType: resolvedCertType as any,
          title: app.template.name || getCertificateTypeLabel(resolvedCertType),
          contentSnapshot: JSON.stringify({
            studentName: app.student.fullName || `${app.student.firstName} ${app.student.lastName}`.trim(),
            rollNumber: app.student.rollNumber,
            admissionNumber: app.student.admissionNumber,
            purpose: app.purpose,
            bodyText,
          }),
          issuedByUserId: validActorId,
          expiresAt,
          status: "ACTIVE",
        },
        include: { template: true },
      });
    }

    const updated = await tx.certificateApplication.update({
      where: { id: app.id },
      data: updateData,
    });

    const auditActionMap: Record<CanonicalApplicationStatus, string> = {
      SUBMITTED: "APPLICATION_SUBMITTED",
      UNDER_VERIFICATION: "APPLICATION_UNDER_REVIEW",
      DOCUMENTS_REQUIRED: "ADDITIONAL_INFO_REQUESTED",
      APPROVED: "APPLICATION_APPROVED",
      REJECTED: "APPLICATION_REJECTED",
      GENERATED: "CERTIFICATE_GENERATED",
      ISSUED: "CERTIFICATE_ISSUED",
      CANCELLED: "APPLICATION_CANCELLED",
    };

    await writeCertificateAuditLog(tx, {
      institutionId,
      applicationId: app.id,
      issuedCertificateId: issuedCertificate?.id ?? null,
      studentId: app.studentId,
      action: auditActionMap[requestedStatus] || "APPLICATION_TRANSITIONED",
      previousStatus: app.status,
      newStatus: requestedStatus,
      reason:
        reason ||
        notes ||
        overrideReason ||
        (issuedCertificate
          ? `Issued certificate ${issuedCertificate.certificateNumber} from application ${app.applicationNumber}.`
          : `Application ${app.applicationNumber} transitioned from ${app.status} to ${requestedStatus}.`),
      actorUserId: userId,
    });

    return { application: updated, issuedCertificate };
  });
}

export async function issueDirectCertificate(
  institutionId: string,
  userId: string | undefined,
  input: Record<string, any>
) {
  const studentId = typeof input.studentId === "string" ? input.studentId.trim() : "";
  if (!studentId) {
    throw new CertificateServiceError("Student ID is required.", 400);
  }

  const student = await db.student.findFirst({
    where: { id: studentId, institutionId },
    include: {
      currentCourse: { select: { name: true } },
      currentDepartment: { select: { name: true } },
      currentAcademicYear: { select: { name: true } },
      currentClass: { select: { name: true } },
    },
  });
  if (!student) {
    throw new CertificateServiceError("Student not found in this institution.", 404);
  }

  const requestedTypeKey = normalizeCertificateTypeKey(String(input.certificateType || "BONAFIDE"));
  const resolvedCertificateType = await resolveCertificateTypeForDb(requestedTypeKey);

  let template: any = null;
  const requestedTemplateId =
    typeof input.templateId === "string" && input.templateId !== "default-tmpl" && input.templateId !== "default"
      ? input.templateId.trim()
      : "";

  if (requestedTemplateId) {
    if (!UUID_RE.test(requestedTemplateId)) {
      throw new CertificateServiceError("Valid certificate template ID is required.", 400);
    }
    template = await db.certificateTemplate.findFirst({
      where: { id: requestedTemplateId, institutionId },
    });
    if (!template) {
      throw new CertificateServiceError("Certificate template not found or access denied.", 404);
    }
    if (!template.isActive) {
      throw new CertificateServiceError("Selected certificate template is inactive and cannot be issued.", 400);
    }
  } else {
    template = await db.certificateTemplate.findFirst({
      where: { institutionId, type: resolvedCertificateType as any, isActive: true },
      orderBy: { name: "asc" },
    });

    if (!template) {
      const inactiveSameType = await db.certificateTemplate.findFirst({
        where: { institutionId, type: resolvedCertificateType as any, isActive: false },
        select: { id: true, name: true },
      });
      if (inactiveSameType) {
        throw new CertificateServiceError(
          `Template "${inactiveSameType.name}" is inactive and cannot be selected for new requests.`,
          400
        );
      }

      const anyTemplateCount = await db.certificateTemplate.count({ where: { institutionId } });

      if (anyTemplateCount === 0) {
        // Legacy fallback ONLY when institution has zero templates seeded (keeps legacy API smoke tests intact)
        const meta = getCertificateTypeDefaultMeta(resolvedCertificateType);
        template = await db.certificateTemplate.create({
          data: {
            institutionId,
            name: `${meta.label}`,
            code: `${meta.defaultCode}-${Date.now().toString().slice(-4)}`,
            type: resolvedCertificateType as any,
            templateBody: meta.defaultBody,
            isActive: true,
          },
        });
      } else {
        throw new CertificateServiceError(
          `No active template configured for ${getCertificateTypeLabel(resolvedCertificateType)}.`,
          400
        );
      }
    }
  }

  return db.$transaction(async (tx) => {
    const validActorId = await resolveValidActorUserId(tx, userId);
    if (!validActorId) {
      throw new CertificateServiceError("Authenticated issuer user record not found.", 403);
    }

    const effectiveType = await resolveCertificateTypeForDb(
      requestedTemplateId ? template.type : resolvedCertificateType
    );

    const allocation = await allocateNextCertificateNumber(tx, institutionId, {
      certificateType: effectiveType,
      templateId: template.id,
      templateCode: template.code,
    });

    const title =
      (typeof input.title === "string" && input.title.trim()) ||
      template.name ||
      getCertificateTypeLabel(effectiveType);

    const rawData =
      typeof input.contentSnapshot === "string"
        ? (() => {
            try {
              return JSON.parse(input.contentSnapshot);
            } catch {
              return {};
            }
          })()
        : input.certificateData || {};

    const purpose = input.purpose || rawData?.purpose || "";
    const bodyText =
      rawData?.bodyText || renderTemplateBodyText(template.templateBody, student, purpose);

    const snapshotPayload =
      typeof input.contentSnapshot === "string"
        ? input.contentSnapshot
        : JSON.stringify({
            ...rawData,
            studentName: student.fullName || `${student.firstName} ${student.lastName}`.trim(),
            rollNumber: student.rollNumber,
            admissionNumber: student.admissionNumber,
            purpose,
            bodyText,
          });

    const expiresAt = template.validityMonths
      ? new Date(Date.now() + template.validityMonths * 30 * 24 * 60 * 60 * 1000)
      : null;

    const issued = await tx.issuedCertificate.create({
      data: {
        institutionId,
        templateId: template.id,
        studentId: student.id,
        certificateNumber: allocation.certificateNumber,
        verificationCode: `VER-${Date.now()}-${generateSecureHexCode(4)}`,
        title,
        certificateType: effectiveType as any,
        contentSnapshot: snapshotPayload,
        issuedByUserId: validActorId,
        expiresAt,
        status: "ACTIVE",
      },
      include: { template: true },
    });

    await writeCertificateAuditLog(tx, {
      institutionId,
      issuedCertificateId: issued.id,
      studentId: student.id,
      action: "CERTIFICATE_ISSUED",
      newStatus: "ACTIVE",
      reason: `Issued certificate ${issued.certificateNumber} (${title}).`,
      actorUserId: validActorId,
    });

    return issued;
  });
}

export async function updateIssuedCertificateStatus(
  institutionId: string,
  userId: string | undefined,
  input: Record<string, any>
) {
  const id = typeof input.id === "string" ? input.id.trim() : "";
  const status = typeof input.status === "string" ? input.status.trim() : "";
  const remarks = typeof input.remarks === "string" ? input.remarks.trim() : "";

  if (!UUID_RE.test(id) || !status) {
    throw new CertificateServiceError("Valid certificate ID and status are required.", 400);
  }

  const resolvedStatus = await resolveIssuedCertificateStatusForDb(status);
  if (resolvedStatus === "REVOKED" && remarks.length < 5) {
    throw new CertificateServiceError(
      "A mandatory revocation reason (min 5 characters) is required.",
      400
    );
  }

  return db.$transaction(async (tx) => {
    const existing = await tx.issuedCertificate.findFirst({
      where: { id, institutionId },
    });
    if (!existing) {
      throw new CertificateServiceError("Certificate not found or access denied.", 404);
    }

    const validActorId = await resolveValidActorUserId(tx, userId);
    const isRevoked = resolvedStatus === "REVOKED";

    const updated = await tx.issuedCertificate.update({
      where: { id: existing.id },
      data: {
        status: resolvedStatus as any,
        isRevoked,
        revokedAt: isRevoked ? new Date() : existing.revokedAt,
        revokedByUserId: isRevoked ? validActorId : existing.revokedByUserId,
        revocationReason: isRevoked ? remarks : existing.revocationReason,
        remarks: remarks || existing.remarks,
      },
    });

    await writeCertificateAuditLog(tx, {
      institutionId,
      applicationId: existing.applicationId,
      issuedCertificateId: existing.id,
      studentId: existing.studentId,
      action: isRevoked ? "CERTIFICATE_REVOKED" : "CERTIFICATE_STATUS_UPDATED",
      previousStatus: existing.status,
      newStatus: resolvedStatus,
      reason: remarks || `Certificate status updated to ${resolvedStatus}.`,
      actorUserId: validActorId,
    });

    return updated;
  });
}

export async function getCertificateAuditLogs(institutionId: string) {
  try {
    return await db.certificateAuditLog.findMany({
      where: { institutionId },
      include: {
        student: { select: { firstName: true, lastName: true, fullName: true } },
        issuedCertificate: { select: { certificateNumber: true } },
        application: { select: { applicationNumber: true } },
        performedByUser: { select: { fullName: true, role: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
  } catch (err) {
    console.warn("Unable to query CertificateAuditLog:", err);
    return [];
  }
}
