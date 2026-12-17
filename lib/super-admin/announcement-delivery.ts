import "server-only";
import { prisma as platformDb } from "@/lib/super-admin/prisma";
import db from "@/lib/db";
import { sendAnnouncementNotification } from "@/lib/services/email.service";
import { resolveNotificationDeliveryForUser, STUDENT_PREFERENCES_SETTING_PREFIX } from "@/lib/student/settings-shared";
import { resolveAppBaseUrl } from "@/lib/security/canonical-domain";
import { getAnnouncementEmailDeliveryId, getAnnouncementNotificationId, stableAnnouncementUuid } from "@/lib/super-admin/announcement-identity";

type Announcement = {
  id: string;
  title: string;
  body: string;
  targetAll: boolean;
  publishedAt: Date | null;
  targets: Array<{ institutionId: string }>;
};

type TargetInstitution = {
  id: string;
  name: string;
  code: string | null;
  status: string;
  archivedAt: Date | null;
};

type DeliverySummary = {
  platformInstitutionId: string;
  institutionName: string;
  status: "DELIVERED" | "PARTIAL" | "SKIPPED";
  skipReason?: string;
  targetRecipients: number;
  inAppRecipientCount: number;
  emailEligibleCount: number;
  emailAcceptedCount: number;
  emailFailedCount: number;
  emailPendingCount: number;
};

function isTargeted(announcement: Announcement, institutionId: string): boolean {
  return announcement.targetAll || announcement.targets.some((target) => target.institutionId === institutionId);
}

async function resolveApplicationInstitution(target: TargetInstitution) {
  const exact = await db.institution.findUnique({ where: { id: target.id }, select: { id: true, name: true, code: true, isActive: true } });
  if (!exact || exact.name.trim() !== target.name.trim()) return null;
  if (target.code && exact.code !== target.code) return null;
  return exact;
}

async function recordEmailAttempt(input: {
  actorId: string;
  announcementId: string;
  platformInstitutionId: string;
  deliveryId: string;
  attempt: number;
  status: "PENDING" | "PROVIDER_ACCEPTED" | "FAILED";
  provider?: string;
  messageId?: string;
  error?: string;
}) {
  return platformDb.platformAuditLog.create({
    data: {
      userId: input.actorId,
      institutionId: input.platformInstitutionId,
      action: `ANNOUNCEMENT_EMAIL_${input.status}`,
      entity: "PlatformNotificationEmailDelivery",
      entityId: input.deliveryId,
      result: input.status === "FAILED" ? "FAILED" : input.status === "PENDING" ? "PENDING" : "SUCCESS",
      metadata: {
        announcementId: input.announcementId,
        platformInstitutionId: input.platformInstitutionId,
        deliveryId: input.deliveryId,
        attempt: input.attempt,
        status: input.status,
        provider: input.provider ?? null,
        messageId: input.messageId ?? null,
        error: input.error?.slice(0, 500) ?? null,
      },
    },
  });
}

async function recordDeliverySummary(announcementId: string, actorId: string, summary: DeliverySummary, applicationInstitution?: { id: string; name: string }) {
  await platformDb.platformAuditLog.create({
    data: {
      userId: actorId,
      institutionId: summary.platformInstitutionId,
      action: "ANNOUNCEMENT_DELIVERY_RECORDED",
      entity: "PlatformNotification",
      entityId: announcementId,
      result: summary.status,
      metadata: {
        ...summary,
        applicationInstitutionId: applicationInstitution?.id ?? null,
        applicationInstitutionName: applicationInstitution?.name ?? null,
        deliveredAt: new Date().toISOString(),
      },
    },
  });
}

