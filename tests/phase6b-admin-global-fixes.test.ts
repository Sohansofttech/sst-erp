import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import path from "node:path";
import Module from "node:module";
import { NextRequest } from "next/server";
import { getRoleLandingRoute } from "../lib/security/rbac";

const originalLoad = (Module as any)._load;

function mockModules(mocks: Record<string, any>) {
  (Module as any)._load = function (request: string, parent: any, isMain: boolean) {
    if (Object.prototype.hasOwnProperty.call(mocks, request)) {
      return mocks[request];
    }
    return originalLoad.apply(this, arguments);
  };
  return () => {
    (Module as any)._load = originalLoad;
  };
}

function makeNotifications(overrides: Array<Partial<{ title: string; category: string }>> = []) {
  const base = [
    { id: "n-1", title: "New Subscription Plan Assigned", message: "Plan assigned", category: "SYSTEM" },
    { id: "n-2", title: "Fee Payment Due", message: "Invoice pending", category: "FEE" },
    { id: "n-3", title: "Hostel Leave Approved", message: "Leave request approved", category: "SYSTEM" },
    { id: "n-4", title: "New Admission Application", message: "Application received", category: "ADMISSION" },
    { id: "n-5", title: "Transport Route Updated", message: "Route change", category: "TRANSPORT" },
    { id: "n-6", title: "Library Book Overdue", message: "Return book", category: "LIBRARY" },
    { id: "n-7", title: "Inventory Stock Low", message: "Reorder supplies", category: "INVENTORY" },
    { id: "n-8", title: "General Announcement", message: "Notice", category: "ANNOUNCEMENT" },
    { id: "n-9", title: "Attendance Irregularity", message: "Marks affected", category: "ATTENDANCE" },
    { id: "n-10", title: "Exam Results Published", message: "View results", category: "EXAMINATION" },
  ];
  return base.map((n, i) => ({
    id: n.id,
    isRead: false,
    notification: {
      title: (overrides[i]?.title ?? n.title),
      message: n.message,
      category: (overrides[i]?.category ?? n.category),
      createdAt: new Date("2026-12-07T00:00:00Z"),
    },
  }));
}

test("getRoleLandingRoute returns correct portal home for every role", () => {
  assert.equal(getRoleLandingRoute("STUDENT"), "/student/dashboard");
  assert.equal(getRoleLandingRoute("PARENT"), "/parent");
  assert.equal(getRoleLandingRoute("GUARDIAN"), "/parent");
  assert.equal(getRoleLandingRoute("TEACHER"), "/teacher");
  assert.equal(getRoleLandingRoute("ADMISSIONS_OFFICER"), "/admin/admissions");
  assert.equal(getRoleLandingRoute("ACCOUNTANT"), "/admin/fees");
  assert.equal(getRoleLandingRoute("HOSTEL_WARDEN"), "/admin/hostel");
  assert.equal(getRoleLandingRoute("TRANSPORT_OFFICER"), "/admin/transport");
  assert.equal(getRoleLandingRoute("LIBRARIAN"), "/admin/library");
  assert.equal(getRoleLandingRoute("INVENTORY_STAFF"), "/admin/inventory");
  assert.equal(getRoleLandingRoute("PRINCIPAL"), "/admin");
  assert.equal(getRoleLandingRoute("VICE_PRINCIPAL"), "/admin");
  assert.equal(getRoleLandingRoute("SECURITY_GUARD"), "/security/dashboard");
  assert.equal(getRoleLandingRoute("SECURITY_SUPERVISOR"), "/security/dashboard");
  assert.equal(getRoleLandingRoute("SUPER_ADMIN"), "/super-admin");
  assert.equal(getRoleLandingRoute("ADMIN"), "/admin");
  assert.equal(getRoleLandingRoute("INSTITUTION_ADMIN"), "/admin");
  assert.equal(getRoleLandingRoute(""), "/admin");
  assert.equal(getRoleLandingRoute(undefined), "/admin");
  assert.equal(getRoleLandingRoute(null), "/admin");
});

