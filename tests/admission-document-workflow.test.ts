import test from "node:test";
import assert from "node:assert/strict";
import db from "../lib/db";
import {
  getStoredApplicationDocuments,
  verifySingleAdmissionDocument,
  markAllAdmissionDocumentsVerified,
  syncApplicationChecklistFromSubmission,
} from "../lib/services/admission-documents.service";

async function apex() {
  const inst = await db.institution.findFirst({ where: { name: { contains: "Apex" } }, select: { id: true } });
  assert.ok(inst, "Apex institution exists");
  const admin = await db.user.findFirst({ where: { email: "admin@apex.edu" }, select: { id: true } });
  assert.ok(admin, "Apex admin user exists");
  const ay = await db.academicYear.findFirst({ where: { institutionId: inst.id } });
  assert.ok(ay, "Apex academic year exists");
  const course = await db.course.findFirst({ where: { institutionId: inst.id } });
  assert.ok(course, "Apex course exists");
  return { instId: inst.id, adminId: admin.id, ay: ay.id, courseId: course.id };
}

async function ensureApplication({ instId, ay, courseId }: { instId: string; ay: string; courseId: string }) {
  const existing = await db.admissionApplication.findFirst({ where: { institutionId: instId }, orderBy: { createdAt: "asc" } });
  if (existing) return existing.id;
  const app = await db.admissionApplication.create({
    data: {
      institutionId: instId,
      academicYearId: ay,
      courseId,
      applicationNumber: `TESTDOC-${Date.now()}`,
      firstName: "Synthetic",
      lastName: "Applicant",
      fullName: "Synthetic Applicant",
      email: `synthetic.applicant.${Date.now()}@apex.edu`,
      phone: "9999999999",
      dob: new Date("2005-01-01"),
      gender: "Male",
      status: "SUBMITTED",
      documentStatus: "PENDING",
    },
  });
  return app.id;
}

async function seededDocs(instId: string, appId: string) {
  return syncApplicationChecklistFromSubmission(
    instId,
    appId,
    [
      { documentType: "photo", isSubmitted: true, verificationStatus: "PENDING" },
      { documentType: "marksheet", isSubmitted: false, verificationStatus: "PENDING" },
    ],
    { preserveExistingVerification: false }
  );
}

test("admission docs: individual verification and rejection with reason persist", async () => {
  const { instId, adminId, ay, courseId } = await apex();
  const appId = await ensureApplication({ instId, ay, courseId });
  await seededDocs(instId, appId);

  const docs = await getStoredApplicationDocuments(instId, appId);
  const pending = docs.find((d) => d.isSubmitted && d.verificationStatus === "PENDING");
  assert.ok(pending, "has a submitted pending document");

  await verifySingleAdmissionDocument({
    institutionId: instId,
    applicationId: appId,
    docId: pending.id,
    status: "VERIFIED",
    actorUserId: adminId,
  });
  let after = await getStoredApplicationDocuments(instId, appId);
  assert.equal(after.find((d) => d.id === pending.id)?.verificationStatus, "VERIFIED", "verification persisted");

  const submitted = docs.find((d) => d.isSubmitted);
  assert.ok(submitted, "has a submitted document");
  await verifySingleAdmissionDocument({
    institutionId: instId,
    applicationId: appId,
    docId: submitted.id,
    status: "REJECTED",
    rejectionReason: "Test rejection reason",
    actorUserId: adminId,
  });
  after = await getStoredApplicationDocuments(instId, appId);
  assert.equal(after.find((d) => d.id === submitted.id)?.verificationStatus, "REJECTED", "rejection persisted");
  assert.equal(after.find((d) => d.id === submitted.id)?.rejectionReason, "Test rejection reason", "reason persisted");
});

test("admission docs: bulk mark all verified skips unsubmitted documents", async () => {
  const { instId, adminId, ay, courseId } = await apex();
  const appId = await ensureApplication({ instId, ay, courseId });
  await seededDocs(instId, appId);

  await markAllAdmissionDocumentsVerified({ institutionId: instId, applicationId: appId, actorUserId: adminId });
  const docs = await getStoredApplicationDocuments(instId, appId);
  for (const d of docs) {
    if (d.isSubmitted) assert.equal(d.verificationStatus, "VERIFIED", "submitted document verified");
    else assert.notEqual(d.verificationStatus, "VERIFIED", "unsubmitted document not verified");
  }
});

test("admission docs: cross-institution access denied", async () => {
  const { instId, adminId, ay, courseId } = await apex();
  const appId = await ensureApplication({ instId, ay, courseId });
  await seededDocs(instId, appId);
  const docs = await getStoredApplicationDocuments(instId, appId);
  const d = docs.find((x) => x.isSubmitted);
  if (d) {
    await assert.rejects(
      () =>
        verifySingleAdmissionDocument({
          institutionId: "00000000-0000-0000-0000-000000000000",
          applicationId: appId,
          docId: d.id,
          status: "VERIFIED",
          actorUserId: adminId,
        }),
      /document|not found|access|institution/i
    );
  }
});