async function deliverInstitution(announcement: Announcement, target: TargetInstitution, actorId: string, retryEmailsOnly: boolean): Promise<DeliverySummary> {
  if (target.archivedAt || target.status !== "ACTIVE") {
    const summary: DeliverySummary = {
      platformInstitutionId: target.id,
      institutionName: target.name,
      status: "SKIPPED",
      skipReason: target.archivedAt ? "Institution is archived." : "Institution is not active.",
      targetRecipients: 0,
      inAppRecipientCount: 0,
      emailEligibleCount: 0,
      emailAcceptedCount: 0,
      emailFailedCount: 0,
      emailPendingCount: 0,
    };
    await recordDeliverySummary(announcement.id, actorId, summary);
    return summary;
  }

  const appInstitution = await resolveApplicationInstitution(target);
  if (!appInstitution || !appInstitution.isActive) {
    const summary: DeliverySummary = {
      platformInstitutionId: target.id,
      institutionName: target.name,
      status: "SKIPPED",
      skipReason: "The active application institution could not be verified against the platform institution ID and registered details.",
      targetRecipients: 0,
      inAppRecipientCount: 0,
      emailEligibleCount: 0,
      emailAcceptedCount: 0,
      emailFailedCount: 0,
      emailPendingCount: 0,
    };
    await recordDeliverySummary(announcement.id, actorId, summary);
    return summary;
  }

  const memberships = await platformDb.institutionMembership.findMany({
    where: {
      institutionId: target.id,
      status: "ACTIVE",
      user: { status: "ACTIVE" },
      roles: {
        some: {
          institutionId: target.id,
          role: { institutionId: target.id, code: { in: ["INSTITUTION_ADMIN", "ADMIN"] } },
        },
      },
    },
    select: { userId: true, user: { select: { email: true } } },
  });
  const memberEmails = new Map(memberships.map((membership) => [membership.userId, membership.user.email.trim().toLocaleLowerCase()]));
  const memberIds = [...new Set(memberEmails.keys())];
  const users = memberIds.length ? await db.user.findMany({
    where: {
      id: { in: memberIds },
      institutionId: appInstitution.id,
      role: { in: ["ADMIN", "INSTITUTION_ADMIN"] },
      isActive: true,
      status: "ACTIVE",
    },
    select: { id: true, email: true, name: true, fullName: true },
  }) : [];
  const verifiedUsers = users.filter((user) => user.email.trim().toLocaleLowerCase() === memberEmails.get(user.id));
  const uniqueUsers = [...new Map(verifiedUsers.map((user) => [user.id, user])).values()];
  const settings = uniqueUsers.length
    ? await db.platformSetting.findMany({
        where: { key: { in: uniqueUsers.map((user) => `${STUDENT_PREFERENCES_SETTING_PREFIX}${user.id}`) } },
        select: { key: true, value: true },
      })
    : [];
  const preferences = new Map(settings.map((setting) => [setting.key.slice(STUDENT_PREFERENCES_SETTING_PREFIX.length), setting.value]));
  const allowedUsers = uniqueUsers.map((user) => ({
    ...user,
    preference: resolveNotificationDeliveryForUser(preferences.get(user.id), { category: "ANNOUNCEMENT", title: announcement.title }),
  }));
  const inAppUserIds = allowedUsers.filter((user) => user.preference.allowInApp).map((user) => user.id);
  const emailUsers = allowedUsers.filter((user) => user.preference.allowEmail && user.email && !user.email.endsWith(".internal"));
  const appNotificationId = getAnnouncementNotificationId(announcement.id, appInstitution.id);
  const publicationDate = (announcement.publishedAt ?? new Date()).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });
  const inAppMessage = `From Sohan Soft Tech / Super Admin · ${publicationDate} · ${appInstitution.name}\n\n${announcement.body}`;

  if (!retryEmailsOnly) {
    await db.notification.upsert({
      where: { id: appNotificationId },
      create: { id: appNotificationId, institutionId: appInstitution.id, title: announcement.title, message: inAppMessage, category: "ANNOUNCEMENT", audienceRole: "ALL" },
      update: { title: announcement.title, message: inAppMessage, category: "ANNOUNCEMENT", audienceRole: "ALL" },
    });
    if (inAppUserIds.length) {
      await db.notificationRecipient.createMany({
        data: inAppUserIds.map((userId) => ({ notificationId: appNotificationId, userId, isRead: false })),
        skipDuplicates: true,
      });
    }
  }

  const inAppRecipientCount = await db.notificationRecipient.count({ where: { notificationId: appNotificationId } });
  const deliveryIds = emailUsers.map((user) => getAnnouncementEmailDeliveryId(announcement.id, appInstitution.id, user.id));
  const priorAttempts = deliveryIds.length
    ? await platformDb.platformAuditLog.findMany({
        where: { entity: "PlatformNotificationEmailDelivery", entityId: { in: deliveryIds } },
        select: { entityId: true, action: true, metadata: true, createdAt: true },
        orderBy: { createdAt: "desc" },
      })
    : [];
  const latestByDelivery = new Map<string, (typeof priorAttempts)[number]>();
  for (const attempt of priorAttempts) if (attempt.entityId && !latestByDelivery.has(attempt.entityId)) latestByDelivery.set(attempt.entityId, attempt);

  for (const user of emailUsers) {
    const deliveryId = getAnnouncementEmailDeliveryId(announcement.id, appInstitution.id, user.id);
    const latest = latestByDelivery.get(deliveryId);
    const latestStatus = latest?.action?.replace("ANNOUNCEMENT_EMAIL_", "");
    if (latestStatus === "PENDING" || latestStatus === "PROVIDER_ACCEPTED") continue;
    if (retryEmailsOnly && latestStatus !== "FAILED") continue;
    const attempt = priorAttempts.filter((row) => row.entityId === deliveryId && row.action === "ANNOUNCEMENT_EMAIL_PENDING").length + 1;
    const pendingLog = await recordEmailAttempt({ actorId, announcementId: announcement.id, platformInstitutionId: target.id, deliveryId, attempt, status: "PENDING" });
    try {
      const result = await sendAnnouncementNotification(
        [{ email: user.email!, name: user.name || user.fullName || "SST ERP member" }],
        {
          title: announcement.title,
          message: announcement.body,
          category: "ANNOUNCEMENT",
          institutionName: appInstitution.name,
          institutionId: appInstitution.id,
          recipientName: user.name || user.fullName || "SST ERP member",
          senderName: "Sohan Soft Tech / Super Admin",
          date: publicationDate,
          actionUrl: `${resolveAppBaseUrl()}/login`,
          idempotencyKey: stableAnnouncementUuid(`sst-announcement-email:${announcement.id}:${appInstitution.id}:${user.id}:${attempt}`),
        },
      );
      await recordEmailAttempt({
        actorId,
        announcementId: announcement.id,
        platformInstitutionId: target.id,
        deliveryId,
        attempt,
        status: result.success ? "PROVIDER_ACCEPTED" : "FAILED",
        provider: result.provider,
        messageId: result.messageId,
        error: result.success ? undefined : result.error || result.code || "The email provider rejected the request.",
      });
    } catch (error) {
      await recordEmailAttempt({ actorId, announcementId: announcement.id, platformInstitutionId: target.id, deliveryId, attempt, status: "FAILED", error: error instanceof Error ? error.message : "Email delivery failed." });
    }
    void pendingLog;
  }

  const finalAttempts = deliveryIds.length
    ? await platformDb.platformAuditLog.findMany({
        where: { entity: "PlatformNotificationEmailDelivery", entityId: { in: deliveryIds } },
        select: { entityId: true, action: true, createdAt: true },
        orderBy: { createdAt: "desc" },
      })
    : [];
  const finalStatus = new Map<string, string>();
  for (const row of finalAttempts) if (row.entityId && !finalStatus.has(row.entityId)) finalStatus.set(row.entityId, row.action.replace("ANNOUNCEMENT_EMAIL_", ""));
  const emailAcceptedCount = [...finalStatus.values()].filter((status) => status === "PROVIDER_ACCEPTED").length;
  const emailFailedCount = [...finalStatus.values()].filter((status) => status === "FAILED").length;
  const emailPendingCount = [...finalStatus.values()].filter((status) => status === "PENDING").length;
  const hasSuccessfulDelivery = emailAcceptedCount > 0 || inAppRecipientCount > 0;
  const hasEmailProblem = emailFailedCount > 0 || emailPendingCount > 0;
  const resultStatus = hasEmailProblem ? (hasSuccessfulDelivery ? "PARTIAL" : "SKIPPED") : hasSuccessfulDelivery ? "DELIVERED" : "SKIPPED";
  const summary: DeliverySummary = {
    platformInstitutionId: target.id,
    institutionName: target.name,
    status: resultStatus,
    targetRecipients: uniqueUsers.length,
    inAppRecipientCount,
    emailEligibleCount: emailUsers.length,
    emailAcceptedCount,
    emailFailedCount,
    emailPendingCount,
    ...(!hasSuccessfulDelivery ? {
      skipReason: uniqueUsers.length
        ? "Recipient preferences prevented delivery."
        : memberships.length
          ? "No active Institution Admin account matched the verified application institution identity."
          : "No active Institution Admin membership was eligible.",
    } : {}),
  };
  await recordDeliverySummary(announcement.id, actorId, summary, appInstitution);
  return summary;
}

