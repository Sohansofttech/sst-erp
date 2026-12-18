import assert from "node:assert/strict";
import Module from "node:module";
import { test } from "node:test";

const institutionId = "11111111-1111-4111-8111-111111111111";
const userIds = ["22222222-2222-4222-8222-222222222222", "33333333-3333-4333-8333-333333333333"];
const mismatchedEmailUserId = "55555555-5555-4555-8555-555555555555";
const announcementId = "44444444-4444-4444-8444-444444444444";

test("delivery is institution scoped, retry only retries failed email, and never duplicates in-app recipients", async () => {
  const originalLoad = Reflect.get(Module, "_load");
  const recipientPairs = new Set<string>();
  const attempts: Array<{ entityId: string; action: string; createdAt: Date; metadata?: unknown }> = [];
  let recipientCreates = 0;
  let notificationUpserts = 0;
  let sendCount = 0;
  const sentEmails: string[] = [];

  const platformDb = {
    platformNotification: {
      findUnique: async () => ({ id: announcementId, title: "Service notice", body: "Portal maintenance", targetAll: true, publishedAt: new Date("2026-12-17T00:00:00Z"), targets: [] }),
    },
    platformInstitution: {
      findMany: async () => [{ id: institutionId, name: "Test Institute", code: "TST", status: "ACTIVE", archivedAt: null }],
    },
    institutionMembership: {
      findMany: async ({ where }: { where: { institutionId: string; roles: { some: { role: { code: { in: string[] } } } } } }) => {
        assert.equal(where.institutionId, institutionId);
        assert.deepEqual(where.roles.some.role.code.in, ["INSTITUTION_ADMIN", "ADMIN"]);
        return [...userIds, mismatchedEmailUserId].map((userId) => ({
          userId,
          user: { email: userId === mismatchedEmailUserId ? "different@example.test" : `${userId.slice(0, 4)}@example.test` },
        }));
      },
    },
    platformAuditLog: {
      findMany: async ({ where }: { where: { entityId: { in: string[] } } }) => attempts
        .filter((row) => where.entityId.in.includes(row.entityId))
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()),
      create: async ({ data }: { data: { entityId: string; action: string; metadata?: unknown } }) => {
        const row = { ...data, createdAt: new Date(Date.now() + attempts.length) };
        attempts.push(row);
        return row;
      },
    },
  };

  const appDb = {
    institution: { findUnique: async () => ({ id: institutionId, name: "Test Institute", code: "TST", isActive: true }) },
    user: { findMany: async ({ where }: { where: { id: { in: string[] }; institutionId: string; role: { in: string[] }; isActive: boolean; status: string } }) => {
      assert.equal(where.institutionId, institutionId);
      assert.deepEqual(where.role.in, ["ADMIN", "INSTITUTION_ADMIN"]);
      assert.equal(where.isActive, true);
      assert.equal(where.status, "ACTIVE");
      return where.id.in.map((id) => ({
        id,
        email: id === mismatchedEmailUserId ? "changed@example.test" : `${id.slice(0, 4)}@example.test`,
        name: "Institution Admin",
        fullName: "Institution Admin",
      }));
    } },
    platformSetting: { findMany: async () => [] },
    notification: { upsert: async () => { notificationUpserts++; } },
    notificationRecipient: {
      createMany: async ({ data }: { data: Array<{ notificationId: string; userId: string }> }) => {
        recipientCreates++;
        for (const item of data) recipientPairs.add(`${item.notificationId}:${item.userId}`);
      },
      count: async () => recipientPairs.size,
    },
  };

  Reflect.set(Module, "_load", function (this: unknown, request: string, ...args: unknown[]) {
    if (request === "server-only") return {};
    if (request === "@/lib/super-admin/prisma") return { prisma: platformDb };
    if (request === "@/lib/db") return { __esModule: true, default: appDb };
    if (request === "@/lib/services/email.service") return { sendAnnouncementNotification: async (recipients: Array<{ email: string }>) => {
      sendCount++;
      sentEmails.push(recipients[0]?.email);
      return sendCount === 1 ? { success: false, error: "provider unavailable" } : { success: true, provider: "test", messageId: `mail-${sendCount}` };
    } };
    if (request === "@/lib/student/settings-shared") return {
      resolveNotificationDeliveryForUser: () => ({ allowInApp: true, allowEmail: true, mandatory: false }),
      STUDENT_PREFERENCES_SETTING_PREFIX: "student.preferences:",
    };
    if (request === "@/lib/security/canonical-domain") return { resolveAppBaseUrl: () => "https://erp.example.test" };
    if (request === "@/lib/super-admin/announcement-identity") return {
      getAnnouncementEmailDeliveryId: (notice: string, institution: string, user: string) => `${notice}:${institution}:${user}`,
      getAnnouncementNotificationId: (notice: string, institution: string) => `${notice}:${institution}`,
      stableAnnouncementUuid: (value: string) => value,
    };
    return Reflect.apply(originalLoad, this, [request, ...args]);
  });

  try {
    const { deliverPlatformAnnouncement } = await import("../lib/super-admin/announcement-delivery");
    const published = await deliverPlatformAnnouncement(announcementId, userIds[0]);
    assert.equal(published[0].platformInstitutionId, institutionId);
    assert.equal(published[0].targetRecipients, 2);
    assert.equal(published[0].inAppRecipientCount, 2);
    assert.equal(published[0].emailAcceptedCount, 1);
    assert.equal(published[0].emailFailedCount, 1);
    assert.equal(recipientPairs.size, 2);
    assert.equal(recipientCreates, 1);
    assert.equal(notificationUpserts, 1);
    assert.deepEqual(sentEmails, userIds.map((id) => `${id.slice(0, 4)}@example.test`), "emails go only to matched admin identities");

    const retried = await deliverPlatformAnnouncement(announcementId, userIds[0], institutionId);
    assert.equal(retried[0].emailAcceptedCount, 2);
    assert.equal(retried[0].emailFailedCount, 0);
    assert.equal(sendCount, 3, "retry sends only the previously failed recipient");
    assert.equal(recipientPairs.size, 2, "retry does not create duplicate in-app notifications");
    assert.equal(recipientCreates, 1, "email retry does not reinsert notification recipients");
    assert.equal(notificationUpserts, 1, "email retry does not re-upsert the in-app notice");
  } finally {
    Reflect.set(Module, "_load", originalLoad);
  }
});
