import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import {
  getSuperAdminSupportNotifications,
  markSuperAdminSupportNotificationRead,
} from "../lib/super-admin/support-notifications";

test("Global Notifications exposes real support notification counts and ticket navigation", () => {
  const page = readFileSync(resolve(process.cwd(), "app/super-admin/(protected)/[section]/page.tsx"), "utf8");
  const shell = readFileSync(resolve(process.cwd(), "components/super-admin/super-admin-shell.tsx"), "utf8");
  const bell = readFileSync(resolve(process.cwd(), "components/super-admin/support-notification-bell.tsx"), "utf8");
  const navigation = readFileSync(resolve(process.cwd(), "components/super-admin/navigation-items.ts"), "utf8");
  const notificationsApi = readFileSync(resolve(process.cwd(), "app/api/shared/notifications/route.ts"), "utf8");
  assert.match(navigation, /label: "Global Notifications", href: "\/super-admin\/notifications"/);
  assert.doesNotMatch(page, /SupportNotificationBell/, "the page must not mount a duplicate popup over announcement history");
  assert.match(shell, /<SupportNotificationBell\s*\/>/, "support notifications remain available from the global header bell");
  assert.match(bell, /className="sa-notification-panel"/);
  assert.match(bell, /fetch\("\/api\/super-admin\/support-notifications"/);
  assert.match(bell, /router\.push\(`\/super-admin\/support\/\$\{notification\.ticketId\}`\)/);
  assert.match(bell, /setUnreadCount\(\(current\) => current === null \? null : Math\.max\(0, current - 1\)\)/);
  assert.match(notificationsApi, /markNotificationAsRead\(notificationRecipientId, session\.userId, session\.institutionId\)/);
});

test("support notifications deduplicate ticket events and track read state per platform admin", async () => {
  const previousClients = globalThis.rolePrismaClients;
  const previousFingerprints = globalThis.roleDbConfigFingerprints;
  const previousUrl = process.env.SUPER_ADMIN_DATABASE_URL;
  const mockUrl = "postgresql://localhost/test";
  const createdAt = new Date("2026-03-01T10:00:00.000Z");
  const events = [
    { entityId: "ticket-a", createdAt },
    { entityId: "ticket-a", createdAt: new Date("2026-03-01T10:01:00.000Z") },
    { entityId: "ticket-b", createdAt: new Date("2026-03-01T09:00:00.000Z") },
  ];
  const tickets = [
    { id: "ticket-a", ticketNumber: "TKT-001", subject: "Login issue", priority: "HIGH", createdAt, institution: { name: "North College" } },
    { id: "ticket-b", ticketNumber: "TKT-002", subject: "Timetable issue", priority: "NORMAL", createdAt, institution: { name: "South College" } },
  ];
  let ticketBRead = false;
  let creates = 0;
  const client = {
    $queryRaw: async () => [{ unreadCount: BigInt(ticketBRead ? 0 : 1) }],
    platformAuditLog: {
      findMany: async (args: { where: { action: string } }) =>
        args.where.action === "SUPPORT_TICKET_CREATED"
          ? events
          : ticketBRead ? [{ entityId: "ticket-b" }] : [{ entityId: "ticket-a" }],
      findFirst: async (args: { where: { action: string; entityId: string } }) => {
        if (args.where.action === "SUPPORT_TICKET_CREATED") return { id: "event" };
        return args.where.entityId === "ticket-b" && ticketBRead ? { id: "read" } : null;
      },
      create: async () => {
        creates++;
        ticketBRead = true;
      },
    },
    supportTicket: {
      findMany: async () => tickets,
      findUnique: async ({ where }: { where: { id: string } }) =>
        tickets.find((ticket) => ticket.id === where.id)
          ? { id: where.id, institutionId: "institution-id" }
          : null,
    },
  };
  Object.defineProperty(globalThis, "rolePrismaClients", { configurable: true, writable: true, value: { SUPER_ADMIN: client } });
  Object.defineProperty(globalThis, "roleDbConfigFingerprints", {
    configurable: true,
    writable: true,
    value: { SUPER_ADMIN: createHash("sha256").update(mockUrl).digest("hex") },
  });
  process.env.SUPER_ADMIN_DATABASE_URL = mockUrl;
  try {
    const result = await getSuperAdminSupportNotifications("admin-id");
    assert.equal(result.unreadCount, 1);
    assert.equal(result.notifications.length, 2, "repeated event rows must appear once");
    assert.equal(result.notifications.find((item) => item.ticketId === "ticket-a")?.isRead, true);
    assert.equal(result.notifications.find((item) => item.ticketId === "ticket-b")?.isRead, false);

    assert.equal(await markSuperAdminSupportNotificationRead("admin-id", "ticket-b"), true);
    assert.equal(creates, 1);
    assert.equal(await markSuperAdminSupportNotificationRead("admin-id", "ticket-b"), true);
    assert.equal(creates, 1, "marking a notification read twice must not create duplicate read events");
  } finally {
    globalThis.rolePrismaClients = previousClients;
    globalThis.roleDbConfigFingerprints = previousFingerprints;
    if (previousUrl === undefined) delete process.env.SUPER_ADMIN_DATABASE_URL;
    else process.env.SUPER_ADMIN_DATABASE_URL = previousUrl;
  }
});
