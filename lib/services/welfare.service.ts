import db from "@/lib/db";
import { getDefaultPermissionsForRole, hasPermission, PERMISSIONS } from "@/lib/security/rbac";
import { recordAuditLog } from "@/lib/services/institution-admin.service";

export const HEALTH_CATEGORIES = [
  "INFIRMARY_VISIT",
  "INJURY",
  "ALLERGY_ALERT",
  "CHRONIC_CARE",
  "MEDICATION",
  "MENTAL_WELLBEING",
  "OTHER",
] as const;

export const DISCIPLINE_TYPES = [
  "COUNSELLING",
  "DISCIPLINARY",
  "BEHAVIOURAL_SUPPORT",
  "SAFEGUARDING",
  "POSITIVE_RECOGNITION",
] as const;

export const WELFARE_SEVERITIES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"] as const;

export interface WelfareViewerContext {
  userId: string;
  role: string;
  permissions?: string[];
}

function resolveViewerPermissions(viewer: WelfareViewerContext): string[] {
  return viewer.permissions !== undefined
    ? viewer.permissions
    : getDefaultPermissionsForRole(viewer.role);
}

export function canViewConfidentialWelfare(viewer: WelfareViewerContext): boolean {
  return hasPermission(resolveViewerPermissions(viewer), PERMISSIONS.WELFARE_READ, viewer.role);
}

export function canWriteConfidentialWelfare(viewer: WelfareViewerContext): boolean {
  return hasPermission(resolveViewerPermissions(viewer), PERMISSIONS.WELFARE_WRITE, viewer.role);
}

/**
 * Masks sensitive notes and safeguarding/mental-wellbeing details unless the viewer holds
 * WELFARE_READ permission, or the record was explicitly shared with parents.
 */
export function sanitizeHealthIncidentForViewer<T extends Record<string, any>>(
  record: T,
  viewer: WelfareViewerContext
): T | null {
  const roleUpper = (viewer.role || "").toUpperCase();
  const isFullWelfare = canViewConfidentialWelfare(viewer);

  if (roleUpper === "PARENT" || roleUpper === "STUDENT") {
    if (!record.sharedWithParent) return null;
    return {
      ...record,
      summary: record.parentVisibleSummary || record.summary,
      confidentialNotes: null,
      actionTaken: null,
      recordedByUserId: null,
    };
  }

  if (isFullWelfare) {
    return record;
  }

  // Teachers / class teachers (non-WELFARE_READ): strip confidential notes; mask high-sensitivity mental-wellbeing details
  const isCreator = Boolean(viewer.userId && record.recordedByUserId === viewer.userId);
  const isHighSensitivity =
    record.isConfidential &&
    (record.category === "MENTAL_WELLBEING" || record.severity === "CRITICAL") &&
    !isCreator;

  return {
    ...record,
    summary: isHighSensitivity
      ? "Confidential health/wellbeing record on file (contact School Counsellor/Principal)."
      : record.summary,
    actionTaken: isHighSensitivity ? null : record.actionTaken,
    confidentialNotes: null,
  };
}

export function sanitizeDisciplineRecordForViewer<T extends Record<string, any>>(
  record: T,
  viewer: WelfareViewerContext
): T | null {
  const roleUpper = (viewer.role || "").toUpperCase();
  const isFullWelfare = canViewConfidentialWelfare(viewer);

  if (roleUpper === "PARENT" || roleUpper === "STUDENT") {
    if (!record.sharedWithParent) return null;
    return {
      ...record,
      summary: record.parentVisibleSummary || record.summary,
      counsellingNotes: null,
      confidentialNotes: null,
      actionTaken: null,
      counselledByUserId: null,
      reportedByUserId: null,
    };
  }

  if (isFullWelfare) {
    return record;
  }

  // Teachers / class teachers (non-WELFARE_READ): strip confidential & counselling notes; mask safeguarding records
  const isCreator = Boolean(viewer.userId && record.reportedByUserId === viewer.userId);
  const isRestrictedCategory =
    record.isConfidential &&
    (record.recordType === "SAFEGUARDING" || record.recordType === "COUNSELLING") &&
    !isCreator;

  return {
    ...record,
    title: isRestrictedCategory ? "Confidential Welfare / Counselling Case" : record.title,
    summary: isRestrictedCategory
      ? "Restricted counselling/safeguarding record managed by School Welfare Team."
      : record.summary,
    actionTaken: isRestrictedCategory ? null : record.actionTaken,
    counsellingNotes: null,
    confidentialNotes: null,
  };
}

function createTenantError(message: string, statusCode = 404): Error {
  const err: any = new Error(message);
  err.statusCode = statusCode;
  return err;
}

