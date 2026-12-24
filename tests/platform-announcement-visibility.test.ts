import assert from "node:assert/strict";
import Module from "node:module";
import { test } from "node:test";
import { getAnnouncementNotificationId } from "../lib/super-admin/announcement-identity";

const appId = "11111111-1111-4111-8111-111111111111";
const announcementId = "33333333-3333-4333-8333-333333333333";
const otherPlatformId = "44444444-4444-4444-8444-444444444444";

test("platform announcement IDs are stable and tenant scoped", () => {
  assert.equal(getAnnouncementNotificationId(announcementId, appId), getAnnouncementNotificationId(announcementId, appId));
  assert.notEqual(getAnnouncementNotificationId(announcementId, appId), getAnnouncementNotificationId(announcementId, "44444444-4444-4444-8444-444444444444"));
});

test("visibility filter includes active mapped announcements and hides deactivated or untargeted ones", async () => {
  const originalLoad = Reflect.get(Module, "_load");
  const originalWarn = console.warn;
  console.warn = () => {};
  const platformAnnouncements = [
    { id: announcementId, status: "PUBLISHED", targetAll: false, targets: [{ institutionId: appId }] },
    { id: "55555555-5555-4555-8555-555555555555", status: "DEACTIVATED", targetAll: true, targets: [] },
    { id: "66666666-6666-4666-8666-666666666666", status: "PUBLISHED", targetAll: false, targets: [{ institutionId: otherPlatformId }] },
  ];
  let applicationName = "Test Institute";
  let simulatePlatformPoolErr = false;
  let simulatePrimaryPoolErr = false;
  let readUpdateWhere: unknown;
  let platformAnnouncementWhere: unknown;
  const dbStub = {
    institution: { findUnique: async () => ({ id: appId, name: applicationName, code: "TST", isActive: true }) },
    platformInstitution: {
      findUnique: async ({ where }: { where: { id: string } }) => {
        if (simulatePrimaryPoolErr) throw new Error("(EMAXCONNSESSION) max clients reached in session mode - max clients are limited to pool_size: 15");
        return { id: where.id, name: "Test Institute", code: "TST", status: "ACTIVE", archivedAt: null };
      },
    },
    platformNotification: {
      findMany: async () => {
        if (simulatePrimaryPoolErr) throw new Error("(EMAXCONNSESSION) max clients reached in session mode");
        return platformAnnouncements;
      },
    },
    notificationRecipient: { updateMany: async ({ where }: { where: unknown }) => { readUpdateWhere = where; return { count: 1 }; } },
  };
  const platformDbStub = {
    platformInstitution: {
      findUnique: async ({ where }: { where: { id: string } }) => {
        if (simulatePlatformPoolErr) {
          throw new Error(
            "Invalid `prisma.platformInstitution.findUnique()` invocation: Database error. Code: `XX000`. Message: `(EMAXCONNSESSION) max clients reached in session mode - max clients are limited to pool_size: 15`"
          );
        }
        return { id: where.id, name: "Test Institute", code: "TST", status: "ACTIVE", archivedAt: null };
      },
    },
    platformNotification: { findMany: async ({ where }: { where: unknown }) => { platformAnnouncementWhere = where; return platformAnnouncements; } },
  };

  Reflect.set(Module, "_load", function (this: unknown, request: string, ...args: unknown[]) {
    if (request === "../db") return { __esModule: true, default: dbStub };
    if (request === "@/lib/super-admin/prisma") return { prisma: platformDbStub };
    if (request === "./email.service") return { sendAnnouncementNotification: async () => ({}), sendEmail: async () => ({}) };
    if (request === "@/lib/student/settings") return { resolveNotificationDeliveryForUser: () => ({ allowInApp: true, allowEmail: true }), STUDENT_PREFERENCES_SETTING_PREFIX: "student.preferences:" };
    if (request === "@/lib/super-admin/announcement-identity") return { getAnnouncementNotificationId };
    return Reflect.apply(originalLoad, this, [request, ...args]);
  });

  try {
    const { filterVisiblePlatformAnnouncements, markNotificationAsRead } = await import("../lib/services/notification.service");
    const rows = [announcementId, platformAnnouncements[1].id, platformAnnouncements[2].id].map((id) => ({
      id: getAnnouncementNotificationId(id, appId), category: "ANNOUNCEMENT", institutionId: appId,
    }));
    const visible = await filterVisiblePlatformAnnouncements(rows, appId);
    assert.deepEqual(visible.map((row) => row.id), [getAnnouncementNotificationId(announcementId, appId)]);
    assert.deepEqual(platformAnnouncementWhere, {
      status: { in: ["PUBLISHED", "DEACTIVATED"] },
      OR: [
        { targetAll: true },
        { targets: { some: { institutionId: appId } } },
      ],
    }, "the platform query is scoped to global notices and this verified institution's targets");
    applicationName = "Renamed Institute";
    assert.deepEqual(await filterVisiblePlatformAnnouncements(rows, appId), [], "a mismatched registered name must hide targeted platform notices");
    await markNotificationAsRead("recipient-id", "user-id", appId);
    assert.deepEqual(readUpdateWhere, { id: "recipient-id", userId: "user-id", notification: { institutionId: appId } }, "read updates are constrained to the authenticated institution");

    // EMAXCONNSESSION resilience: primary pool fallback + graceful non-crash degradation
    applicationName = "Test Institute";
    simulatePlatformPoolErr = true;
    const mixedRows = [
      { id: getAnnouncementNotificationId(announcementId, appId), category: "ANNOUNCEMENT", institutionId: appId },
      { id: "exam-notif-1", category: "EXAMINATION", institutionId: appId },
    ];
    const fallbackVisible = await filterVisiblePlatformAnnouncements(mixedRows, appId);
    assert.deepEqual(
      fallbackVisible.map((r) => r.id),
      [getAnnouncementNotificationId(announcementId, appId), "exam-notif-1"],
      "primary db pool fallback resolves active announcements when platformDb hits EMAXCONNSESSION"
    );

    simulatePrimaryPoolErr = true;
    const degradedVisible = await filterVisiblePlatformAnnouncements(mixedRows, appId);
    assert.deepEqual(
      degradedVisible.map((r) => r.id),
      ["exam-notif-1"],
      "total pool exhaustion degrades gracefully without crashing dashboard reads"
    );
  } finally {
    console.warn = originalWarn;
    Reflect.set(Module, "_load", originalLoad);
  }
});
