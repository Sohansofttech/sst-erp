import assert from "node:assert/strict";
import Module from "node:module";
import { test } from "node:test";
import { getAnnouncementNotificationId } from "../lib/super-admin/announcement-identity";

const appId = "11111111-1111-4111-8111-111111111111";
const platformId = "22222222-2222-4222-8222-222222222222";
const announcementId = "33333333-3333-4333-8333-333333333333";

test("platform announcement IDs are stable and tenant scoped", () => {
  assert.equal(getAnnouncementNotificationId(announcementId, appId), getAnnouncementNotificationId(announcementId, appId));
  assert.notEqual(getAnnouncementNotificationId(announcementId, appId), getAnnouncementNotificationId(announcementId, "44444444-4444-4444-8444-444444444444"));
});

test("visibility filter includes active mapped announcements and hides deactivated or untargeted ones", async () => {
  const originalLoad = Reflect.get(Module, "_load");
  const platformAnnouncements = [
    { id: announcementId, status: "PUBLISHED", targetAll: false, targets: [{ institutionId: platformId }] },
    { id: "55555555-5555-4555-8555-555555555555", status: "DEACTIVATED", targetAll: true, targets: [] },
    { id: "66666666-6666-4666-8666-666666666666", status: "PUBLISHED", targetAll: false, targets: [{ institutionId: "77777777-7777-4777-8777-777777777777" }] },
  ];
  const dbStub = {
    institution: { findUnique: async () => ({ id: appId, code: "TST", isActive: true }) },
    platformInstitution: { findUnique: async () => ({ id: platformId, code: "TST", status: "ACTIVE", archivedAt: null }) },
    platformNotification: { findMany: async () => platformAnnouncements },
  };

  Reflect.set(Module, "_load", function (this: unknown, request: string, ...args: unknown[]) {
    if (request === "../db") return { __esModule: true, default: dbStub };
    if (request === "./email.service") return { sendAnnouncementNotification: async () => ({}), sendEmail: async () => ({}) };
    if (request === "@/lib/student/settings") return { resolveNotificationDeliveryForUser: () => ({ allowInApp: true, allowEmail: true }), STUDENT_PREFERENCES_SETTING_PREFIX: "student.preferences:" };
    if (request === "@/lib/super-admin/announcement-identity") return { getAnnouncementNotificationId };
    return Reflect.apply(originalLoad, this, [request, ...args]);
  });

  try {
    const { filterVisiblePlatformAnnouncements } = await import("../lib/services/notification.service");
    const rows = [announcementId, platformAnnouncements[1].id, platformAnnouncements[2].id].map((id) => ({
      id: getAnnouncementNotificationId(id, appId), category: "ANNOUNCEMENT", institutionId: appId,
    }));
    const visible = await filterVisiblePlatformAnnouncements(rows, appId);
    assert.deepEqual(visible.map((row) => row.id), [getAnnouncementNotificationId(announcementId, appId)]);
  } finally {
    Reflect.set(Module, "_load", originalLoad);
  }
});