export async function listWelfareOverview(params: {
  institutionId: string;
  divisionId?: string | null;
  studentId?: string | null;
  sectionIds?: string[] | null;
  status?: string | null;
  viewer: WelfareViewerContext;
}) {
  const { institutionId, divisionId, studentId, sectionIds, status, viewer } = params;

  if (Array.isArray(sectionIds) && sectionIds.length === 0) {
    return {
      healthIncidents: [],
      disciplineRecords: [],
      students: [],
      viewerAccess: {
        canViewConfidential: hasPermission(viewer.permissions, PERMISSIONS.WELFARE_READ, viewer.role),
        canManageWelfare: hasPermission(viewer.permissions, PERMISSIONS.WELFARE_WRITE, viewer.role),
      },
      summary: {
        openHealthCount: 0,
        criticalHealthCount: 0,
        openDisciplineCount: 0,
        followUpsDue: 0,
      },
    };
  }

  const studentWhere: any = { institutionId };
  if (divisionId) studentWhere.currentDivisionId = divisionId;
  if (sectionIds && sectionIds.length > 0) {
    studentWhere.currentSectionId = { in: sectionIds };
  }

  const baseWhere: any = { institutionId };
  if (divisionId) baseWhere.divisionId = divisionId;
  if (studentId) baseWhere.studentId = studentId;
  if (status && status !== "ALL") baseWhere.status = status;
  if (sectionIds && sectionIds.length > 0) {
    baseWhere.student = { currentSectionId: { in: sectionIds } };
  }

  const [healthRows, disciplineRows, students] = await Promise.all([
    db.studentHealthIncident.findMany({
      where: baseWhere,
      include: {
        student: {
          select: {
            id: true,
            fullName: true,
            rollNumber: true,
            admissionNumber: true,
            currentSection: true,
            currentClass: { select: { name: true } },
            bloodGroup: true,
            allergies: true,
          },
        },
      },
      orderBy: [{ incidentDate: "desc" }, { createdAt: "desc" }],
      take: 100,
    }),
    db.studentDisciplineRecord.findMany({
      where: baseWhere,
      include: {
        student: {
          select: {
            id: true,
            fullName: true,
            rollNumber: true,
            admissionNumber: true,
            currentSection: true,
            currentClass: { select: { name: true } },
          },
        },
      },
      orderBy: [{ incidentDate: "desc" }, { createdAt: "desc" }],
      take: 100,
    }),
    db.student.findMany({
      where: studentWhere,
      select: {
        id: true,
        fullName: true,
        rollNumber: true,
        admissionNumber: true,
        currentSection: true,
        currentDivisionId: true,
        currentClass: { select: { name: true } },
        bloodGroup: true,
        allergies: true,
      },
      orderBy: { fullName: "asc" },
      take: 250,
    }),
  ]);

  const sanitizedHealth = healthRows
    .map((r: any) => sanitizeHealthIncidentForViewer(r, viewer))
    .filter(Boolean);

  const sanitizedDiscipline = disciplineRows
    .map((r: any) => sanitizeDisciplineRecordForViewer(r, viewer))
    .filter(Boolean);

  return {
    healthIncidents: sanitizedHealth,
    disciplineRecords: sanitizedDiscipline,
    students,
    viewerAccess: {
      canViewConfidential: canViewConfidentialWelfare(viewer),
      canManageWelfare: canWriteConfidentialWelfare(viewer),
    },
    summary: {
      openHealthCount: sanitizedHealth.filter((h: any) => h.status !== "RESOLVED").length,
      criticalHealthCount: sanitizedHealth.filter(
        (h: any) => h.status !== "RESOLVED" && (h.severity === "HIGH" || h.severity === "CRITICAL")
      ).length,
      openDisciplineCount: sanitizedDiscipline.filter((d: any) => d.status !== "RESOLVED").length,
      followUpsDue: [...sanitizedHealth, ...sanitizedDiscipline].filter(
        (r: any) => r.followUpRequired && r.status !== "RESOLVED"
      ).length,
    },
  };
}

