import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import Module from "node:module";
import { NextRequest } from "next/server";
import db from "../lib/db";
import {
  analyzeCcRecipients,
  areAllFilteredSelected,
  buildEmailDispatchPayload,
  canShowRoleFilterDropdown,
  dedupeRecipientIds,
  getRecipientRoleBadgeLabel,
  normalizeEmailRecipientRole,
  pruneSelectedIdsForEmailType,
  pruneSelectedIdsForRole,
  resolveSelectedRecipients,
  toggleRecipientId,
  toggleSelectAllFilteredIds,
  type EmailRecipientOption,
} from "../lib/email/recipient-selection";

const SAMPLE_RECIPIENTS: EmailRecipientOption[] = [
  { id: "stu-1", name: "Alice Student", email: "alice@apex.edu", role: "STUDENT", identifier: "ROLL-01" },
  { id: "stu-2", name: "Bob Student", email: "bob@apex.edu", role: "STUDENT", identifier: "ROLL-02" },
  { id: "fac-1", name: "Dr. Sharma", email: "sharma@apex.edu", role: "TEACHER", identifier: "FAC-01", department: "CSE" },
  { id: "fac-2", name: "Prof. Rao (HOD)", email: "rao@apex.edu", role: "HOD", identifier: "FAC-02", department: "ECE" },
  { id: "par-1", name: "Parent Verified", email: "parent@apex.edu", role: "PARENT", identifier: "Student: Alice" },
  { id: "par-2", name: "Guardian Alias", email: "guardian@apex.edu", role: "GUARDIAN", identifier: "Student: Bob" },
  { id: "nomail-1", name: "Missing Email Student", email: "", role: "STUDENT", identifier: "ROLL-03" },
];

const SAMPLE_MAP = new Map<string, EmailRecipientOption>(SAMPLE_RECIPIENTS.map((r) => [r.id, r]));

test("bug8 frontend helpers: student, faculty (including HOD), and guardian role labels and filtering", () => {
  assert.equal(getRecipientRoleBadgeLabel("STUDENT"), "Students");
  assert.equal(getRecipientRoleBadgeLabel("TEACHER"), "Faculty");
  assert.equal(getRecipientRoleBadgeLabel("HOD"), "Faculty");
  assert.equal(getRecipientRoleBadgeLabel("PARENT"), "Guardians");
  assert.equal(getRecipientRoleBadgeLabel("GUARDIAN"), "Guardians");
  assert.equal(normalizeEmailRecipientRole("HOD"), "TEACHER");
  assert.equal(normalizeEmailRecipientRole("GUARDIAN"), "PARENT");

  assert.equal(
    canShowRoleFilterDropdown({ lockRole: false, displayedRoleCount: 3, emailType: "DIRECT" }),
    true
  );
  assert.equal(
    canShowRoleFilterDropdown({ lockRole: true, displayedRoleCount: 3, emailType: "DIRECT" }),
    false
  );
  assert.equal(
    canShowRoleFilterDropdown({ lockRole: false, displayedRoleCount: 3, emailType: "INVITATION" }),
    false
  );

  // Switching to GUARDIAN / PARENT keeps both PARENT & GUARDIAN and drops STUDENT/TEACHER
  assert.deepEqual(
    pruneSelectedIdsForRole(["stu-1", "fac-1", "par-1", "par-2"], SAMPLE_MAP, "PARENT"),
    ["par-1", "par-2"]
  );
  // Switching to TEACHER keeps TEACHER & HOD
  assert.deepEqual(
    pruneSelectedIdsForRole(["stu-1", "fac-1", "fac-2", "par-1"], SAMPLE_MAP, "TEACHER"),
    ["fac-1", "fac-2"]
  );
  // Switching to INVITATION keeps strictly STUDENT
  assert.deepEqual(
    pruneSelectedIdsForEmailType(["stu-1", "fac-1", "par-1"], SAMPLE_MAP, "INVITATION"),
    ["stu-1"]
  );
});