export async function deliverPlatformAnnouncement(announcementId: string, actorId: string, retryInstitutionId?: string) {
  const announcement = await platformDb.platformNotification.findUnique({
    where: { id: announcementId },
    include: { targets: { select: { institutionId: true } } },
  });
  if (!announcement) throw new Error("The announcement no longer exists.");
  const institutions = await platformDb.platformInstitution.findMany({
    where: retryInstitutionId
      ? { id: retryInstitutionId, archivedAt: null }
      : announcement.targetAll
        ? { archivedAt: null, status: "ACTIVE" }
        : { id: { in: announcement.targets.map((target) => target.institutionId) }, archivedAt: null },
    select: { id: true, name: true, code: true, status: true, archivedAt: true },
    orderBy: { name: "asc" },
  });
  if (retryInstitutionId && !isTargeted(announcement, retryInstitutionId)) throw new Error("That institution is not in this announcement's saved audience.");
  const summaries: DeliverySummary[] = [];
  for (const institution of institutions) summaries.push(await deliverInstitution(announcement, institution, actorId, Boolean(retryInstitutionId)));
  return summaries;
}

/** Updates already-created in-app copies after an edit without adding recipients or sending email. */
export async function syncPlatformAnnouncementInAppContent(announcementId: string) {
  const announcement = await platformDb.platformNotification.findUnique({
    where: { id: announcementId },
    include: { targets: { select: { institutionId: true } } },
  });
  if (!announcement) throw new Error("The announcement no longer exists.");
  const targetIds = announcement.targets.map((target) => target.institutionId);
  const targets = await platformDb.platformInstitution.findMany({
    where: announcement.targetAll
      ? { status: "ACTIVE", archivedAt: null }
      : { id: { in: targetIds }, archivedAt: null },
    select: { id: true, name: true, code: true, status: true, archivedAt: true },
  });
  let updatedCopies = 0;
  for (const target of targets) {
    if (target.status !== "ACTIVE" || target.archivedAt) continue;
    const appInstitution = await resolveApplicationInstitution(target);
    if (!appInstitution?.isActive) continue;
    const publicationDate = (announcement.publishedAt ?? new Date()).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });
    const result = await db.notification.updateMany({
      where: { id: getAnnouncementNotificationId(announcement.id, appInstitution.id), institutionId: appInstitution.id },
      data: {
        title: announcement.title,
        message: `From Sohan Soft Tech / Super Admin · ${publicationDate} · ${appInstitution.name}\n\n${announcement.body}`,
        category: "ANNOUNCEMENT",
        audienceRole: "ALL",
      },
    });
    updatedCopies += result.count;
  }
  return updatedCopies;
}

export type { DeliverySummary };
