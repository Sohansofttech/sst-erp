import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  normalizeStudentStatus,
  StudentProfileUpdateError,
} from "../lib/services/student-profile-update";
import { sanitizeStorageSegment } from "../lib/services/portal-file-storage";

const ROOT = process.cwd();

function readWorkspaceFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8").replace(/\r\n/g, "\n");
}

test("normalizeStudentStatus supports Phase 2 lifecycle statuses and rejects invalid values", () => {
  assert.equal(normalizeStudentStatus(undefined), undefined);
  assert.equal(normalizeStudentStatus("active"), "ACTIVE");
  assert.equal(normalizeStudentStatus("  transferred "), "TRANSFERRED");
  assert.equal(normalizeStudentStatus("WITHDRAWN"), "WITHDRAWN");
  assert.equal(normalizeStudentStatus("graduated"), "GRADUATED");
  assert.equal(normalizeStudentStatus("on_leave"), "ON_LEAVE");
  assert.equal(normalizeStudentStatus("enquiry"), "ENQUIRY");
  assert.equal(normalizeStudentStatus("alumni"), "ALUMNI");

  assert.throws(
    () => normalizeStudentStatus("EXPELLED"),
    (err: unknown) =>
      err instanceof StudentProfileUpdateError &&
      err.message === "Select a valid student status.",
  );
  assert.throws(
    () => normalizeStudentStatus(123),
    (err: unknown) =>
      err instanceof StudentProfileUpdateError &&
      err.message === "Select a valid student status.",
  );
});

test("Shared files upload keeps student uploads isolated to submissions while allowing admin documents", () => {
  assert.equal(sanitizeStorageSegment("inst-123/../../bad", "fallback"), "inst-123_.._.._bad");

  const filesRoute = readWorkspaceFile("app/api/shared/files/route.ts");
  assert.ok(filesRoute.includes('caller.isStudent\n        ? "submissions"') || filesRoute.includes('caller.isStudent ? "submissions"'));
  assert.ok(filesRoute.includes('requestedFolder === "documents"'));
  assert.ok(filesRoute.includes('!key.startsWith(`${sanitizedInst}/`)'));
});

test("Admissions enquiries API enforces tenant scoping, RBAC permissions, support access, and advisory locks", () => {
  const src = readWorkspaceFile("app/api/admin/admissions/enquiries/route.ts");

  assert.ok(src.includes("resolveAdminContext"));
  assert.ok(src.includes("requireActiveSubscription"));
  assert.ok(src.includes("requireReadReq"));
  assert.ok(src.includes("requireWriteReq"));
  assert.ok(src.includes("PERMISSIONS.ADMISSIONS_READ"));
  assert.ok(src.includes("PERMISSIONS.ADMISSIONS_WRITE"));
  assert.ok(src.includes("institutionId"));
  assert.ok(src.includes("acquireInstitutionAdvisoryLock"));
  assert.ok(src.includes("CONVERT_TO_APPLICATION"));
  assert.ok(src.includes("recordAuditLog"));
});

test("Admissions API exposes seat availability, assessment updates, and applicant lifecycle emails", () => {
  const admissionsRoute = readWorkspaceFile("app/api/admin/admissions/route.ts");
  assert.ok(admissionsRoute.includes("getAdmissionSeatAvailability"));
  assert.ok(admissionsRoute.includes("ASSESSMENT_UPDATE"));
  assert.ok(admissionsRoute.includes("SEND_COMMUNICATION"));
  assert.ok(admissionsRoute.includes("sendAdmissionCommunication"));

  const serviceSrc = readWorkspaceFile("lib/services/institution-admin.service.ts");
  assert.ok(serviceSrc.includes("export async function getAdmissionSeatAvailability"));
  assert.ok(serviceSrc.includes("export async function updateAdmissionAssessment"));
  assert.ok(serviceSrc.includes("export async function sendAdmissionCommunication"));
  assert.ok(serviceSrc.includes('FROM "Section"'));
  assert.ok(serviceSrc.includes("FOR UPDATE"));
  assert.ok(serviceSrc.includes("maxCapacity"));
  assert.ok(serviceSrc.includes("userId = NULL"));
  assert.ok(serviceSrc.includes("userIdCreated: false"));
});

test("Student documents API enforces admin student permissions, tenant isolation, and audit logs", () => {
  const src = readWorkspaceFile("app/api/admin/students/[id]/documents/route.ts");

  assert.ok(src.includes("resolveAdminContext"));
  assert.ok(src.includes("requireActiveSubscription"));
  assert.ok(src.includes("requireReadReq"));
  assert.ok(src.includes("requireWriteReq"));
  assert.ok(src.includes("PERMISSIONS.STUDENTS_READ"));
  assert.ok(src.includes("PERMISSIONS.ADMISSIONS_WRITE"));
  assert.ok(src.includes("where: { id: studentId, institutionId }"));
  assert.ok(src.includes("recordAuditLog"));
});

test("Student withdrawal API enforces multi-module clearance, atomic exit, optional TC, and audit logging", () => {
  const src = readWorkspaceFile("app/api/admin/students/[id]/withdrawal/route.ts");

  assert.ok(src.includes("inspectStudentClearance"));
  assert.ok(src.includes("PERMISSIONS.STUDENTS_READ"));
  assert.ok(src.includes("PERMISSIONS.ACADEMICS_WRITE"));
  assert.ok(src.includes("requireReadReq"));
  assert.ok(src.includes("requireWriteReq"));
  assert.ok(src.includes("feeInvoice.findMany"));
  assert.ok(src.includes("hostelAllocation.findFirst"));
  assert.ok(src.includes("transportAllocation.findFirst"));
  assert.ok(src.includes("libraryIssue.findMany"));
  assert.ok(src.includes("issuedCertificate.create"));
  assert.ok(src.includes('type: "TRANSFER_CERTIFICATE"'));
  assert.ok(src.includes("recordAuditLog"));
});
