import crypto from "crypto";
import db from "@/lib/db";
import {
  assertAdmissionApplicationAccess,
  getStoredAdmissionDocumentsMap,
  type StoredAdmissionDocument,
} from "@/lib/services/admission-documents.service";
import { getStoredAdmissionProfilesMap } from "@/lib/services/admission-profile.service";
import { hasAdmissionApplicationDepartmentColumn } from "@/lib/services/department-compat";
import { sendNotification } from "@/lib/services/notification.service";

export type AdmissionFollowUpStatus = "PENDING" | "COMPLETED" | "CANCELLED";
export type AdmissionFollowUpDueState =
  | "OVERDUE"
  | "DUE_TODAY"
  | "UPCOMING"
  | "COMPLETED"
  | "CANCELLED";
export type AdmissionFollowUpChannel =
  | "PHONE"
  | "EMAIL"
  | "IN_PERSON"
  | "SMS"
  | "WHATSAPP";

export interface AdmissionFollowUpRecord {
  id: string;
  applicationId: string;
  applicantName: string;
  applicationNumber: string;
  divisionId?: string | null;
  divisionType?: string | null;
  followUpDate: string;
  nextFollowUpDate?: string | null;
  channel: string;
  notes: string;
  outcomeNotes?: string | null;
  status: AdmissionFollowUpStatus;
  createdBy: string;
  createdAt: string;
  updatedAt?: string;
  updatedBy?: string;
  completedAt?: string | null;
  dueState?: AdmissionFollowUpDueState;
}

export interface FollowUpNotificationHistoryEntry {
  id: string;
  dedupeKey: string;
  followUpId: string;
  applicationId: string;
  applicationNumber: string;
  divisionId: string | null;
  eventType: "SCHEDULED" | "RESCHEDULED" | "DUE_TODAY" | "OVERDUE" | "COMPLETED";
  channels: string[];
  deliveryMode: string;
  recipientCount: number;
  title: string;
  previewMessage: string;
  createdAt: string;
  createdBy: string;
}

export interface ActionRequiredApplicationSummary {
  applicationId: string;
  applicationNumber: string;
  applicantName: string;
  divisionId: string | null;
  divisionType: string | null;
  status: string;
  documentStatus: string;
  missingCount: number;
  rejectedCount: number;
  missingDocumentNames: string[];
  reasons: string[];
  hasPendingFollowUp: boolean;
  activeFollowUpDate: string | null;
  activeFollowUpDueState: AdmissionFollowUpDueState | null;
}

const FOLLOWUPS_KEY_PREFIX = "admission_followups:";
const DEDUPE_KEY_PREFIX = "admission_followup_notif_dedupe:";
const HISTORY_KEY_PREFIX = "admission_followup_notif_history:";
const ALLOWED_CHANNELS = new Set<string>(["PHONE", "EMAIL", "IN_PERSON", "SMS", "WHATSAPP"]);
const ADMISSION_ADMIN_ROLES = new Set<string>([
  "ADMIN",
  "INSTITUTION_ADMIN",
  "PRINCIPAL",
  "VICE_PRINCIPAL",
  "ADMISSIONS_OFFICER",
]);

function followUpError(message: string, statusCode = 400): Error & { statusCode: number } {
  const err = new Error(message) as Error & { statusCode: number };
  err.statusCode = statusCode;
  return err;
}

export function getTodayDateIso(overrideDate?: string): string {
  if (overrideDate && /^\d{4}-\d{2}-\d{2}$/.test(overrideDate)) {
    return overrideDate;
  }
  return new Date().toISOString().slice(0, 10);
}