export async function createHealthIncident(params: {
  institutionId: string;
  studentId: string;
  divisionId?: string | null;
  category?: string;
  severity?: string;
  incidentDate?: string | Date;
  summary: string;
  actionTaken?: string | null;
  confidentialNotes?: string | null;
  isConfidential?: boolean;
  sharedWithParent?: boolean;
  parentVisibleSummary?: string | null;
  followUpRequired?: boolean;
  followUpDate?: string | null;
  status?: string;
  actor: { userId: string; role: string; fullName?: string | null; permissions?: string[] };
}) {
  const student = await db.student.findFirst({
    where: { id: params.studentId, institutionId: params.institutionId },
    select: { id: true, currentDivisionId: true, fullName: true },
  });
  if (!student) {
    throw createTenantError("Student does not belong to this institution.", 404);
  }

  const allowConfidentialFields =
    canWriteConfidentialWelfare({
      userId: params.actor.userId,
      role: params.actor.role,
      permissions: params.actor.permissions,
    }) || (params.actor.role || "").toUpperCase() === "TEACHER";

  const sharedWithParent = Boolean(params.sharedWithParent);

  const created = await db.studentHealthIncident.create({
    data: {
      institutionId: params.institutionId,
      divisionId: params.divisionId || student.currentDivisionId || null,
      studentId: student.id,
      incidentDate: params.incidentDate ? new Date(params.incidentDate) : new Date(),
      category: params.category || "INFIRMARY_VISIT",
      severity: params.severity || "LOW",
      summary: params.summary.trim(),
      actionTaken: params.actionTaken?.trim() || null,
      confidentialNotes: allowConfidentialFields ? params.confidentialNotes?.trim() || null : null,
      isConfidential: params.isConfidential ?? true,
      sharedWithParent,
      parentVisibleSummary: sharedWithParent ? params.parentVisibleSummary?.trim() || params.summary.trim() : null,
      parentNotifiedAt: sharedWithParent ? new Date() : null,
      followUpRequired: Boolean(params.followUpRequired),
      followUpDate: params.followUpDate ? new Date(params.followUpDate) : null,
      status: params.status || "OPEN",
      recordedByUserId: params.actor.userId,
      recordedByRole: params.actor.role,
      recordedByName: params.actor.fullName || null,
    },
  });

  await recordAuditLog(db, {
    institutionId: params.institutionId,
    userId: params.actor.userId,
    action: "CREATE_HEALTH_INCIDENT",
    entityType: "student_health_incidents",
    entityId: created.id,
    newValuesJson: JSON.stringify({
      studentId: student.id,
      category: created.category,
      severity: created.severity,
      sharedWithParent: created.sharedWithParent,
    }),
  }).catch(() => {});

  return created;
}

export async function createDisciplineRecord(params: {
  institutionId: string;
  studentId: string;
  divisionId?: string | null;
  recordType?: string;
  severity?: string;
  incidentDate?: string | Date;
  title: string;
  summary: string;
  actionTaken?: string | null;
  counsellingNotes?: string | null;
  confidentialNotes?: string | null;
  isConfidential?: boolean;
  sharedWithParent?: boolean;
  parentVisibleSummary?: string | null;
  followUpRequired?: boolean;
  followUpDate?: string | null;
  status?: string;
  actor: { userId: string; role: string; fullName?: string | null; permissions?: string[] };
}) {
  const student = await db.student.findFirst({
    where: { id: params.studentId, institutionId: params.institutionId },
    select: { id: true, currentDivisionId: true, fullName: true },
  });
  if (!student) {
    throw createTenantError("Student does not belong to this institution.", 404);
  }

  const isWelfareWriter = canWriteConfidentialWelfare({
    userId: params.actor.userId,
    role: params.actor.role,
    permissions: params.actor.permissions,
  });
  const sharedWithParent = Boolean(params.sharedWithParent);

  const created = await db.studentDisciplineRecord.create({
    data: {
      institutionId: params.institutionId,
      divisionId: params.divisionId || student.currentDivisionId || null,
      studentId: student.id,
      incidentDate: params.incidentDate ? new Date(params.incidentDate) : new Date(),
      recordType: params.recordType || "COUNSELLING",
      severity: params.severity || "LOW",
      title: params.title.trim(),
      summary: params.summary.trim(),
      actionTaken: params.actionTaken?.trim() || null,
      counsellingNotes: isWelfareWriter ? params.counsellingNotes?.trim() || null : null,
      confidentialNotes: isWelfareWriter ? params.confidentialNotes?.trim() || null : null,
      isConfidential: params.isConfidential ?? true,
      sharedWithParent,
      parentVisibleSummary: sharedWithParent ? params.parentVisibleSummary?.trim() || params.summary.trim() : null,
      parentNotifiedAt: sharedWithParent ? new Date() : null,
      followUpRequired: Boolean(params.followUpRequired),
      followUpDate: params.followUpDate ? new Date(params.followUpDate) : null,
      status: params.status || "OPEN",
      reportedByUserId: params.actor.userId,
      reportedByRole: params.actor.role,
      reportedByName: params.actor.fullName || null,
      counselledByUserId: isWelfareWriter ? params.actor.userId : null,
    },
  });

  await recordAuditLog(db, {
    institutionId: params.institutionId,
    userId: params.actor.userId,
    action: "CREATE_DISCIPLINE_RECORD",
    entityType: "student_discipline_records",
    entityId: created.id,
    newValuesJson: JSON.stringify({
      studentId: student.id,
      recordType: created.recordType,
      severity: created.severity,
      sharedWithParent: created.sharedWithParent,
    }),
  }).catch(() => {});

  return created;
}

