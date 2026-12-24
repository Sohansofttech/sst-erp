import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { NextRequest } from "next/server";
import db from "../lib/db";
import { AUTH_COOKIE_NAME, computePasswordSignature, signToken } from "../lib/auth/jwt";
import { GET as getCertificates, POST as postCertificates, PUT as putCertificates } from "../app/api/admin/certificates/route";
import {
  CANONICAL_CERTIFICATE_TYPES,
  getCertificateTypeLabel,
  isValidApplicationTransition,
  normalizeApplicationStatusKey,
  normalizeCertificateTypeKey,
} from "../lib/certificates/types";
import { normalizeCertificateApplicationStatus } from "../lib/certificate-dashboard";

async function makeSignedAdminRequest(
  sessionPayload: {
    id: string;
    userId: string;
    email: string;
    name: string;
    role: string;
    institutionId: string;
    passwordSig: string;
  },
  url: string,
  options: { method?: string; body?: unknown } = {}
) {
  const token = await signToken(sessionPayload as any);
  const headers = new Headers();
  headers.set("Authorization", `Bearer ${token}`);
  headers.set("cookie", `${AUTH_COOKIE_NAME}=${token}`);
  if (options.body !== undefined) {
    headers.set("content-type", "application/json");
  }
  return new NextRequest(new URL(url, "http://localhost:3000"), {
    method: options.method || (options.body !== undefined ? "POST" : "GET"),
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
}

async function seedSyntheticTenant(tag: string) {
  const institutionId = crypto.randomUUID();
  const userId = crypto.randomUUID();
  const platformUserId = crypto.randomUUID();
  const roleId = crypto.randomUUID();
  const subscriptionId = crypto.randomUUID();
  const studentId = crypto.randomUUID();
  const suffix = `${tag}-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const code = `CRT${tag}${Date.now().toString().slice(-4)}${Math.floor(Math.random() * 10)}`;
  const email = `cert.test.${suffix.toLowerCase()}@synth.local`;
  const passwordHash = `$2b$10$${crypto.randomBytes(24).toString("hex").slice(0, 53)}`;

  const institution = await db.institution.create({
    data: {
      id: institutionId,
      name: `Synth Cert Institute ${tag}`,
      code,
      type: "COLLEGE",
      status: "ACTIVE",
    },
  });

  let createdPlanId: string | null = null;
  const cleanup = async () => {
    await db.certificateAuditLog.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.issuedCertificate.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.certificateApplication.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.certificateNumberConfig.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.certificateTemplate.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.student.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.membershipRole.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.institutionMembership.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.role.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.institutionSubscription.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.user.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.platformUser.deleteMany({ where: { id: platformUserId } }).catch(() => {});
    await db.platformInstitution.deleteMany({ where: { id: institutionId } }).catch(() => {});
    await db.institution.deleteMany({ where: { id: institutionId } }).catch(() => {});
    if (createdPlanId) {
      await db.subscriptionPlan.deleteMany({ where: { id: createdPlanId } }).catch(() => {});
    }
  };

  try {
    await db.platformInstitution.create({
      data: {
        id: institutionId,
        name: institution.name,
        code,
        slug: `synth-cert-${suffix.toLowerCase()}`,
        type: "COLLEGE",
        status: "ACTIVE",
      },
    });

    let plan = await db.subscriptionPlan.findFirst({ select: { id: true } });
  if (!plan) {
    createdPlanId = crypto.randomUUID();
    plan = await db.subscriptionPlan.create({
      data: {
        id: createdPlanId,
        code: `TEST-PLAN-${suffix}`,
        name: `Test Plan ${suffix}`,
        price: 0,
      },
      select: { id: true },
    });
  }

  await db.institutionSubscription.create({
    data: {
      id: subscriptionId,
      institutionId,
      planId: plan.id,
      status: "ACTIVE",
      startsAt: new Date(Date.now() - 86400000),
      endsAt: new Date(Date.now() + 365 * 86400000),
    },
  });

  const user = await db.user.create({
    data: {
      id: userId,
      institution: { connect: { id: institutionId } },
      email,
      passwordHash,
      fullName: `Admin ${tag}`,
      role: "ADMIN",
      isActive: true,
      status: "ACTIVE",
    },
  });

  await db.platformUser.create({
    data: {
      id: platformUserId,
      email,
      name: `Admin ${tag}`,
      status: "ACTIVE",
    },
  });

  await db.role.create({
    data: {
      id: roleId,
      institutionId,
      name: "Institution Admin",
      code: "INSTITUTION_ADMIN",
    },
  });

  const membership = await db.institutionMembership.create({
    data: {
      institutionId,
      userId: platformUserId,
      status: "ACTIVE",
    },
  });

  await db.membershipRole.create({
    data: {
      institutionId,
      membershipId: membership.id,
      roleId,
    },
  });

  const student = await db.student.create({
    data: {
      id: studentId,
      institution: { connect: { id: institutionId } },
      studentUniqueId: `STU-${suffix}`,
      rollNumber: `R${tag}01`,
      admissionNumber: `ADM-${suffix}`,
      firstName: "Aarav",
      lastName: tag,
      fullName: `Aarav ${tag}`,
      gender: "MALE",
      status: "ACTIVE",
    },
  });

  return {
    institution,
    user,
    platformUserId,
    student,
    session: {
      id: user.id,
      userId: user.id,
      email: user.email,
      name: user.fullName || `Admin ${tag}`,
      role: "ADMIN",
      institutionId,
      passwordSig: computePasswordSignature(passwordHash),
    },
    cleanup,
  };
  } catch (err) {
    await cleanup();
    throw err;
  }
}

test("E1: Canonical certificate template helpers and UI source match Prisma schema without stale props", () => {
  assert.equal(normalizeCertificateTypeKey("Bonafide Certificate"), "BONAFIDE");
  assert.equal(getCertificateTypeLabel("BONAFIDE"), "Bonafide Certificate");
  assert.ok(CANONICAL_CERTIFICATE_TYPES.some((item) => item.type === "BONAFIDE"));
  assert.equal(normalizeCertificateApplicationStatus("UNDER_REVIEW"), "Under Review");
  assert.equal(normalizeCertificateApplicationStatus("GENERATED"), "Generated");
  assert.equal(isValidApplicationTransition("SUBMITTED", "UNDER_VERIFICATION"), true);
  assert.equal(isValidApplicationTransition("SUBMITTED", "ISSUED"), false);
  assert.equal(isValidApplicationTransition("REJECTED", "APPROVED"), false);

  const pageSrc = fs.readFileSync(
    path.join(process.cwd(), "app/admin/certificates/page.tsx"),
    "utf8"
  );

  // Uses canonical Prisma properties instead of mock-only props
  assert.doesNotMatch(pageSrc, /\.isEnabled\b/);
  assert.doesNotMatch(pageSrc, /\.customBodyTemplate\b/);
  assert.doesNotMatch(pageSrc, /\.authorizedSignatoryTitle\b/);
  assert.doesNotMatch(pageSrc, /useState<CertificateType>\("Bonafide Certificate"\)/);

  assert.match(pageSrc, /useState<string>\("BONAFIDE"\)/);
  assert.match(pageSrc, /t\.isActive/);
  assert.match(pageSrc, /Create Template/);
  assert.match(pageSrc, /APPLICATION_TRANSITION/);
  assert.match(pageSrc, /NUMBER_CONFIG/);
});

test("E1 & E2 End-to-End against local PGlite: Templates, Dropdown Eligibility, Numbering, Transitions & Cross-Tenant Isolation", async () => {
  const alpha = await seedSyntheticTenant("ALPHA");
  const beta = await seedSyntheticTenant("BETA");

  try {
    // 1 & 4. Create active BONAFIDE template + inactive CHARACTER template via POST { type: "TEMPLATE" }
    const createBonafideReq = await makeSignedAdminRequest(
      alpha.session,
      "http://localhost:3000/api/admin/certificates",
      {
        method: "POST",
        body: {
          type: "TEMPLATE",
          name: "Bonafide Certificate",
          code: "BC-ALPHA",
          certificateType: "BONAFIDE",
          templateBody: "This certifies {{studentName}} ({{rollNumber}}) is enrolled.",
          requiresApproval: true,
          validityMonths: 12,
          isActive: true,
        },
      }
    );
    const createBonafideRes = await postCertificates(createBonafideReq);
    const createBonafideJson = await createBonafideRes.json();
    assert.equal(createBonafideRes.status, 200);
    assert.equal(createBonafideJson.success, true);
    const bonafideTemplate = createBonafideJson.data;
    assert.equal(bonafideTemplate.isActive, true);
    assert.equal(bonafideTemplate.type, "BONAFIDE");
    assert.equal(bonafideTemplate.code, "BC-ALPHA");

    // Duplicate template code in same institution rejected with 409
    const dupTemplateReq = await makeSignedAdminRequest(
      alpha.session,
      "http://localhost:3000/api/admin/certificates",
      {
        method: "POST",
        body: {
          type: "TEMPLATE",
          name: "Duplicate Bonafide",
          code: "BC-ALPHA",
          certificateType: "BONAFIDE",
          templateBody: "Duplicate code body check.",
        },
      }
    );
    const dupTemplateRes = await postCertificates(dupTemplateReq);
    assert.equal(dupTemplateRes.status, 409);

    // Create an INACTIVE template to verify inactive templates cannot be selected for requests
    const createInactiveReq = await makeSignedAdminRequest(
      alpha.session,
      "http://localhost:3000/api/admin/certificates",
      {
        method: "POST",
        body: {
          type: "TEMPLATE",
          name: "Inactive Character Template",
          code: "CC-OFF",
          certificateType: "CHARACTER",
          templateBody: "Inactive template body text.",
          isActive: false,
        },
      }
    );
    const createInactiveRes = await postCertificates(createInactiveReq);
    const createInactiveJson = await createInactiveRes.json();
    assert.equal(createInactiveRes.status, 200);
    const inactiveTemplate = createInactiveJson.data;
    assert.equal(inactiveTemplate.isActive, false);

    // 2 & 3. Retrieve templates & verify Bonafide active retrieval and inactive exclusion
    const getAlphaReq = await makeSignedAdminRequest(
      alpha.session,
      "http://localhost:3000/api/admin/certificates"
    );
    const getAlphaRes = await getCertificates(getAlphaReq);
    const getAlphaJson = await getAlphaRes.json();
    assert.equal(getAlphaRes.status, 200);
    assert.equal(getAlphaJson.data.templates.length, 2);
    const activeDropdownTemplates = getAlphaJson.data.templates.filter((t: any) => t.isActive === true);
    assert.equal(activeDropdownTemplates.length, 1);
    assert.equal(activeDropdownTemplates[0].type, "BONAFIDE");

    const inactiveAppReq = await makeSignedAdminRequest(
      alpha.session,
      "http://localhost:3000/api/admin/certificates",
      {
        method: "POST",
        body: {
          type: "APPLICATION",
          templateId: inactiveTemplate.id,
          studentId: alpha.student.id,
          purpose: "Should fail because template is inactive",
        },
      }
    );
    const inactiveAppRes = await postCertificates(inactiveAppReq);
    assert.equal(inactiveAppRes.status, 400);

    // 5. Edit and persist template via PUT { type: "TEMPLATE" }
    const editTplReq = await makeSignedAdminRequest(
      alpha.session,
      "http://localhost:3000/api/admin/certificates",
      {
        method: "PUT",
        body: {
          type: "TEMPLATE",
          id: bonafideTemplate.id,
          name: "Official Bonafide Certificate",
          code: "BC-ALPHA-V2",
          certificateType: "BONAFIDE",
          description: "Passport and Scholarship Bonafide",
          templateBody: "Updated official text for {{studentName}} ({{rollNumber}}).",
          requiresApproval: true,
          validityMonths: 6,
          isActive: true,
        },
      }
    );
    const editTplRes = await putCertificates(editTplReq);
    const editTplJson = await editTplRes.json();
    assert.equal(editTplRes.status, 200);
    assert.equal(editTplJson.data.name, "Official Bonafide Certificate");
    assert.equal(editTplJson.data.code, "BC-ALPHA-V2");
    assert.equal(editTplJson.data.validityMonths, 6);

    // Cross-institution template modification by Beta must return 404
    const crossEditTplReq = await makeSignedAdminRequest(
      beta.session,
      "http://localhost:3000/api/admin/certificates",
      {
        method: "PUT",
        body: {
          type: "TEMPLATE",
          id: bonafideTemplate.id,
          name: "Tampered by Beta",
          code: "HACK",
          certificateType: "BONAFIDE",
          templateBody: "Cross tenant attack body",
        },
      }
    );
    const crossEditTplRes = await putCertificates(crossEditTplReq);
    assert.equal(crossEditTplRes.status, 404);

    // 6. Save & retrieve numbering config; updating rule later must not reset sequence
    const saveNumReq = await makeSignedAdminRequest(
      alpha.session,
      "http://localhost:3000/api/admin/certificates",
      {
        method: "PUT",
        body: {
          type: "NUMBER_CONFIG",
          certificateType: "BONAFIDE",
          prefix: "ALPHA",
          delimiter: "/",
          sequenceLength: 4,
          includeYear: true,
          resetPeriod: "YEARLY",
        },
      }
    );
    const saveNumRes = await putCertificates(saveNumReq);
    const saveNumJson = await saveNumRes.json();
    assert.equal(saveNumRes.status, 200);
    assert.equal(saveNumJson.data.prefix, "ALPHA");
    assert.equal(saveNumJson.data.currentSequence, 0);

    // Create Application #1 using active BONAFIDE template
    const createApp1Req = await makeSignedAdminRequest(
      alpha.session,
      "http://localhost:3000/api/admin/certificates",
      {
        method: "POST",
        body: {
          type: "APPLICATION",
          templateId: bonafideTemplate.id,
          studentId: alpha.student.id,
          purpose: "Bank Education Loan",
        },
      }
    );
    const createApp1Res = await postCertificates(createApp1Req);
    const createApp1Json = await createApp1Res.json();
    assert.equal(createApp1Res.status, 200);
    const app1 = createApp1Json.data;
    assert.equal(app1.status, "SUBMITTED");

    // 8. Invalid transition: SUBMITTED -> ISSUED must be rejected (409)
    const invalidJumpReq = await makeSignedAdminRequest(
      alpha.session,
      "http://localhost:3000/api/admin/certificates",
      {
        method: "PUT",
        body: {
          type: "APPLICATION_TRANSITION",
          applicationId: app1.id,
          newStatus: "ISSUED",
        },
      }
    );
    const invalidJumpRes = await putCertificates(invalidJumpReq);
    assert.equal(invalidJumpRes.status, 409);

    // 7. Valid workflow transitions: SUBMITTED -> UNDER_VERIFICATION -> DOCUMENTS_REQUIRED -> APPROVED -> ISSUED
    for (const step of [
      { newStatus: "UNDER_VERIFICATION" },
      { newStatus: "DOCUMENTS_REQUIRED", notes: "Verify ID card" },
      { newStatus: "APPROVED" },
    ]) {
      const trReq = await makeSignedAdminRequest(
        alpha.session,
        "http://localhost:3000/api/admin/certificates",
        {
          method: "PUT",
          body: {
            type: "APPLICATION_TRANSITION",
            applicationId: app1.id,
            ...step,
          },
        }
      );
      const trRes = await putCertificates(trReq);
      const trJson = await trRes.json();
      assert.equal(trRes.status, 200);
      assert.equal(trJson.data.application.status, step.newStatus);
    }

    // Issue certificate #1 from APPROVED application
    const issue1Req = await makeSignedAdminRequest(
      alpha.session,
      "http://localhost:3000/api/admin/certificates",
      {
        method: "PUT",
        body: {
          type: "APPLICATION_TRANSITION",
          applicationId: app1.id,
          newStatus: "ISSUED",
        },
      }
    );
    const issue1Res = await putCertificates(issue1Req);
    const issue1Json = await issue1Res.json();
    assert.equal(issue1Res.status, 200);
    assert.equal(issue1Json.data.application.status, "ISSUED");
    const yearStr = String(new Date().getFullYear());
    assert.equal(issue1Json.data.issuedCertificate.certificateNumber, `ALPHA/${yearStr}/0001`);

    // 10. Duplicate issuance from same application must fail with 409 (terminal ISSUED also blocks)
    const dupIssueReq = await makeSignedAdminRequest(
      alpha.session,
      "http://localhost:3000/api/admin/certificates",
      {
        method: "PUT",
        body: {
          type: "APPLICATION_TRANSITION",
          applicationId: app1.id,
          newStatus: "APPROVED",
        },
      }
    );
    const dupIssueRes = await putCertificates(dupIssueReq);
    assert.equal(dupIssueRes.status, 409);

    // Updating existing numbering config MUST NOT reset currentSequence (stays >= 1)
    const updateNumReq = await makeSignedAdminRequest(
      alpha.session,
      "http://localhost:3000/api/admin/certificates",
      {
        method: "PUT",
        body: {
          type: "NUMBER_CONFIG",
          certificateType: "BONAFIDE",
          prefix: "ALPHA",
          delimiter: "/",
          sequenceLength: 5,
          includeYear: true,
          resetPeriod: "YEARLY",
        },
      }
    );
    const updateNumRes = await putCertificates(updateNumReq);
    const updateNumJson = await updateNumRes.json();
    assert.equal(updateNumRes.status, 200);
    assert.equal(updateNumJson.data.currentSequence, 1, "Existing sequence counter must not reset");

    // Pre-insert a manual colliding number `ALPHA/${yearStr}/00002` and verify next direct issue skips cleanly to 00003
    await db.issuedCertificate.create({
      data: {
        institutionId: alpha.institution.id,
        templateId: bonafideTemplate.id,
        studentId: alpha.student.id,
        certificateNumber: `ALPHA/${yearStr}/00002`,
        verificationCode: `VER-PRE-${Date.now()}`,
        certificateType: "BONAFIDE",
        title: "Pre-seeded Cert",
        contentSnapshot: "{}",
        issuedByUserId: alpha.user.id,
        status: "ACTIVE",
      },
    });

    const direct2Req = await makeSignedAdminRequest(
      alpha.session,
      "http://localhost:3000/api/admin/certificates",
      {
        method: "POST",
        body: {
          templateId: bonafideTemplate.id,
          studentId: alpha.student.id,
          certificateType: "BONAFIDE",
          title: "Passport Bonafide",
          purpose: "Passport Verification",
        },
      }
    );
    const direct2Res = await postCertificates(direct2Req);
    const direct2Json = await direct2Res.json();
    assert.equal(direct2Res.status, 200);
    assert.equal(direct2Json.data.certificateNumber, `ALPHA/${yearStr}/00003`);

    // 8b. Application #2 rejected without reason -> 400, rejected with valid reason -> REJECTED, then APPROVED -> 409
    const createApp2Req = await makeSignedAdminRequest(
      alpha.session,
      "http://localhost:3000/api/admin/certificates",
      {
        method: "POST",
        body: {
          type: "APPLICATION",
          templateId: bonafideTemplate.id,
          studentId: alpha.student.id,
          purpose: "Visa Letter",
        },
      }
    );
    const createApp2Res = await postCertificates(createApp2Req);
    const app2 = (await createApp2Res.json()).data;
    assert.equal(createApp2Res.status, 200);

    const rejectMissingReasonReq = await makeSignedAdminRequest(
      alpha.session,
      "http://localhost:3000/api/admin/certificates",
      {
        method: "PUT",
        body: {
          type: "APPLICATION_TRANSITION",
          applicationId: app2.id,
          newStatus: "REJECTED",
          reason: "no",
        },
      }
    );
    assert.equal((await putCertificates(rejectMissingReasonReq)).status, 400);

    const rejectValidReq = await makeSignedAdminRequest(
      alpha.session,
      "http://localhost:3000/api/admin/certificates",
      {
        method: "PUT",
        body: {
          type: "APPLICATION_TRANSITION",
          applicationId: app2.id,
          newStatus: "REJECTED",
          reason: "Incomplete fee clearance proof attached.",
        },
      }
    );
    const rejectValidRes = await putCertificates(rejectValidReq);
    assert.equal(rejectValidRes.status, 200);
    assert.equal((await rejectValidRes.json()).data.application.status, "REJECTED");

    const postRejectApproveReq = await makeSignedAdminRequest(
      alpha.session,
      "http://localhost:3000/api/admin/certificates",
      {
        method: "PUT",
        body: {
          type: "APPLICATION_TRANSITION",
          applicationId: app2.id,
          newStatus: "APPROVED",
        },
      }
    );
    assert.equal((await putCertificates(postRejectApproveReq)).status, 409);

    // 9. Cross-institution isolation on applications, numbering, and audit logs
    const crossAppTransitionReq = await makeSignedAdminRequest(
      beta.session,
      "http://localhost:3000/api/admin/certificates",
      {
        method: "PUT",
        body: {
          type: "APPLICATION_TRANSITION",
          applicationId: app2.id,
          newStatus: "CANCELLED",
          reason: "Cross tenant attempt",
        },
      }
    );
    assert.equal((await putCertificates(crossAppTransitionReq)).status, 404);

    const crossStudentAppReq = await makeSignedAdminRequest(
      beta.session,
      "http://localhost:3000/api/admin/certificates",
      {
        method: "POST",
        body: {
          type: "APPLICATION",
          templateId: bonafideTemplate.id,
          studentId: alpha.student.id,
          purpose: "Cross tenant application attempt",
        },
      }
    );
    assert.equal((await postCertificates(crossStudentAppReq)).status, 404);

    const betaGetReq = await makeSignedAdminRequest(
      beta.session,
      "http://localhost:3000/api/admin/certificates"
    );
    const betaGetJson = await (await getCertificates(betaGetReq)).json();
    assert.equal(betaGetJson.data.templates.length, 0);
    assert.equal(betaGetJson.data.numberConfigs.length, 0);
    assert.equal(betaGetJson.data.issued.length, 0);
    assert.equal(betaGetJson.data.applications.length, 0);

    // Verify Alpha audit trail recorded real DB audit logs
    const alphaFinalGetReq = await makeSignedAdminRequest(
      alpha.session,
      "http://localhost:3000/api/admin/certificates"
    );
    const alphaFinalJson = await (await getCertificates(alphaFinalGetReq)).json();
    assert.ok(alphaFinalJson.data.numberConfigs.length >= 1);
    assert.ok(alphaFinalJson.data.auditLogs.length >= 6);
    assert.equal(normalizeApplicationStatusKey("Additional Info Required"), "DOCUMENTS_REQUIRED");
  } finally {
    await alpha.cleanup();
    await beta.cleanup();
  }
});