export function normalizeFollowUpDate(rawDate: unknown, label = "Follow-up date"): string {
  const str = String(rawDate || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    throw followUpError(`${label} must be a valid YYYY-MM-DD date.`, 400);
  }
  const parsed = new Date(`${str}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== str) {
    throw followUpError(`${label} is invalid.`, 400);
  }
  return str;
}

export function classifyFollowUpDueState(
  record: Pick<AdmissionFollowUpRecord, "status" | "followUpDate">,
  todayStr = getTodayDateIso()
): AdmissionFollowUpDueState {
  const st = String(record.status || "PENDING").toUpperCase();
  if (st === "COMPLETED") return "COMPLETED";
  if (st === "CANCELLED") return "CANCELLED";
  const datePart = String(record.followUpDate || "").slice(0, 10);
  if (!datePart) return "UPCOMING";
  if (datePart < todayStr) return "OVERDUE";
  if (datePart === todayStr) return "DUE_TODAY";
  return "UPCOMING";
}

async function readSettingArray<T>(key: string): Promise<T[]> {
  const setting = await db.platformSetting.findUnique({ where: { key } }).catch(() => null);
  return Array.isArray(setting?.value) ? (setting.value as unknown as T[]) : [];
}

async function writeSettingArray(key: string, value: unknown[], description: string) {
  await db.platformSetting.upsert({
    where: { key },
    create: { key, value: value as any, description },
    update: { value: value as any },
  });
}

async function recordFollowUpAudit(params: {
  institutionId: string;
  userId: string;
  action: string;
  entityId: string;
  payload: unknown;
}) {
  try {
    await db.auditLog.create({
      data: {
        institutionId: params.institutionId,
        userId: params.userId,
        action: params.action,
        entityType: "ADMISSION_APPLICATION",
        entityId: params.entityId,
        newValuesJson: JSON.stringify(params.payload),
      },
    });
  } catch (err: any) {
    console.warn("[admission-followups] auditLog warning:", err?.message);
  }
}

export async function resolveAuthorizedAdmissionRecipientUserIds(
  institutionId: string
): Promise<string[]> {
  const ids = new Set<string>();

  const directUsers = await db.user
    .findMany({
      where: {
        institutionId,
        isActive: true,
        role: { in: Array.from(ADMISSION_ADMIN_ROLES) },
      },
      select: { id: true },
    })
    .catch(() => []);
  for (const u of directUsers) {
    if (u.id) ids.add(u.id);
  }

  if (typeof (db as any).institutionMembership?.findMany === "function") {
    const memberships = await (db as any).institutionMembership
      .findMany({
        where: { institutionId, status: "ACTIVE" },
        select: {
          userId: true,
          user: { select: { id: true, status: true } },
          roles: {
            select: {
              role: {
                select: {
                  code: true,
                  permissions: {
                    select: {
                      permission: { select: { code: true } },
                    },
                  },
                },
              },
            },
          },
        },
      })
      .catch(() => []);

    for (const mem of memberships || []) {
      if (!mem?.userId || (mem?.user?.status && mem.user.status !== "ACTIVE")) continue;
      const hasAdmissionRole = (mem.roles || []).some((mr: any) => {
        const code = String(mr?.role?.code || "").toUpperCase();
        if (ADMISSION_ADMIN_ROLES.has(code)) return true;
        return (mr?.role?.permissions || []).some((rp: any) => {
          const perm = String(rp?.permission?.code || "").toLowerCase();
          return (
            perm === "admin:all" ||
            perm === "admissions:read" ||
            perm === "admissions:write" ||
            perm === "admissions:approve"
          );
        });
      });
      if (hasAdmissionRole) {
        ids.add(mem.userId);
      }
    }
  }

  return Array.from(ids);
}

async function resolveAppDivisionMap(institutionId: string): Promise<Map<string, string | null>> {
  const [apps, profilesMap] = await Promise.all([
    db.admissionApplication
      .findMany({
        where: { institutionId },
        select: { id: true, course: { select: { divisionId: true } } },
      })
      .catch(() => []),
    getStoredAdmissionProfilesMap(institutionId).catch(() => new Map()),
  ]);
  const map = new Map<string, string | null>();
  for (const a of apps) {
    const profileDiv = profilesMap.get(a.id)?.divisionId ?? null;
    map.set(a.id, profileDiv ?? a.course?.divisionId ?? null);
  }
  return map;
}

function buildRedactedNotificationCopy(
  eventType: FollowUpNotificationHistoryEntry["eventType"],
  followUp: AdmissionFollowUpRecord
): { title: string; message: string } {
  // Privacy rule: exclude applicant email, phone, DOB, and guardian personal details
  const ref = followUp.applicationNumber;
  const channelLabel = String(followUp.channel || "PHONE").toUpperCase();
  if (eventType === "OVERDUE") {
    return {
      title: `Overdue Admission Follow-up: ${ref}`,
      message: `Scheduled ${channelLabel} follow-up from ${followUp.followUpDate} for application ${ref} is overdue. Open Admissions Follow-ups to complete action.`,
    };
  }
  if (eventType === "DUE_TODAY") {
    return {
      title: `Admission Follow-up Due Today: ${ref}`,
      message: `${channelLabel} follow-up for application ${ref} is due today (${followUp.followUpDate}). Open Admissions Follow-ups to update status.`,
    };
  }
  if (eventType === "RESCHEDULED") {
    return {
      title: `Admission Follow-up Rescheduled: ${ref}`,
      message: `Follow-up for application ${ref} has been rescheduled to ${followUp.followUpDate} via ${channelLabel}.`,
    };
  }
  if (eventType === "COMPLETED") {
    return {
      title: `Admission Follow-up Completed: ${ref}`,
      message: followUp.nextFollowUpDate
        ? `Follow-up for application ${ref} completed. Next follow-up scheduled for ${followUp.nextFollowUpDate}.`
        : `Follow-up for application ${ref} marked completed.`,
    };
  }
  return {
    title: `Admission Follow-up Scheduled: ${ref}`,
    message: `New ${channelLabel} follow-up scheduled for ${followUp.followUpDate} on application ${ref}.`,
  };
}

async function emitFollowUpNotificationEvent(params: {
  institutionId: string;
  followUp: AdmissionFollowUpRecord;
  eventType: FollowUpNotificationHistoryEntry["eventType"];
  dedupeKey: string;
  actorUserId?: string;
}): Promise<{ dispatched: boolean; deduped: boolean; entry?: FollowUpNotificationHistoryEntry }> {
  const dedupeStorageKey = `${DEDUPE_KEY_PREFIX}${params.institutionId}`;
  const historyStorageKey = `${HISTORY_KEY_PREFIX}${params.institutionId}`;

  const existingDedupeKeys = await readSettingArray<string>(dedupeStorageKey);
  if (existingDedupeKeys.includes(params.dedupeKey)) {
    return { dispatched: false, deduped: true };
  }

  const recipientUserIds = await resolveAuthorizedAdmissionRecipientUserIds(params.institutionId);
  if (recipientUserIds.length === 0) {
    return { dispatched: false, deduped: false };
  }

  const { title, message } = buildRedactedNotificationCopy(params.eventType, params.followUp);

  // Use existing sendNotification with suppressExternalEmail=true so local/test never dispatches real email/SMS
  await sendNotification({
    institutionId: params.institutionId,
    recipientUserIds,
    title,
    message,
    category: "ADMISSION_FOLLOWUP",
    mandatory: true,
    suppressExternalEmail: true,
  });

  const channelUpper = String(params.followUp.channel || "PHONE").toUpperCase();
  const channels =
    channelUpper === "EMAIL" || channelUpper === "SMS" || channelUpper === "WHATSAPP"
      ? ["IN_APP", `${channelUpper}_SIMULATED`]
      : ["IN_APP"];

  const entry: FollowUpNotificationHistoryEntry = {
    id: crypto.randomUUID(),
    dedupeKey: params.dedupeKey,
    followUpId: params.followUp.id,
    applicationId: params.followUp.applicationId,
    applicationNumber: params.followUp.applicationNumber,
    divisionId: params.followUp.divisionId ?? null,
    eventType: params.eventType,
    channels,
    deliveryMode: "IN_APP_MOCKED_LOCAL",
    recipientCount: recipientUserIds.length,
    title,
    previewMessage: message,
    createdAt: new Date().toISOString(),
    createdBy: params.actorUserId || "SYSTEM_REMINDER",
  };

  const nextDedupe = [params.dedupeKey, ...existingDedupeKeys].slice(0, 500);
  const existingHistory = await readSettingArray<FollowUpNotificationHistoryEntry>(historyStorageKey);
  const nextHistory = [entry, ...existingHistory].slice(0, 300);

  await Promise.all([
    writeSettingArray(
      dedupeStorageKey,
      nextDedupe,
      `Admission follow-up notification dedupe keys for ${params.institutionId}`
    ),
    writeSettingArray(
      historyStorageKey,
      nextHistory,
      `Admission follow-up notification history for ${params.institutionId}`
    ),
    recordFollowUpAudit({
      institutionId: params.institutionId,
      userId: params.actorUserId || recipientUserIds[0],
      action: "ADMISSION_FOLLOWUP_NOTIFICATION_SENT",
      entityId: params.followUp.applicationId,
      payload: entry,
    }),
  ]);

  return { dispatched: true, deduped: false, entry };
}

export async function listAdmissionFollowUps(
  institutionId: string,
  options?: {
    applicationId?: string;
    divisionId?: string;
    todayDate?: string;
  }
): Promise<AdmissionFollowUpRecord[]> {
  const key = `${FOLLOWUPS_KEY_PREFIX}${institutionId}`;
  const rawList = await readSettingArray<AdmissionFollowUpRecord>(key);
  const todayStr = getTodayDateIso(options?.todayDate);
  const appDivisionMap = options?.divisionId
    ? await resolveAppDivisionMap(institutionId)
    : null;

  return rawList
    .map((f) => ({
      ...f,
      dueState: classifyFollowUpDueState(f, todayStr),
    }))
    .filter((f) => {
      if (options?.applicationId && f.applicationId !== options.applicationId) return false;
      if (options?.divisionId) {
        const div = f.divisionId ?? appDivisionMap?.get(f.applicationId) ?? null;
        if (div !== options.divisionId) return false;
      }
      return true;
    });
}

export async function identifyApplicationsRequiringFollowUp(params: {
  institutionId: string;
  divisionId?: string;
  todayDate?: string;
}): Promise<ActionRequiredApplicationSummary[]> {
  const hasDeptColumn = await hasAdmissionApplicationDepartmentColumn().catch(() => false);
  const [apps, docsMap, profilesMap, followUps] = await Promise.all([
    db.admissionApplication.findMany({
      where: {
        institutionId: params.institutionId,
        convertedStudentId: null,
        status: { notIn: ["REJECTED", "ENROLLED"] },
      },
      select: {
        id: true,
        applicationNumber: true,
        fullName: true,
        status: true,
        documentStatus: true,
        course: { select: { divisionId: true } },
        ...(hasDeptColumn ? { department: { select: { divisionId: true } } } : {}),
      },
      orderBy: { createdAt: "desc" },
    }),
    getStoredAdmissionDocumentsMap(params.institutionId).catch(() => new Map()),
    getStoredAdmissionProfilesMap(params.institutionId).catch(() => new Map()),
    listAdmissionFollowUps(params.institutionId, { todayDate: params.todayDate }),
  ]);

  const results: ActionRequiredApplicationSummary[] = [];

  for (const app of apps) {
    const profile = profilesMap.get(app.id);
    const divisionId =
      profile?.divisionId ??
      app.course?.divisionId ??
      (app as any).department?.divisionId ??
      null;

    if (params.divisionId && divisionId && divisionId !== params.divisionId) {
      continue;
    }
    if (params.divisionId && !divisionId) {
      continue;
    }

    const docs = docsMap.get(app.id) || [];
    const missingDocNames = docs
      .filter((d: StoredAdmissionDocument) => !d.isSubmitted)
      .map((d: StoredAdmissionDocument) => d.documentName);
    const rejectedCount = docs.filter(
      (d: StoredAdmissionDocument) => d.isSubmitted && d.verificationStatus === "REJECTED"
    ).length;

    const statusUpper = String(app.status || "SUBMITTED").toUpperCase();
    const docStatusUpper = String(app.documentStatus || "PENDING").toUpperCase();
    const awaitingReview = ["SUBMITTED", "UNDER_REVIEW", "ASSESSMENT_INTERVIEW", "WAITLISTED"].includes(statusUpper);
    const missingOrRejectedDocs =
      docStatusUpper !== "VERIFIED" || missingDocNames.length > 0 || rejectedCount > 0;

    if (!awaitingReview && !missingOrRejectedDocs) continue;

    const reasons: string[] = [];
    if (awaitingReview) reasons.push(`Awaiting review (${statusUpper.replace(/_/g, " ")})`);
    if (missingDocNames.length > 0) reasons.push(`${missingDocNames.length} document(s) missing`);
    if (rejectedCount > 0) reasons.push(`${rejectedCount} document(s) rejected`);
    if (missingDocNames.length === 0 && rejectedCount === 0 && docStatusUpper !== "VERIFIED") {
      reasons.push(`Document verification ${docStatusUpper.replace(/_/g, " ")}`);
    }

    const appFollowUps = followUps.filter((f) => f.applicationId === app.id);
    const activePending = appFollowUps.find((f) => f.status === "PENDING") || null;

    results.push({
      applicationId: app.id,
      applicationNumber: app.applicationNumber,
      applicantName: app.fullName,
      divisionId,
      divisionType: profile?.divisionType ?? null,
      status: statusUpper,
      documentStatus: docStatusUpper,
      missingCount: missingDocNames.length,
      rejectedCount,
      missingDocumentNames: missingDocNames,
      reasons,
      hasPendingFollowUp: Boolean(activePending),
      activeFollowUpDate: activePending?.followUpDate ?? null,
      activeFollowUpDueState: activePending?.dueState ?? null,
    });
  }

  return results;
}

export async function getAdmissionFollowUpOverview(params: {
  institutionId: string;
  divisionId?: string;
  applicationId?: string;
  todayDate?: string;
}) {
  const [followUps, actionRequired, rawHistory, appDivisionMap] = await Promise.all([
    listAdmissionFollowUps(params.institutionId, {
      applicationId: params.applicationId,
      divisionId: params.divisionId,
      todayDate: params.todayDate,
    }),
    identifyApplicationsRequiringFollowUp({
      institutionId: params.institutionId,
      divisionId: params.divisionId,
      todayDate: params.todayDate,
    }),
    readSettingArray<FollowUpNotificationHistoryEntry>(
      `${HISTORY_KEY_PREFIX}${params.institutionId}`
    ),
    params.divisionId ? resolveAppDivisionMap(params.institutionId) : Promise.resolve(null),
  ]);

  const notificationHistory = rawHistory.filter((entry) => {
    if (!params.divisionId) return true;
    const div = entry.divisionId ?? appDivisionMap?.get(entry.applicationId) ?? null;
    return div === params.divisionId;
  });

  const summary = {
    total: followUps.length,
    pending: followUps.filter((f) => f.status === "PENDING").length,
    dueToday: followUps.filter((f) => f.dueState === "DUE_TODAY").length,
    overdue: followUps.filter((f) => f.dueState === "OVERDUE").length,
    upcoming: followUps.filter((f) => f.dueState === "UPCOMING").length,
    completed: followUps.filter((f) => f.status === "COMPLETED").length,
    cancelled: followUps.filter((f) => f.status === "CANCELLED").length,
    actionRequiredCount: actionRequired.length,
  };

  return {
    followUps,
    actionRequired,
    notificationHistory,
    summary,
  };
}

export async function createAdmissionFollowUpWithNotification(params: {
  institutionId: string;
  applicationId: string;
  followUpDate: string;
  nextFollowUpDate?: string | null;
  channel?: string;
  notes: string;
  status?: AdmissionFollowUpStatus;
  actorUserId?: string;
  activeDivisionId?: string;
  todayDate?: string;
}) {
  const app = await assertAdmissionApplicationAccess(
    params.institutionId,
    params.applicationId,
    params.activeDivisionId
  );

  const followUpDate = normalizeFollowUpDate(params.followUpDate, "Follow-up date");
  const nextFollowUpDate = params.nextFollowUpDate?.trim()
    ? normalizeFollowUpDate(params.nextFollowUpDate, "Next follow-up date")
    : null;
  const trimmedNotes = String(params.notes || "").trim();
  if (!trimmedNotes) {
    throw followUpError("Follow-up notes are required.", 400);
  }
  const channelUpper = String(params.channel || "PHONE").trim().toUpperCase();
  const channel = ALLOWED_CHANNELS.has(channelUpper) ? channelUpper : "PHONE";
  const statusUpper = String(params.status || "PENDING").toUpperCase();
  const status: AdmissionFollowUpStatus =
    statusUpper === "COMPLETED" || statusUpper === "CANCELLED" ? statusUpper : "PENDING";

  const profilesMap = await getStoredAdmissionProfilesMap(params.institutionId).catch(() => new Map());
  const profile = profilesMap.get(app.id);
  const divisionId =
    profile?.divisionId ??
    (app as any).course?.divisionId ??
    (app as any).department?.divisionId ??
    params.activeDivisionId ??
    null;

  const key = `${FOLLOWUPS_KEY_PREFIX}${params.institutionId}`;
  const list = await readSettingArray<AdmissionFollowUpRecord>(key);
  const todayStr = getTodayDateIso(params.todayDate);

  const item: AdmissionFollowUpRecord = {
    id: crypto.randomUUID(),
    applicationId: app.id,
    applicantName: app.fullName,
    applicationNumber: app.applicationNumber,
    divisionId,
    divisionType: profile?.divisionType ?? null,
    followUpDate,
    nextFollowUpDate,
    channel,
    notes: trimmedNotes,
    status,
    createdBy: params.actorUserId || "ADMISSIONS_OFFICER",
    createdAt: new Date().toISOString(),
  };

  await writeSettingArray(
    key,
    [item, ...list],
    `Admission follow-ups for ${params.institutionId}`
  );

  await recordFollowUpAudit({
    institutionId: params.institutionId,
    userId: params.actorUserId || "admin",
    action: "ADMISSION_FOLLOWUP_SCHEDULED",
    entityId: app.id,
    payload: item,
  });

  const dueState = classifyFollowUpDueState(item, todayStr);
  const notificationResult = await emitFollowUpNotificationEvent({
    institutionId: params.institutionId,
    followUp: item,
    eventType: dueState === "OVERDUE" ? "OVERDUE" : dueState === "DUE_TODAY" ? "DUE_TODAY" : "SCHEDULED",
    dedupeKey:
      dueState === "OVERDUE"
        ? `overdue:${item.id}:${todayStr}`
        : dueState === "DUE_TODAY"
          ? `due_today:${item.id}:${todayStr}`
          : `scheduled:${item.id}:${item.followUpDate}`,
    actorUserId: params.actorUserId,
  });

  return {
    ...item,
    dueState,
    notificationDispatched: notificationResult.dispatched,
    notificationEntry: notificationResult.entry ?? null,
  };
}

export async function updateAdmissionFollowUpWithNotification(params: {
  institutionId: string;
  followUpId: string;
  status?: AdmissionFollowUpStatus;
  followUpDate?: string;
  nextFollowUpDate?: string | null;
  outcomeNotes?: string | null;
  notes?: string;
  channel?: string;
  actorUserId?: string;
  activeDivisionId?: string;
  todayDate?: string;
}) {
  const key = `${FOLLOWUPS_KEY_PREFIX}${params.institutionId}`;
  const list = await readSettingArray<AdmissionFollowUpRecord>(key);
  const idx = list.findIndex((f) => f.id === params.followUpId);
  if (idx === -1) {
    throw followUpError("Follow-up record not found or access denied.", 404);
  }

  const target = list[idx];
  await assertAdmissionApplicationAccess(
    params.institutionId,
    target.applicationId,
    params.activeDivisionId
  );

  const nextStatus = params.status
    ? (String(params.status).toUpperCase() as AdmissionFollowUpStatus)
    : target.status;
  if (!["PENDING", "COMPLETED", "CANCELLED"].includes(nextStatus)) {
    throw followUpError("Invalid follow-up status.", 400);
  }

  const nextDateNormalized = params.followUpDate?.trim()
    ? normalizeFollowUpDate(params.followUpDate, "Follow-up date")
    : target.followUpDate;
  const chainedNextDate = params.nextFollowUpDate?.trim()
    ? normalizeFollowUpDate(params.nextFollowUpDate, "Next follow-up date")
    : null;

  const nowIso = new Date().toISOString();
  const todayStr = getTodayDateIso(params.todayDate);

  const updated: AdmissionFollowUpRecord = {
    ...target,
    followUpDate: nextDateNormalized,
    nextFollowUpDate: chainedNextDate ?? target.nextFollowUpDate ?? null,
    notes: params.notes?.trim() ? params.notes.trim() : target.notes,
    outcomeNotes:
      params.outcomeNotes !== undefined
        ? params.outcomeNotes?.trim() || null
        : target.outcomeNotes ?? null,
    channel: params.channel && ALLOWED_CHANNELS.has(params.channel.toUpperCase())
      ? params.channel.toUpperCase()
      : target.channel,
    status: nextStatus,
    updatedAt: nowIso,
    updatedBy: params.actorUserId || "ADMISSIONS_OFFICER",
    completedAt: nextStatus === "COMPLETED" ? target.completedAt || nowIso : null,
  };

  let nextList = [...list];
  nextList[idx] = updated;

  let createdFollowUp: AdmissionFollowUpRecord | null = null;
  if (nextStatus === "COMPLETED" && chainedNextDate) {
    createdFollowUp = {
      id: crypto.randomUUID(),
      applicationId: target.applicationId,
      applicantName: target.applicantName,
      applicationNumber: target.applicationNumber,
      divisionId: target.divisionId ?? null,
      divisionType: target.divisionType ?? null,
      followUpDate: chainedNextDate,
      nextFollowUpDate: null,
      channel: updated.channel,
      notes: updated.outcomeNotes
        ? `Follow-up after completion: ${updated.outcomeNotes}`
        : `Scheduled next follow-up after ${target.followUpDate}`,
      status: "PENDING",
      createdBy: params.actorUserId || "ADMISSIONS_OFFICER",
      createdAt: nowIso,
    };
    nextList = [createdFollowUp, ...nextList];
  }

  await writeSettingArray(
    key,
    nextList,
    `Admission follow-ups for ${params.institutionId}`
  );

  await recordFollowUpAudit({
    institutionId: params.institutionId,
    userId: params.actorUserId || "admin",
    action: nextStatus === "COMPLETED" ? "ADMISSION_FOLLOWUP_COMPLETED" : "ADMISSION_FOLLOWUP_UPDATED",
    entityId: target.applicationId,
    payload: { updated, nextFollowUp: createdFollowUp },
  });

  if (createdFollowUp) {
    const nextDue = classifyFollowUpDueState(createdFollowUp, todayStr);
    await emitFollowUpNotificationEvent({
      institutionId: params.institutionId,
      followUp: createdFollowUp,
      eventType: nextDue === "OVERDUE" ? "OVERDUE" : nextDue === "DUE_TODAY" ? "DUE_TODAY" : "SCHEDULED",
      dedupeKey: `scheduled:${createdFollowUp.id}:${createdFollowUp.followUpDate}`,
      actorUserId: params.actorUserId,
    });
  } else if (nextDateNormalized !== target.followUpDate && nextStatus === "PENDING") {
    await emitFollowUpNotificationEvent({
      institutionId: params.institutionId,
      followUp: updated,
      eventType: "RESCHEDULED",
      dedupeKey: `rescheduled:${updated.id}:${updated.followUpDate}`,
      actorUserId: params.actorUserId,
    });
  } else if (nextStatus === "COMPLETED" && target.status !== "COMPLETED") {
    await emitFollowUpNotificationEvent({
      institutionId: params.institutionId,
      followUp: updated,
      eventType: "COMPLETED",
      dedupeKey: `completed:${updated.id}:${updated.nextFollowUpDate || "done"}`,
      actorUserId: params.actorUserId,
    });
  }

  return {
    ...updated,
    dueState: classifyFollowUpDueState(updated, todayStr),
    nextScheduledFollowUp: createdFollowUp
      ? { ...createdFollowUp, dueState: classifyFollowUpDueState(createdFollowUp, todayStr) }
      : null,
  };
}

export async function syncDueAdmissionFollowUpReminders(params: {
  institutionId: string;
  divisionId?: string;
  actorUserId?: string;
  todayDate?: string;
}) {
  const todayStr = getTodayDateIso(params.todayDate);
  const followUps = await listAdmissionFollowUps(params.institutionId, {
    divisionId: params.divisionId,
    todayDate: todayStr,
  });

  let sentCount = 0;
  let skippedDuplicatesCount = 0;
  let overdueCount = 0;
  let dueTodayCount = 0;
  const entries: FollowUpNotificationHistoryEntry[] = [];

  for (const f of followUps) {
    if (f.status !== "PENDING") continue;
    const dueState = classifyFollowUpDueState(f, todayStr);
    if (dueState !== "OVERDUE" && dueState !== "DUE_TODAY") continue;

    if (dueState === "OVERDUE") overdueCount++;
    if (dueState === "DUE_TODAY") dueTodayCount++;

    const dedupeKey =
      dueState === "OVERDUE"
        ? `overdue:${f.id}:${todayStr}`
        : `due_today:${f.id}:${todayStr}`;

    const res = await emitFollowUpNotificationEvent({
      institutionId: params.institutionId,
      followUp: f,
      eventType: dueState,
      dedupeKey,
      actorUserId: params.actorUserId,
    });
    if (res.dispatched && res.entry) {
      sentCount++;
      entries.push(res.entry);
    } else if (res.deduped) {
      skippedDuplicatesCount++;
    }
  }

  return {
    todayDate: todayStr,
    scannedCount: followUps.filter((f) => f.status === "PENDING").length,
    overdueCount,
    dueTodayCount,
    sentCount,
    skippedDuplicatesCount,
    notifications: entries,
  };
}
