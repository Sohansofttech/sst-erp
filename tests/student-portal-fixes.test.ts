import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import fs from "node:fs";
import path from "node:path";
import db from "../lib/db";
import {
  clearClientSessionCache,
  fetchClientSession,
} from "../lib/auth/client-session";
import {
  notifyStudentAndParents,
  sendNotification,
} from "../lib/services/notification.service";

const originalFetch = globalThis.fetch;
if (!process.env.DATABASE_URL && !(global as { prisma?: unknown }).prisma) {
  process.env.DATABASE_URL = "postgresql://test:test@localhost:5432/test";
}

afterEach(() => {
  globalThis.fetch = originalFetch;
  clearClientSessionCache();
});

test("fetchClientSession reuses fresh cached response and clears on invalidation", async () => {
  let fetchCount = 0;
  globalThis.fetch = (async () => {
    fetchCount++;
    return new Response(
      JSON.stringify({
        success: true,
        data: {
          session: {
            userId: "usr-1",
            email: "student@example.edu",
            role: "STUDENT",
            fullName: "Parthiv Dega",
            institutionName: "Aarohan Institute",
          },
        },
      }),
      { status: 200 }
    );
  }) as typeof fetch;

  const first = await fetchClientSession();
  const second = await fetchClientSession();

  assert.equal(first.success, true);
  assert.equal(second.success, true);
  assert.equal(fetchCount, 1);

  clearClientSessionCache();
  await fetchClientSession();
  assert.equal(fetchCount, 2);
});

test("sendNotification never broadcasts when explicit recipientUserIds is empty", async () => {
  const dbAny = db as any;
  const origUserFindMany = dbAny.user.findMany;
  const origNotifCreate = dbAny.notification.create;
  let userFindManyCalled = false;
  let notifCreated = false;

  dbAny.user.findMany = async () => {
    userFindManyCalled = true;
    return [];
  };
  dbAny.notification.create = async () => {
    notifCreated = true;
    return { id: "notif-should-not-exist" };
  };

  try {
    const res = await sendNotification({
      institutionId: "inst-1",
      title: "Fee Payment",
      message: "Should not broadcast",
      category: "FEE",
      recipientUserIds: [],
    });

    assert.equal(res, null);
    assert.equal(userFindManyCalled, false);
    assert.equal(notifCreated, false);
  } finally {
    dbAny.user.findMany = origUserFindMany;
    dbAny.notification.create = origNotifCreate;
  }
});

test("notifyStudentAndParents sends FEE notification to student and verified portal-active parents", async () => {
  const dbAny = db as any;
  const origStudentFindMany = dbAny.student.findMany;
  const origUserFindMany = dbAny.user.findMany;
  const origNotifCreate = dbAny.notification.create;
  const origRecipientCreateMany = dbAny.notificationRecipient.createMany;
  const origInstFindUnique = dbAny.institution.findUnique;

  let createdNotification: any = null;
  let createdRecipients: any[] = [];

  dbAny.student.findMany = async () => [
    {
      userId: "usr-student-1",
      guardianLinks: [
        { guardianAccount: { userId: "usr-parent-1" } },
        { guardianAccount: { userId: null } },
      ],
    },
  ];
  dbAny.user.findMany = async () => [
    { id: "usr-student-1", email: "", name: "Student One" },
    { id: "usr-parent-1", email: "", name: "Parent One" },
  ];
  dbAny.notification.create = async ({ data }: any) => {
    createdNotification = { id: "notif-fee-1", ...data };
    return createdNotification;
  };
  dbAny.notificationRecipient.createMany = async ({ data }: any) => {
    createdRecipients = data;
    return { count: data.length };
  };
  dbAny.institution.findUnique = async () => ({ name: "Test Inst" });

  try {
    const notif = await notifyStudentAndParents({
      institutionId: "inst-1",
      studentIds: ["stu-1"],
      title: "New Fee Invoice Raised: INV-2026-00001",
      message: "Tuition fee invoice of ₹45,000 raised.",
      category: "FEE",
    });

    assert.ok(notif);
    assert.equal(createdNotification.category, "FEE");
    assert.equal(createdNotification.audienceRole, "STUDENT");
    assert.deepEqual(
      createdRecipients.map((r) => r.userId).sort(),
      ["usr-parent-1", "usr-student-1"]
    );
  } finally {
    dbAny.student.findMany = origStudentFindMany;
    dbAny.user.findMany = origUserFindMany;
    dbAny.notification.create = origNotifCreate;
    dbAny.notificationRecipient.createMany = origRecipientCreateMany;
    dbAny.institution.findUnique = origInstFindUnique;
  }
});

test("Campus services UI and API restrict student resource bookings away from Auditorium", () => {
  const pageSrc = fs.readFileSync(
    path.join(process.cwd(), "app/student/campus-services/page.tsx"),
    "utf8"
  );
  const routeSrc = fs.readFileSync(
    path.join(process.cwd(), "app/api/student/resources/route.ts"),
    "utf8"
  );

  assert.equal(pageSrc.includes('value="AUDITORIUM"'), false);
  assert.equal(pageSrc.includes("LAB_WORKSTATION"), true);
  assert.equal(pageSrc.includes("LIBRARY_STUDY_ROOM"), true);
  assert.equal(routeSrc.includes("ALLOWED_STUDENT_RESOURCE_TYPES"), true);
});