test("bug8 frontend helpers: individual toggle, select all/deselect all filtered, and selected count", () => {
  let selected: string[] = [];
  selected = toggleRecipientId(selected, "stu-1");
  selected = toggleRecipientId(selected, "fac-1");
  assert.deepEqual(selected, ["stu-1", "fac-1"]);

  // Toggle same ID off
  selected = toggleRecipientId(selected, "stu-1");
  assert.deepEqual(selected, ["fac-1"]);

  // Select All Filtered adds remaining visible IDs while preserving existing non-filtered selection
  const filteredStudentIds = ["stu-1", "stu-2"];
  assert.equal(areAllFilteredSelected(selected, filteredStudentIds), false);
  selected = toggleSelectAllFilteredIds(selected, filteredStudentIds);
  assert.deepEqual(selected, ["fac-1", "stu-1", "stu-2"]);
  assert.equal(areAllFilteredSelected(selected, filteredStudentIds), true);

  // Toggling Select All again deselects only the filtered IDs and preserves fac-1
  selected = toggleSelectAllFilteredIds(selected, filteredStudentIds);
  assert.deepEqual(selected, ["fac-1"]);

  // Deduplication keeps exact unique count
  assert.deepEqual(dedupeRecipientIds(["stu-1", "stu-1", " ", "fac-1"]), ["stu-1", "fac-1"]);
  assert.equal(resolveSelectedRecipients(["stu-1", "stu-1", "fac-1"], SAMPLE_MAP).length, 2);
});

test("bug8 frontend helpers: payload validation and exact request construction before sending", () => {
  const emptyResult = buildEmailDispatchPayload({
    emailType: "DIRECT",
    selectedIds: [],
    recipientMap: SAMPLE_MAP,
    title: "Hello",
    message: "World",
    category: "ACADEMIC",
    ccInput: "",
  });
  assert.equal(emptyResult.ok, false);

  const missingEmailResult = buildEmailDispatchPayload({
    emailType: "DIRECT",
    selectedIds: ["nomail-1"],
    recipientMap: SAMPLE_MAP,
    title: "Hello",
    message: "World",
    category: "ACADEMIC",
    ccInput: "",
  });
  assert.equal(missingEmailResult.ok, false);
  if (!missingEmailResult.ok) {
    assert.match(missingEmailResult.error, /Email address missing/);
  }

  const duplicateCcResult = buildEmailDispatchPayload({
    emailType: "DIRECT",
    selectedIds: ["stu-1"],
    recipientMap: SAMPLE_MAP,
    title: "Notice",
    message: "Body",
    category: "ACADEMIC",
    ccInput: "alice@apex.edu",
  });
  assert.equal(duplicateCcResult.ok, false);

  const invalidCcAnalysis = analyzeCcRecipients("bad-email, dean@ext.org, bob@apex.edu", [
    SAMPLE_MAP.get("bob@apex.edu") || SAMPLE_RECIPIENTS[1],
  ]);
  assert.deepEqual(invalidCcAnalysis.invalid, ["bad-email"]);
  assert.deepEqual(invalidCcAnalysis.duplicatesWithTo, ["bob@apex.edu"]);
  assert.deepEqual(invalidCcAnalysis.valid, ["dean@ext.org"]);

  const directPayload = buildEmailDispatchPayload({
    emailType: "DIRECT",
    selectedIds: ["stu-1", "stu-1", "fac-1"],
    recipientMap: SAMPLE_MAP,
    title: "  Exam Update  ",
    message: "  Please check the updated schedule.  ",
    category: "EXAMINATION",
    ccInput: "dean@ext.org; provost@ext.org",
  });
  assert.equal(directPayload.ok, true);
  if (directPayload.ok) {
    assert.deepEqual(directPayload.payload, {
      action: "SEND_DIRECT",
      recipientIds: ["stu-1", "fac-1"],
      title: "Exam Update",
      message: "Please check the updated schedule.",
      category: "EXAMINATION",
      cc: ["dean@ext.org", "provost@ext.org"],
    });
  }

  const invitePayload = buildEmailDispatchPayload({
    emailType: "INVITATION",
    selectedIds: ["stu-1"],
    recipientMap: SAMPLE_MAP,
    title: "",
    message: "",
    category: "ACADEMIC",
    ccInput: "ignored@ext.org",
  });
  assert.equal(invitePayload.ok, true);
  if (invitePayload.ok) {
    assert.equal(invitePayload.payload.action, "SEND_INVITATION");
    assert.deepEqual(invitePayload.payload.recipientIds, ["stu-1"]);
    assert.equal(invitePayload.payload.cc, undefined);
  }
});

