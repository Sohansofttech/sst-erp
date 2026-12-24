import db from "../db";
import { prisma as platformDb } from "@/lib/super-admin/prisma";
import { sendAnnouncementNotification, sendEmail } from "./email.service";
import {
  resolveNotificationDeliveryForUser,
  STUDENT_PREFERENCES_SETTING_PREFIX,
} from "@/lib/student/settings";
import { getAnnouncementNotificationId } from "@/lib/super-admin/announcement-identity";

export interface CreateNotificationParams {
  institutionId: string;
  title: string;
  message: string;
  category:
    | "ACADEMIC"
    | "EXAMINATION"
    | "FEE"
    | "ANNOUNCEMENT"
    | "SYSTEM"
    | "EVENT"
    | "GENERAL"
    | "ADMISSION_FOLLOWUP";
  audienceRole?: "ALL" | "STUDENT" | "PARENT" | "TEACHER" | "CLASS_TEACHER" | "HOD" | "STAFF";
  recipientUserIds?: string[];
  mandatory?: boolean;
  suppressExternalEmail?: boolean;
}

const inFlightPlatformVisibility = new Map<
  string,
  Promise<{
    exactMapping: boolean;
    appActive: boolean;
    platformActive: boolean;
    platformInstitutionId: string | null;
    platformAnnouncements: Array<{
      id: string;
      status: string;
      targetAll: boolean;
      targets: Array<{ institutionId: string }>;
    }>;
  } | null>
>();

async function loadPlatformAnnouncementState(applicationInstitutionId: string) {
  const existing = inFlightPlatformVisibility.get(applicationInstitutionId);
  if (existing) return existing;

  const promise = (async () => {
    const isTransientPoolError = (err: unknown) => {
      const name = err instanceof Error ? err.name : "";
      const msg = err instanceof Error ? err.message : String(err);
      return (
        name === "DatabaseConfigurationError" ||
        /EMAXCONNSESSION|max clients|too many clients|timeout|pool|DatabaseConfigurationError|Database configuration error|53300/i.test(msg)
      );
    };

    let appInstitution: { id: string; name: string; code: string | null; isActive: boolean } | null = null;
    try {
      appInstitution = await db.institution.findUnique({
        where: { id: applicationInstitutionId },
        select: { id: true, name: true, code: true, isActive: true },
      });
    } catch (instErr) {
      if (!isTransientPoolError(instErr)) throw instErr;
      console.warn("[filterVisiblePlatformAnnouncements] Transient institution lookup skipped:", instErr instanceof Error ? instErr.message : instErr);
      return null;
    }

    const queryPlatformState = async (client: any) => {
      const platformInstitution = appInstitution
        ? await client.platformInstitution.findUnique({
            where: { id: appInstitution.id },
            select: { id: true, name: true, code: true, status: true, archivedAt: true },
          })
        : null;
      const platformAnnouncements = await client.platformNotification.findMany({
        where: {
          status: { in: ["PUBLISHED", "DEACTIVATED"] },
          OR: [
            { targetAll: true },
            ...(platformInstitution ? [{ targets: { some: { institutionId: platformInstitution.id } } }] : []),
          ],
        },
        select: { id: true, status: true, targetAll: true, targets: { select: { institutionId: true } } },
      });
      return { platformInstitution, platformAnnouncements };
    };

    type PlatformAnnouncementStateRow = {
      id: string;
      status: string;
      targetAll: boolean;
      targets: Array<{ institutionId: string }>;
    };
    let platformResult: {
      platformInstitution: {
        id: string;
        name: string;
        code: string | null;
        status: string;
        archivedAt: Date | null;
      } | null;
      platformAnnouncements: PlatformAnnouncementStateRow[];
    } | null = null;
    try {
      platformResult = await queryPlatformState(platformDb);
    } catch (platformErr) {
      if (!isTransientPoolError(platformErr)) {
        throw platformErr;
      }
      // Fall back to the already-warm primary pool before failing dashboard/portal reads
      try {
        if (typeof (db as any)?.platformInstitution?.findUnique === "function") {
          platformResult = await queryPlatformState(db);
        }
      } catch (fallbackErr) {
        console.warn("[filterVisiblePlatformAnnouncements] Transient platform lookup skipped:", fallbackErr instanceof Error ? fallbackErr.message : fallbackErr);
        return null;
      }
    }

    if (!platformResult) return null;

    const { platformInstitution, platformAnnouncements } = platformResult;
    const exactMapping = Boolean(
      platformInstitution &&
        appInstitution &&
        platformInstitution.id === appInstitution.id &&
        platformInstitution.name.trim() === appInstitution.name.trim() &&
        (!platformInstitution.code || !appInstitution.code || platformInstitution.code === appInstitution.code)
    );

    return {
      exactMapping,
      appActive: Boolean(appInstitution?.isActive),
      platformActive: Boolean(platformInstitution?.status === "ACTIVE" && !platformInstitution.archivedAt),
      platformInstitutionId: platformInstitution?.id ?? null,
      platformAnnouncements,
    };
  })();

  inFlightPlatformVisibility.set(applicationInstitutionId, promise);
  try {
    return await promise;
  } finally {
    if (inFlightPlatformVisibility.get(applicationInstitutionId) === promise) {
      inFlightPlatformVisibility.delete(applicationInstitutionId);
    }
  }
}