test("AdminHeader uses getRoleLandingRoute for role-aware portal home", () => {
  const src = fs.readFileSync(path.join(process.cwd(), "components/layout/AdminHeader.tsx"), "utf8");
  assert.match(src, /import \{ getRoleLandingRoute, isFullAdminRole, ROLE_LABELS \} from "@\/lib\/security\/rbac";/);
  assert.match(src, /const portalHomeHref = resolvedRole \? getRoleLandingRoute\(resolvedRole\) : "\/admin";/);
  assert.match(src, /href=\{portalHomeHref\}/);
  assert.match(src, /<LayoutDashboard/);
  assert.doesNotMatch(src, /<ExternalLink/);
});

test("AdminDashboard Check Now routes contextually with contextual labels", () => {
  const src = fs.readFileSync(path.join(process.cwd(), "components/admin/AdminDashboard.tsx"), "utf8");
  assert.match(src, /activeChartTab === "finance"\s*\?\s*"\/admin\/fees"/);
  assert.match(src, /activeChartTab === "attendance"\s*\?\s*"\/admin\/attendance"/);
  assert.match(src, /:\s*"\/admin\/students"/);
  assert.match(src, /\?\s*"View Fees"/);
  assert.match(src, /\?\s*"View Attendance"/);
  assert.match(src, /:\s*"View Enrollment"/);
  // The former static audit-logs Check Now link is replaced by contextual drill-down
  assert.match(src, /Contextual Drill-down Action for Active Analytics Tab/);
});