test("bug8 modal integration: EmailDispatchModal wires selection, race guards, reset, and payload helper", () => {
  const modalSrc = fs.readFileSync(
    path.join(process.cwd(), "components", "admin", "EmailDispatchModal.tsx"),
    "utf8"
  );
  assert.match(modalSrc, /buildEmailDispatchPayload/);
  assert.match(modalSrc, /toggleSelectAllFilteredIds/);
  assert.match(modalSrc, /clearAllSelected/);
  assert.match(modalSrc, /directoryRequestSeqRef/);
  assert.match(modalSrc, /AbortController/);
  assert.match(modalSrc, /credentials:\s*"include"/);
});

test("bug8 API routes: recipient search, guardian verification, isolation, and mocked dispatch payload", async () => {
  const apex = await db.institution.findFirst({ where: { name: { contains: "Apex" } }, select: { id: true } });
  const horizon = await db.institution.findFirst({ where: { name: { contains: "Horizon" } }, select: { id: true } });
  assert.ok(apex && horizon, "Apex and Horizon institutions must exist in local DB");

  let activeInstId = apex.id;
  const dispatchedCalls: Array<{ toEmail: string; subject: string; cc?: string[] }> = [];

  const originalLoad = Reflect.get(Module, "_load");
  Reflect.set(Module, "_load", function (this: unknown, request: string, ...args: unknown[]) {
    if (request === "@/lib/security/admin-auth") {
      return {
        resolveAdminContext: async () => ({
          institutionId: activeInstId,
          userId: "admin-test-user",
          userRole: "INSTITUTION_ADMIN",
        }),
        handleAdminApiError: (e: any) =>
          new Response(JSON.stringify({ success: false, error: e?.message || "error" }), { status: 500 }),
      };
    }
    if (request === "@/lib/security/support-access") {
      return { requireReadReq: async () => {}, requireWriteReq: async () => {} };
    }
    if (request === "@/lib/services/email.service") {
      return {
        sendDirectEmail: async (to: { email: string }, opts: { subject: string; cc?: string[] }) => {
          dispatchedCalls.push({ toEmail: to.email, subject: opts.subject, cc: opts.cc });
          return { success: true, status: "SENT", messageId: "mock-msg-id", previewUrl: false };
        },
        sendRoleCredentialInvitation: async () => ({ success: true, status: "SENT" }),
        sendAnnouncementNotification: async () => ({ success: true, status: "SENT" }),
        previewEmail: () => ({ subject: "Preview", html: "<p>Preview</p>", text: "Preview" }),
        getEmailServiceStatus: async () => ({ mode: "simulated", configured: true }),
        getAppBaseUrl: () => "http://localhost:3000",
        getRolePortalLoginUrl: () => "http://localhost:3000/login",
      };
    }
    return Reflect.apply(originalLoad, this, [request, ...args]);
  });

  try {
    const emailRoute = await import(`../app/api/admin/email/route?t=${Date.now()}`);

    // 1. Student recipient display
    activeInstId = apex.id;
    const stuRes = await emailRoute.GET(
      new NextRequest("http://localhost/api/admin/email?action=recipients&role=STUDENT")
    );
    const stuJson = await stuRes.json();
    assert.equal(stuRes.status, 200);
    assert.equal(stuJson.success, true);
    assert.ok(stuJson.data.length >= 1, "Apex students returned");
    assert.ok(stuJson.data.every((r: any) => r.role === "STUDENT" && r.email.includes("@")));

    // 2. Faculty recipient display (TEACHER / HOD)
    const facRes = await emailRoute.GET(
      new NextRequest("http://localhost/api/admin/email?action=recipients&role=TEACHER")
    );
    const facJson = await facRes.json();
    assert.equal(facRes.status, 200);
    assert.ok(facJson.data.length >= 1, "Apex faculty returned");

    // 3. Guardian filtering: every returned parent has verified portal-accessible link
    const parRes = await emailRoute.GET(
      new NextRequest("http://localhost/api/admin/email?action=recipients&role=PARENT")
    );
    const parJson = await parRes.json();
    assert.equal(parRes.status, 200);
    for (const parent of parJson.data) {
      assert.equal(parent.role, "PARENT");
      assert.ok(String(parent.identifier || "").length > 0);
    }

    // 4. Search filtering by query string
    const qRes = await emailRoute.GET(
      new NextRequest("http://localhost/api/admin/email?action=recipients&role=STUDENT&q=john.doe")
    );
    const qJson = await qRes.json();
    assert.equal(qRes.status, 200);
    assert.ok(qJson.data.some((r: any) => r.email.toLowerCase().includes("john.doe")));

    // 5. Cross-institution isolation in GET
    activeInstId = horizon.id;
    const horizonRes = await emailRoute.GET(
      new NextRequest("http://localhost/api/admin/email?action=recipients&role=ALL")
    );
    const horizonJson = await horizonRes.json();
    assert.equal(horizonRes.status, 200);
    const horizonIds = new Set(horizonJson.data.map((r: any) => r.id));
    assert.ok(!horizonIds.has(stuJson.data[0].id), "Apex recipient does not appear in Horizon");

    // 6. Cross-institution & mixed-tenant POST rejected 403 (0 emails sent)
    const horizonStuRes = await emailRoute.GET(
      new NextRequest("http://localhost/api/admin/email?action=recipients&role=STUDENT")
    );
    const horizonStuJson = await horizonStuRes.json();
    assert.ok(horizonStuJson.data.length >= 1, "Horizon student exists");

    dispatchedCalls.length = 0;
    const crossPostRes = await emailRoute.POST(
      new NextRequest("http://localhost/api/admin/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "SEND_DIRECT",
          recipientIds: [horizonStuJson.data[0].id, stuJson.data[0].id],
          title: "Isolation Check",
          message: "Should reject mixed tenant IDs",
        }),
      })
    );
    assert.equal(crossPostRes.status, 403);
    assert.equal(dispatchedCalls.length, 0);

    // 7. Valid same-institution POST payload invokes mailer mock without dispatching real emails
    activeInstId = apex.id;
    const selectedTargets = [stuJson.data[0].id, facJson.data[0].id];
    const okPostRes = await emailRoute.POST(
      new NextRequest("http://localhost/api/admin/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "SEND_DIRECT",
          recipientIds: selectedTargets,
          title: "Campus Dispatch Test",
          message: "Simulated test message",
          category: "ACADEMIC",
          cc: ["observer@external.test"],
        }),
      })
    );
    const okPostJson = await okPostRes.json();
    assert.equal(okPostRes.status, 200);
    assert.equal(okPostJson.success, true);
    assert.equal(okPostJson.dispatchedCount, 2);
    assert.equal(dispatchedCalls.length, 2);
    assert.deepEqual(dispatchedCalls[0].cc, ["observer@external.test"]);
  } finally {
    Reflect.set(Module, "_load", originalLoad);
  }
});