/** Keeps platform notices tied to the real app/platform registry mapping and current publish state. */
export async function filterVisiblePlatformAnnouncements<T extends { id: string; category: string; institutionId: string }>(rows: T[], applicationInstitutionId: string): Promise<T[]> {
  const announcementRows = rows.filter((row) => row.category === "ANNOUNCEMENT");
  if (announcementRows.length === 0) return rows;

  const state = await loadPlatformAnnouncementState(applicationInstitutionId);
  if (!state) {
    // Graceful degradation on transient pool exhaustion: hide unverified platform announcements while keeping non-announcement notifications intact
    return rows.filter((row) => row.category !== "ANNOUNCEMENT");
  }

  const platformStateByAppNotificationId = new Map<string, { isVisible: boolean }>();
  for (const announcement of state.platformAnnouncements) {
    const isTargeted =
      announcement.targetAll ||
      Boolean(
        state.exactMapping &&
          state.platformInstitutionId &&
          announcement.targets.some((target) => target.institutionId === state.platformInstitutionId)
      );
    platformStateByAppNotificationId.set(getAnnouncementNotificationId(announcement.id, applicationInstitutionId), {
      isVisible:
        announcement.status === "PUBLISHED" &&
        isTargeted &&
        state.exactMapping &&
        state.appActive &&
        state.platformActive,
    });
  }
  return rows.filter((row) => {
    if (row.category !== "ANNOUNCEMENT") return true;
    const platformState = platformStateByAppNotificationId.get(row.id);
    return !platformState || platformState.isVisible;
  });
}

/**
 * Reusable Notification Service
 * Section 25: Implement notifications for academic information, examinations, fees, and institution announcements.
 */