export async function updateWelfareRecord(params: {
  institutionId: string;
  kind: "HEALTH" | "DISCIPLINE";
  id: string;
  status?: string;
  actionTaken?: string | null;
  confidentialNotes?: string | null;
  counsellingNotes?: string | null;
  sharedWithParent?: boolean;
  parentVisibleSummary?: string | null;
  followUpRequired?: boolean;
  followUpDate?: string | null;
  actor: { userId: string; role: string; permissions?: string[] };
}) {
  if (
    !canWriteConfidentialWelfare({
      userId: params.actor.userId,
      role: params.actor.role,
      permissions: params.actor.permissions,
    })
  ) {
    throw createTenantError("Forbidden: WELFARE_WRITE permission is required to update welfare records.", 403);
  }

  if (params.kind === "HEALTH") {
    const existing = await db.studentHealthIncident.findFirst({
      where: { id: params.id, institutionId: params.institutionId },
    });
    if (!existing) throw createTenantError("Health incident not found in this institution.", 404);

    const updated = await db.studentHealthIncident.update({
      where: { id: existing.id },
      data: {
        ...(params.status ? { status: params.status } : {}),
        ...(params.actionTaken !== undefined ? { actionTaken: params.actionTaken } : {}),
        ...(params.confidentialNotes !== undefined ? { confidentialNotes: params.confidentialNotes } : {}),
        ...(params.sharedWithParent !== undefined
          ? {
              sharedWithParent: params.sharedWithParent,
              parentNotifiedAt: params.sharedWithParent ? existing.parentNotifiedAt || new Date() : null,
            }
          : {}),
        ...(params.parentVisibleSummary !== undefined
          ? { parentVisibleSummary: params.parentVisibleSummary }
          : {}),
        ...(params.followUpRequired !== undefined ? { followUpRequired: params.followUpRequired } : {}),
        ...(params.followUpDate !== undefined
          ? { followUpDate: params.followUpDate ? new Date(params.followUpDate) : null }
          : {}),
      },
    });
    await recordAuditLog(db, {
      institutionId: params.institutionId,
      userId: params.actor.userId,
      action: "UPDATE_HEALTH_INCIDENT",
      entityType: "student_health_incidents",
      entityId: updated.id,
      newValuesJson: JSON.stringify({ status: updated.status, sharedWithParent: updated.sharedWithParent }),
    }).catch(() => {});
    return updated;
  }

  const existing = await db.studentDisciplineRecord.findFirst({
    where: { id: params.id, institutionId: params.institutionId },
  });
  if (!existing) throw createTenantError("Discipline/counselling record not found in this institution.", 404);

  const updated = await db.studentDisciplineRecord.update({
    where: { id: existing.id },
    data: {
      ...(params.status ? { status: params.status } : {}),
      ...(params.actionTaken !== undefined ? { actionTaken: params.actionTaken } : {}),
      ...(params.counsellingNotes !== undefined ? { counsellingNotes: params.counsellingNotes } : {}),
      ...(params.confidentialNotes !== undefined ? { confidentialNotes: params.confidentialNotes } : {}),
      ...(params.sharedWithParent !== undefined
        ? {
            sharedWithParent: params.sharedWithParent,
            parentNotifiedAt: params.sharedWithParent ? existing.parentNotifiedAt || new Date() : null,
          }
        : {}),
      ...(params.parentVisibleSummary !== undefined
        ? { parentVisibleSummary: params.parentVisibleSummary }
        : {}),
      ...(params.followUpRequired !== undefined ? { followUpRequired: params.followUpRequired } : {}),
      ...(params.followUpDate !== undefined
        ? { followUpDate: params.followUpDate ? new Date(params.followUpDate) : null }
        : {}),
      counselledByUserId: existing.counselledByUserId || params.actor.userId,
    },
  });
  await recordAuditLog(db, {
    institutionId: params.institutionId,
    userId: params.actor.userId,
    action: "UPDATE_DISCIPLINE_RECORD",
    entityType: "student_discipline_records",
    entityId: updated.id,
    newValuesJson: JSON.stringify({ status: updated.status, sharedWithParent: updated.sharedWithParent }),
  }).catch(() => {});
  return updated;
}