test("NotificationDropdown keeps action buttons outside links", () => {
  const src = fs.readFileSync(path.join(process.cwd(), "components/shared/NotificationDropdown.tsx"), "utf8");
  // Notification content wrapped in Link when actionUrl exists
  assert.match(src, /item\.actionUrl \? \(/);
  assert.match(src, /<Link\s+href=\{item\.actionUrl\}/);
  // Mark as Read button is a standalone button, not inside the Link
  assert.match(src, /\{!item\.isRead && \(/);
  assert.match(src, /title="Mark as read"/);
  // Acknowledge Notice button is a standalone button, not inside the Link
  assert.match(src, /onClick=\{\(\) => void acknowledgeNotification\(item\.id\)\}/);
  assert.match(src, /Acknowledge Notice/);
  // The Link closes before the acknowledgement block
  assert.match(src, /<\/Link>\s*\)\s*:\s*\(/);
});

test("NotificationDropdown marks read and acknowledges via separate endpoints", () => {
  const src = fs.readFileSync(path.join(process.cwd(), "components/shared/NotificationDropdown.tsx"), "utf8");
  assert.match(src, /action: "ACKNOWLEDGE"/);
  assert.match(src, /credentials: "include"/);
});

test("GET /api/shared/notifications routes admin roles correctly", async () => {
  const restore = mockModules({
    "@/lib/auth/session": {
      requireAuth: async () => ({
        userId: "u-admin-1",
        institutionId: "inst-1",
        role: "ADMIN",
      }),
      UnauthorizedError: class extends Error {},
      ForbiddenError: class extends Error {},
    },
    "@/lib/services/notification.service": {
      getUserNotifications: async () => makeNotifications(),
      markNotificationAsRead: async () => {},
    },
    "@/lib/db": {
      __esModule: true,
      default: {
        institution: {
          findUnique: async () => null,
        },
      },
    },
  });

  try {
    const route = await import(`../app/api/shared/notifications/route?t=${Date.now()}`);
    const res = await route.GET(new NextRequest("http://localhost/api/shared/notifications"));
    assert.equal(res.status, 200);
    const json = await res.json();
    const byId = Object.fromEntries(json.data.map((n: any) => [n.id, n]));

    assert.equal(byId["n-1"].actionUrl, "/admin/subscriptions", "ADMIN subscription -> /admin/subscriptions");
    assert.equal(byId["n-2"].actionUrl, "/admin/fees", "ADMIN fee -> /admin/fees");
    assert.equal(byId["n-3"].actionUrl, "/admin/hostel?tab=leave", "ADMIN hostel leave -> /admin/hostel?tab=leave");
    assert.equal(byId["n-4"].actionUrl, "/admin/admissions", "ADMIN admission -> /admin/admissions");
    assert.equal(byId["n-5"].actionUrl, "/admin/transport", "ADMIN transport -> /admin/transport");
    assert.equal(byId["n-8"].actionUrl, "/admin/communication", "ADMIN announcement -> /admin/communication");
    assert.equal(byId["n-9"].actionUrl, "/admin/attendance", "ADMIN attendance -> /admin/attendance");
    assert.equal(byId["n-10"].actionUrl, "/admin/examinations", "ADMIN exam -> /admin/examinations");
  } finally {
    restore();
  }
});

test("GET /api/shared/notifications routes departmental roles correctly", async () => {
  const deptCases: Array<{ role: string; id: string; expectedUrl: string; expectedLabel: string }> = [
    { role: "HOSTEL_WARDEN", id: "n-3", expectedUrl: "/admin/hostel?tab=leave", expectedLabel: "Review Hostel Leave" },
    { role: "HOSTEL_WARDEN", id: "n-2", expectedUrl: "/admin/hostel", expectedLabel: "Open Hostel Portal" },
    { role: "ACCOUNTANT", id: "n-2", expectedUrl: "/admin/fees", expectedLabel: "View Fee Operations" },
    { role: "ADMISSIONS_OFFICER", id: "n-4", expectedUrl: "/admin/admissions", expectedLabel: "View Admissions" },
    { role: "TRANSPORT_OFFICER", id: "n-5", expectedUrl: "/admin/transport", expectedLabel: "View Transport" },
    { role: "LIBRARIAN", id: "n-6", expectedUrl: "/admin/library", expectedLabel: "View Library" },
    { role: "INVENTORY_STAFF", id: "n-7", expectedUrl: "/admin/inventory", expectedLabel: "View Inventory" },
  ];

  for (const c of deptCases) {
    const restore = mockModules({
      "@/lib/auth/session": {
        requireAuth: async () => ({
          userId: "u-dept-1",
          institutionId: "inst-1",
          role: c.role,
        }),
        UnauthorizedError: class extends Error {},
        ForbiddenError: class extends Error {},
      },
      "@/lib/services/notification.service": {
        getUserNotifications: async () => makeNotifications(),
        markNotificationAsRead: async () => {},
      },
      "@/lib/db": {
        __esModule: true,
        default: {
          institution: {
            findUnique: async () => null,
          },
        },
      },
    });

    try {
      const route = await import(`../app/api/shared/notifications/route?t=${Date.now()}`);
      const res = await route.GET(new NextRequest("http://localhost/api/shared/notifications"));
      assert.equal(res.status, 200);
      const json = await res.json();
      const item = json.data.find((n: any) => n.id === c.id);
      assert.ok(item, `notification ${c.id} present for role ${c.role}`);
      assert.equal(item.actionUrl, c.expectedUrl, `${c.role} ${c.id} -> ${c.expectedUrl}`);
      assert.equal(item.actionLabel, c.expectedLabel, `${c.role} ${c.id} label`);
    } finally {
      restore();
    }
  }
});

test("GET /api/shared/notifications preserves Student, Parent, Teacher routes", async () => {
  const cases: Array<{ role: string; id: string; expectedUrl: string }> = [
    { role: "STUDENT", id: "n-2", expectedUrl: "/student/fees" },
    { role: "STUDENT", id: "n-10", expectedUrl: "/student/examinations" },
    { role: "PARENT", id: "n-2", expectedUrl: "/parent/fees" },
    { role: "PARENT", id: "n-10", expectedUrl: "/parent/results" },
    { role: "TEACHER", id: "n-8", expectedUrl: "/teacher" },
  ];

  for (const c of cases) {
    const restore = mockModules({
      "@/lib/auth/session": {
        requireAuth: async () => ({
          userId: "u-1",
          institutionId: "inst-1",
          role: c.role,
        }),
        UnauthorizedError: class extends Error {},
        ForbiddenError: class extends Error {},
      },
      "@/lib/services/notification.service": {
        getUserNotifications: async () => makeNotifications(),
        markNotificationAsRead: async () => {},
      },
      "@/lib/db": {
        __esModule: true,
        default: {
          institution: {
            findUnique: async () => null,
          },
        },
      },
    });

    try {
      const route = await import(`../app/api/shared/notifications/route?t=${Date.now()}`);
      const res = await route.GET(new NextRequest("http://localhost/api/shared/notifications"));
      assert.equal(res.status, 200);
      const json = await res.json();
      const item = json.data.find((n: any) => n.id === c.id);
      assert.ok(item, `notification ${c.id} present for role ${c.role}`);
      assert.equal(item.actionUrl, c.expectedUrl, `${c.role} ${c.id} -> ${c.expectedUrl}`);
    } finally {
      restore();
    }
  }
});

test("GET /api/shared/notifications routes TEACHER announcement with campus slug", async () => {
  const restore = mockModules({
    "@/lib/auth/session": {
      requireAuth: async () => ({
        userId: "u-teach-1",
        institutionId: "inst-1",
        role: "TEACHER",
      }),
      UnauthorizedError: class extends Error {},
      ForbiddenError: class extends Error {},
    },
    "@/lib/services/notification.service": {
      getUserNotifications: async () => makeNotifications([{ title: "General Announcement", category: "ANNOUNCEMENT" }]),
      markNotificationAsRead: async () => {},
    },
    "@/lib/db": {
      __esModule: true,
      default: {
        institution: {
          findUnique: async () => ({ slug: "apex-tech" }),
        },
      },
    },
  });

  try {
    const route = await import(`../app/api/shared/notifications/route?t=${Date.now()}`);
    const res = await route.GET(new NextRequest("http://localhost/api/shared/notifications"));
    assert.equal(res.status, 200);
    const json = await res.json();
    const item = json.data.find((n: any) => n.title === "General Announcement");
    assert.ok(item, "teacher announcement present");
    assert.equal(item.actionUrl, "/campus/apex-tech/teacher/communication", "TEACHER announcement with slug -> campus teacher communication");
  } finally {
    restore();
  }
});

test("GET /api/shared/notifications routes security roles", async () => {
  // Use a non-ANNOUNCEMENT notification so the ANNOUNCEMENT block does not intercept first.
  const restore = mockModules({
    "@/lib/auth/session": {
      requireAuth: async () => ({
        userId: "u-sec-1",
        institutionId: "inst-1",
        role: "SECURITY_GUARD",
      }),
      UnauthorizedError: class extends Error {},
      ForbiddenError: class extends Error {},
    },
    "@/lib/services/notification.service": {
      getUserNotifications: async () => makeNotifications([{ title: "Gate Patrol", category: "SECURITY" }]),
      markNotificationAsRead: async () => {},
    },
    "@/lib/db": {
      __esModule: true,
      default: {
        institution: {
          findUnique: async () => null,
        },
      },
    },
  });

  try {
    const route = await import(`../app/api/shared/notifications/route?t=${Date.now()}`);
    const res = await route.GET(new NextRequest("http://localhost/api/shared/notifications"));
    assert.equal(res.status, 200);
    const json = await res.json();
    const item = json.data.find((n: any) => n.title === "Gate Patrol");
    assert.ok(item, "security notification present");
    assert.equal(item.actionUrl, "/security/dashboard", "SECURITY_GUARD -> /security/dashboard");
  } finally {
    restore();
  }
});