export async function sendNotification(params: CreateNotificationParams) {
  let userIds = params.recipientUserIds;
  let targetUsers: Array<{ id: string; email: string | null; name: string | null }> = [];

  if (userIds === undefined) {
    // When no explicit recipients are passed, broadcast to relevant roles in this institution
    targetUsers = await db.user.findMany({
      where: {
        institutionId: params.institutionId,
        isActive: true,
        ...(params.audienceRole && params.audienceRole !== "ALL"
          ? { role: params.audienceRole }
          : {}),
      },
      select: { id: true, email: true, name: true },
    });
    userIds = targetUsers.map((u) => u.id);
  } else {
    const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
    if (uniqueIds.length === 0) {
      // Explicit empty recipient list must never fall back to an institution-wide broadcast
      return null;
    }
    targetUsers = await db.user.findMany({
      where: {
        id: { in: uniqueIds },
        institutionId: params.institutionId,
      },
      select: { id: true, email: true, name: true },
    });
    userIds = targetUsers.map((u) => u.id);
    if (userIds.length === 0) {
      return null;
    }
  }

  const notif = await db.notification.create({
    data: {
      institutionId: params.institutionId,
      title: params.title,
      message: params.message,
      category: params.category,
      audienceRole: params.audienceRole || "ALL",
    },
  });

  if (userIds.length > 0) {
    const prefsByUserId = new Map<string, unknown>();
    if (params.category !== "SYSTEM" && !params.mandatory) {
      try {
        const findMany = (
          db as unknown as {
            platformSetting?: {
              findMany?: (args: {
                where: { key: { in: string[] } };
                select: { key: boolean; value: boolean };
              }) => Promise<Array<{ key: string; value: unknown }>>;
            };
          }
        )?.platformSetting?.findMany;

        if (typeof findMany === "function") {
          const prefRows = await findMany({
            where: {
              key: { in: userIds.map((uid) => `${STUDENT_PREFERENCES_SETTING_PREFIX}${uid}`) },
            },
            select: { key: true, value: true },
          });
          for (const row of prefRows) {
            const uid = row.key.slice(STUDENT_PREFERENCES_SETTING_PREFIX.length);
            prefsByUserId.set(uid, row.value);
          }
        }
      } catch {
        // Default to delivery if preference lookup is unavailable
      }
    }

    const inAppUserIds: string[] = [];
    const emailAllowedIds = new Set<string>();

    for (const uid of userIds) {
      const delivery = resolveNotificationDeliveryForUser(prefsByUserId.get(uid), {
        category: params.category,
        title: params.title,
        isMandatory: params.mandatory,
      });
      if (delivery.allowInApp) inAppUserIds.push(uid);
      if (delivery.allowEmail) emailAllowedIds.add(uid);
    }

    if (inAppUserIds.length > 0) {
      await db.notificationRecipient.createMany({
        data: inAppUserIds.map((uid) => ({
          notificationId: notif.id,
          userId: uid,
          isRead: false,
        })),
        skipDuplicates: true,
      });
    }

    // Trigger non-blocking background email notification for opted-in users
    const emailRecipients = targetUsers
      .filter((u) => emailAllowedIds.has(u.id) && Boolean(u.email) && !u.email!.endsWith(".internal"))
      .map((u) => ({ email: u.email!, name: u.name || undefined }));

    if (emailRecipients.length > 0 && !params.suppressExternalEmail) {
      db.institution
        .findUnique({
          where: { id: params.institutionId },
          select: { name: true },
        })
        .then((inst) => {
          sendAnnouncementNotification(emailRecipients, {
            title: params.title,
            message: params.message,
            category: params.category,
            institutionName: inst?.name || "Campus Administration",
            institutionId: params.institutionId,
          }).catch((err) => {
            console.warn("[sendNotification] Background email warning:", err.message);
          });
        })
        .catch(() => {});
    }
  }

  return notif;
}

/**
 * Non-blocking helper to notify one or more students and (optionally) their
 * verified, portal-enabled parents/guardians within the same institution.
 */
export async function notifyStudentAndParents(params: {
  institutionId: string;
  studentIds: string[];
  title: string;
  message: string;
  category: CreateNotificationParams["category"];
  includeParents?: boolean;
}) {
  const uniqueStudentIds = Array.from(new Set(params.studentIds.filter(Boolean)));
  if (uniqueStudentIds.length === 0) return null;

  try {
    const students = await db.student.findMany({
      where: {
        id: { in: uniqueStudentIds },
        institutionId: params.institutionId,
      },
      select: {
        userId: true,
        ...(params.includeParents !== false
          ? {
              guardianLinks: {
                where: { isVerified: true, canAccessPortal: true },
                select: {
                  guardianAccount: {
                    select: { userId: true },
                  },
                },
              },
            }
          : {}),
      },
    });

    const recipientUserIds = new Set<string>();
    for (const st of students as any[]) {
      if (st.userId) recipientUserIds.add(st.userId);
      if (params.includeParents !== false && Array.isArray(st.guardianLinks)) {
        for (const link of st.guardianLinks) {
          if (link?.guardianAccount?.userId) {
            recipientUserIds.add(link.guardianAccount.userId);
          }
        }
      }
    }

    if (recipientUserIds.size === 0) return null;

    return await sendNotification({
      institutionId: params.institutionId,
      title: params.title,
      message: params.message,
      category: params.category,
      audienceRole: "STUDENT",
      recipientUserIds: Array.from(recipientUserIds),
    });
  } catch (err: any) {
    console.warn("[notifyStudentAndParents] Non-blocking notification error:", err?.message || err);
    return null;
  }
}

export async function getUserNotifications(
  userIdOrOptions: string | { userId: string; institutionId?: string },
  institutionIdParam?: string
) {
  let userId: string;
  let institutionId: string | undefined;

  if (typeof userIdOrOptions === "object" && userIdOrOptions !== null) {
    userId = userIdOrOptions.userId;
    institutionId = userIdOrOptions.institutionId;
  } else {
    userId = userIdOrOptions;
    institutionId = institutionIdParam;
  }

  const recipients = await db.notificationRecipient.findMany({
    where: {
      userId,
      ...(institutionId
        ? {
            notification: {
              institutionId,
            },
          }
        : {}),
    },
    include: {
      notification: true,
    },
    orderBy: {
      notification: {
        createdAt: "desc",
      },
    },
    take: 50,
  });
  if (!institutionId) return recipients;
  const visibleNotificationRows = await filterVisiblePlatformAnnouncements(
    recipients.map((recipient) => ({ id: recipient.notification.id, category: recipient.notification.category, institutionId: recipient.notification.institutionId })),
    institutionId,
  );
  const visibleIds = new Set(visibleNotificationRows.map((row) => row.id));
  return recipients.filter((recipient) => recipient.notification.category !== "ANNOUNCEMENT" || visibleIds.has(recipient.notification.id));
}

export async function markNotificationAsRead(recipientId: string, userId: string, institutionId?: string) {
  return await db.notificationRecipient.updateMany({
    where: {
      id: recipientId,
      userId,
      ...(institutionId ? { notification: { institutionId } } : {}),
    },
    data: {
      isRead: true,
      readAt: new Date(),
    },
  });
}

export async function markAllNotificationsAsRead(userId: string, institutionId?: string) {
  return await db.notificationRecipient.updateMany({
    where: {
      userId,
      ...(institutionId
        ? {
            notification: {
              institutionId,
            },
          }
        : {}),
      isRead: false,
    },
    data: {
      isRead: true,
      readAt: new Date(),
    },
  });
}

/**
 * Notify an admission applicant by email (no user account required).
 * Failure-safe: provider errors are logged and swallowed so the primary
 * admission transaction is never affected. Idempotency is the caller's
 * responsibility (only notify on a real status transition).
 */
export async function notifyAdmissionApplicant(params: {
  institutionId: string;
  email: string;
  status: "APPROVED" | "REJECTED";
  applicationNumber: string;
  institutionName?: string;
}): Promise<boolean> {
  try {
    const verb = params.status === "APPROVED" ? "approved" : "rejected";
    await sendEmail({
      to: params.email,
      subject: `Admission application ${params.applicationNumber} ${verb}`,
      text: `Your admission application ${params.applicationNumber} has been ${verb}.`,
      html: `<p>Your admission application <strong>${params.applicationNumber}</strong> has been ${verb}.</p>`,
      institutionId: params.institutionId,
      purpose: "DIRECT",
    });
    return true;
  } catch {
    console.error("[Notification] Admission applicant email failed:", params.institutionId);
    return false;
  }
}

export type AdmissionCommunicationType =
  | "APPLICATION_ACKNOWLEDGEMENT"
  | "MISSING_DOCUMENT_REQUEST"
  | "INTERVIEW_INVITATION"
  | "SELECTION_NOTICE"
  | "REJECTION_NOTICE"
  | "ADMISSION_CONFIRMATION";

export async function sendAdmissionLifecycleEmail(params: {
  institutionId: string;
  email: string;
  applicantName: string;
  applicationNumber: string;
  type: AdmissionCommunicationType;
  customMessage?: string;
  missingDocuments?: string[];
  interviewDate?: string;
}): Promise<{ sent: boolean; reason?: string }> {
  try {
    const inst = await db.institution
      .findUnique({ where: { id: params.institutionId }, select: { name: true } })
      .catch(() => null);
    const schoolName = inst?.name || "School Admissions Office";
    const missingList =
      params.missingDocuments && params.missingDocuments.length > 0
        ? params.missingDocuments.join(", ")
        : "pending verification documents";

    const templates: Record<AdmissionCommunicationType, { subject: string; body: string }> = {
      APPLICATION_ACKNOWLEDGEMENT: {
        subject: `[${schoolName}] Application Received (${params.applicationNumber})`,
        body: `Dear ${params.applicantName}, we have received your admission application (${params.applicationNumber}). Our admissions desk will review your submission shortly.`,
      },
      MISSING_DOCUMENT_REQUEST: {
        subject: `[${schoolName}] Action Required: Missing Documents (${params.applicationNumber})`,
        body: `Dear ${params.applicantName}, please submit the following documents to continue processing application ${params.applicationNumber}: ${missingList}.`,
      },
      INTERVIEW_INVITATION: {
        subject: `[${schoolName}] Assessment / Interview Scheduled (${params.applicationNumber})`,
        body: `Dear ${params.applicantName}, your admission assessment/interview for application ${params.applicationNumber} is scheduled${params.interviewDate ? ` on ${params.interviewDate}` : ""}.`,
      },
      SELECTION_NOTICE: {
        subject: `[${schoolName}] Admission Approved (${params.applicationNumber})`,
        body: `Congratulations ${params.applicantName}! Your admission application (${params.applicationNumber}) has been approved.`,
      },
      REJECTION_NOTICE: {
        subject: `[${schoolName}] Admission Application Update (${params.applicationNumber})`,
        body: `Dear ${params.applicantName}, thank you for applying (${params.applicationNumber}). Unfortunately, we are unable to offer admission at this time.`,
      },
      ADMISSION_CONFIRMATION: {
        subject: `[${schoolName}] Admission Confirmed (${params.applicationNumber})`,
        body: `Welcome to ${schoolName}, ${params.applicantName}! Your admission (${params.applicationNumber}) has been confirmed and student enrollment has been created.`,
      },
    };

    const chosen = templates[params.type];
    const finalMessage = params.customMessage?.trim()
      ? `${chosen.body}\n\nNote: ${params.customMessage.trim()}`
      : chosen.body;

    const result = await sendEmail({
      to: params.email,
      subject: chosen.subject,
      text: finalMessage,
      html: `<p>${finalMessage.replace(/\n/g, "<br/>")}</p>`,
      institutionId: params.institutionId,
      purpose: "DIRECT",
      allowFallback: true,
    });
    return {
      sent: Boolean(result?.success),
      reason: result?.success ? undefined : result?.code || "EMAIL_NOT_CONFIGURED",
    };
  } catch (err: any) {
    return { sent: false, reason: err?.message || "EMAIL_DISPATCH_FAILED" };
  }
}

/** Notify student + verified guardians of a transport assignment (failure-safe). */
export async function notifyTransportAssignment(params: {
  institutionId: string;
  studentIds: string[];
  routeName: string;
  vehicleNumber?: string;
  pickupPoint?: string;
  pickupTime?: string;
}): Promise<unknown> {
  try {
    const details = [params.routeName, params.vehicleNumber, params.pickupPoint, params.pickupTime]
      .filter(Boolean)
      .join(" â€¢ ");
    return await notifyStudentAndParents({
      institutionId: params.institutionId,
      studentIds: params.studentIds,
      title: "Transport Assignment",
      message: `Transport has been assigned: ${details}.`,
      category: "GENERAL",
    });
  } catch {
    console.error("[Notification] Transport assignment notification failed:", params.institutionId);
    return null;
  }
}

/** Notify an assigned teacher (by resolved user id) of a subject allocation. */
export async function notifySubjectAllocation(params: {
  institutionId: string;
  teacherUserId: string;
  subjectName: string;
  subjectCode?: string;
}): Promise<unknown> {
  try {
    return await sendNotification({
      institutionId: params.institutionId,
      title: "Subject Allocation",
      message: `You have been allocated ${params.subjectName}${params.subjectCode ? ` (${params.subjectCode})` : ""}.`,
      category: "ACADEMIC",
      recipientUserIds: [params.teacherUserId],
    });
  } catch {
    console.error("[Notification] Subject allocation notification failed:", params.institutionId);
    return null;
  }
}


