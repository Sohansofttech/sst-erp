import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { NextRequest } from "next/server";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

const REPO_ROOT = process.cwd();
const PG_PORT = 55453;

function extractSqlStatements(): string[] {
  const schemaPath = path.join(REPO_ROOT, "prisma", "schema.prisma");
  const prismaCli = path.join(REPO_ROOT, "node_modules", "prisma", "build", "index.js");
  const rawSql = execFileSync(
    process.execPath,
    [prismaCli, "migrate", "diff", "--from-empty", "--to-schema", schemaPath, "--script"],
    {
      cwd: REPO_ROOT,
      encoding: "utf8",
      env: {
        ...process.env,
        DATABASE_URL: process.env.DATABASE_URL || `postgresql://postgres:postgres@127.0.0.1:${PG_PORT}/postgres`,
        DIRECT_MIGRATION_URL:
          process.env.DIRECT_MIGRATION_URL || `postgresql://postgres:postgres@127.0.0.1:${PG_PORT}/postgres`,
      },
    }
  );
  return rawSql
    .replace(/^\uFEFF/, "")
    .split(/;\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

test("Admission document verification workflow: UI safeguards, individual verify/reject, upload preview/download, Mark All Verified, idempotency, tenant isolation, and reload persistence", async () => {
  const pageSrc = fs.readFileSync(
    path.join(REPO_ROOT, "app", "admin", "admissions", "page.tsx"),
    "utf8"
  );
  assert.match(pageSrc, /Confirm Document Verification/);
  assert.match(pageSrc, /Confirm Mark All Verified/);
  assert.doesNotMatch(pageSrc, /app\.documents\.map\(\(d\) => \(\{ \.\.\.d, isSubmitted: true \}\)\)/);

  const pg = new PGlite();
  const stmts = extractSqlStatements();
  for (const stmt of stmts) {
    try {
      await pg.exec(stmt + ";");
    } catch (e: any) {
      if (e?.code === "42804" || String(e?.message).includes("cannot be implemented")) continue;
      throw e;
    }
  }

  const pgServer = new PGLiteSocketServer({
    db: pg,
    host: "127.0.0.1",
    port: PG_PORT,
    idleTimeout: 0,
    maxConnections: 10,
  });
  await pgServer.start();

  process.env.DATABASE_URL = `postgresql://postgres:postgres@127.0.0.1:${PG_PORT}/postgres?sslmode=disable`;
  process.env.JWT_SECRET = "regression_jwt_secret_must_be_at_least_32_characters_long";
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.SUPABASE_URL;

  const db = (await import("../lib/db")).default;
  const { signToken, computePasswordSignature } = await import("../lib/auth/jwt");
  const {
    createAdmissionApplication,
    createCourse,
    getAdmissions,
  } = await import("../lib/services/institution-admin.service");
  const { LOCAL_UPLOAD_ROOT } = await import("../lib/services/portal-file-storage");
  const {
    GET: getDocRoute,
    POST: postDocRoute,
    PUT: putDocRoute,
  } = await import("../app/api/admin/admissions/documents/route");
  const {
    buildAdmissionDocsSettingKey,
    getStoredAdmissionDocumentsMap,
    getStoredApplicationDocuments,
    syncApplicationChecklistFromSubmission,
  } = await import("../lib/services/admission-documents.service");

  const instA = crypto.randomUUID();
  const instB = crypto.randomUUID();
  const adminAId = crypto.randomUUID();
  const adminBId = crypto.randomUUID();
  const accountantAId = crypto.randomUUID();
  const ayA = crypto.randomUUID();

  try {
    const pwdHashA = "$2b$10$regressiontestfakehashvalue1234567890123456789012A";
    const pwdHashB = "$2b$10$regressiontestfakehashvalue1234567890123456789012B";

    await pg.query(
      `INSERT INTO "institutions" ("id", "name", "slug", "code", "type", "status", "isActive", "updatedAt")
       VALUES ($1::uuid, 'Inst A', 'insta-doc', 'INSTA_DOC', 'COLLEGE', 'ACTIVE', true, NOW()),
              ($2::uuid, 'Inst B', 'instb-doc', 'INSTB_DOC', 'COLLEGE', 'ACTIVE', true, NOW())`,
      [instA, instB]
    );
    await pg.query(
      `INSERT INTO "Institution" ("id", "code", "name", "slug", "type", "status", "onboardingStage", "provisioningStatus", "updatedAt")
       VALUES ($1::uuid, 'INSTA_DOC', 'Inst A', 'insta-doc', 'COLLEGE', 'ACTIVE', 'COMPLETED', 'ACTIVATED', NOW()),
              ($2::uuid, 'INSTB_DOC', 'Inst B', 'instb-doc', 'COLLEGE', 'ACTIVE', 'COMPLETED', 'ACTIVATED', NOW())`,
      [instA, instB]
    );
    const planId = crypto.randomUUID();
    await pg.query(
      `INSERT INTO "SubscriptionPlan" ("id", "code", "name", "billingCycle", "price", "currency", "isActive", "updatedAt")
       VALUES ($1::uuid, 'DOC_ENT', 'Enterprise', 'MONTHLY', 9999, 'INR', true, NOW())`,
      [planId]
    );
    await pg.query(
      `INSERT INTO "InstitutionSubscription" ("id", "institutionId", "planId", "status", "startsAt", "endsAt", "updatedAt")
       VALUES ($1::uuid, $2::uuid, $3::uuid, 'ACTIVE', NOW() - INTERVAL '1 day', NOW() + INTERVAL '30 days', NOW()),
              ($4::uuid, $5::uuid, $3::uuid, 'ACTIVE', NOW() - INTERVAL '1 day', NOW() + INTERVAL '30 days', NOW())`,
      [crypto.randomUUID(), instA, planId, crypto.randomUUID(), instB]
    );
    await pg.query(
      `INSERT INTO "User" ("id", "name", "email", "status", "platformRole", "updatedAt")
       VALUES ($1::uuid, 'Priya Verifier', 'docadmin@insta.test', 'ACTIVE', 'NONE', NOW()),
              ($2::uuid, 'Other Admin', 'docadmin@instb.test', 'ACTIVE', 'NONE', NOW()),
              ($3::uuid, 'Rohan Accountant', 'acct@insta.test', 'ACTIVE', 'NONE', NOW())`,
      [adminAId, adminBId, accountantAId]
    );
    await pg.query(
      `INSERT INTO "users" ("id", "name", "fullName", "institutionId", "email", "passwordHash", "role", "status", "isActive", "updatedAt")
       VALUES ($1::uuid, 'Priya Verifier', 'Priya Verifier', $2::uuid, 'docadmin@insta.test', $3, 'INSTITUTION_ADMIN', 'ACTIVE', true, NOW()),
              ($4::uuid, 'Other Admin', 'Other Admin', $5::uuid, 'docadmin@instb.test', $6, 'INSTITUTION_ADMIN', 'ACTIVE', true, NOW()),
              ($7::uuid, 'Rohan Accountant', 'Rohan Accountant', $2::uuid, 'acct@insta.test', $3, 'ACCOUNTANT', 'ACTIVE', true, NOW())`,
      [adminAId, instA, pwdHashA, adminBId, instB, pwdHashB, accountantAId]
    );

    const roleAdminA = crypto.randomUUID();
    const roleAdminB = crypto.randomUUID();
    const roleAcctA = crypto.randomUUID();
    await pg.query(
      `INSERT INTO "Role" ("id", "institutionId", "name", "code", "isSystem", "updatedAt")
       VALUES ($1::uuid, $2::uuid, 'Institution Admin', 'INSTITUTION_ADMIN', true, NOW()),
              ($3::uuid, $4::uuid, 'Institution Admin', 'INSTITUTION_ADMIN', true, NOW()),
              ($5::uuid, $2::uuid, 'Accountant', 'ACCOUNTANT', true, NOW())`,
      [roleAdminA, instA, roleAdminB, instB, roleAcctA]
    );

    const memAdminA = crypto.randomUUID();
    const memAdminB = crypto.randomUUID();
    const memAcctA = crypto.randomUUID();
    await pg.query(
      `INSERT INTO "InstitutionMembership" ("id", "userId", "institutionId", "status", "joinedAt", "updatedAt")
       VALUES ($1::uuid, $2::uuid, $3::uuid, 'ACTIVE', NOW(), NOW()),
              ($4::uuid, $5::uuid, $6::uuid, 'ACTIVE', NOW(), NOW()),
              ($7::uuid, $8::uuid, $3::uuid, 'ACTIVE', NOW(), NOW())`,
      [memAdminA, adminAId, instA, memAdminB, adminBId, instB, memAcctA, accountantAId]
    );
    await pg.query(
      `INSERT INTO "MembershipRole" ("membershipId", "roleId", "institutionId")
       VALUES ($1::uuid, $2::uuid, $3::uuid),
              ($4::uuid, $5::uuid, $6::uuid),
              ($7::uuid, $8::uuid, $3::uuid)`,
      [memAdminA, roleAdminA, instA, memAdminB, roleAdminB, instB, memAcctA, roleAcctA]
    );
    await pg.query(
      `INSERT INTO "academic_years" ("id", "institutionId", "name", "startDate", "endDate", "isCurrent", "updatedAt")
       VALUES ($1::uuid, $2::uuid, '2026-27', '2026-06-01', '2027-05-31', true, NOW())`,
      [ayA, instA]
    );

    const courseA = await createCourse(instA, {
      code: "BSC-CS",
      name: "B.Sc Computer Science",
      durationYears: 3,
      totalSemesters: 6,
    });

    const partialApp = await createAdmissionApplication(instA, {
      applicantName: "Aarav Candidate",
      email: "aarav.doc@test.local",
      phone: "9988776655",
      courseId: courseA.id,
      academicYearId: ayA,
      documents: [
        { documentName: "10th Grade Marksheet", isSubmitted: true },
        { documentName: "12th Grade Marksheet", isSubmitted: true },
        { documentName: "Transfer Certificate (TC)", isSubmitted: false },
        { documentName: "Aadhaar Card / ID Proof", isSubmitted: true },
      ],
    });

    const emptyApp = await createAdmissionApplication(instA, {
      applicantName: "Empty Docs Applicant",
      email: "empty.doc@test.local",
      phone: "9988776600",
      courseId: courseA.id,
      academicYearId: ayA,
      documents: [
        { documentName: "10th Grade Marksheet", isSubmitted: false },
        { documentName: "12th Grade Marksheet", isSubmitted: false },
        { documentName: "Transfer Certificate (TC)", isSubmitted: false },
        { documentName: "Aadhaar Card / ID Proof", isSubmitted: false },
      ],
    });

    const adminAToken = await signToken({
      userId: adminAId,
      email: "docadmin@insta.test",
      role: "INSTITUTION_ADMIN",
      institutionId: instA,
      institutionName: "Inst A",
      fullName: "Priya Verifier",
      passwordSig: computePasswordSignature(pwdHashA),
    });
    const adminBToken = await signToken({
      userId: adminBId,
      email: "docadmin@instb.test",
      role: "INSTITUTION_ADMIN",
      institutionId: instB,
      institutionName: "Inst B",
      fullName: "Other Admin",
      passwordSig: computePasswordSignature(pwdHashB),
    });
    const accountantAToken = await signToken({
      userId: accountantAId,
      email: "acct@insta.test",
      role: "ACCOUNTANT",
      institutionId: instA,
      institutionName: "Inst A",
      fullName: "Rohan Accountant",
      passwordSig: computePasswordSignature(pwdHashA),
    });

    const makeAuthHeaders = (token: string, json = true) => ({
      ...(json ? { "content-type": "application/json" } : {}),
      cookie: `erp_session=${token}`,
    });

    // 1. Upload real PDF into 10th Grade Marksheet & verify secure preview + download (no raw fileKey leaked)
    const uploadFd = new FormData();
    uploadFd.append("applicationId", partialApp.id);
    uploadFd.append("docId", "10th-grade-marksheet");
    uploadFd.append("documentName", "10th Grade Marksheet");
    uploadFd.append("file", new File([Buffer.from("%PDF-1.4\n10th-marksheet-test\n")], "10th-marksheet.pdf", { type: "application/pdf" }));

    const uploadRes = await postDocRoute(
      new NextRequest("http://localhost:3000/api/admin/admissions/documents", {
        method: "POST",
        headers: makeAuthHeaders(adminAToken, false),
        body: uploadFd,
      })
    );
    assert.equal(uploadRes.status, 201);
    const uploadJson = await uploadRes.json();
    assert.equal(uploadJson.success, true);
    assert.equal(uploadJson.data.document.hasFile, true);
    assert.equal(uploadJson.data.document.fileName, "10th-marksheet.pdf");
    assert.equal((uploadJson.data.document as any).fileKey, undefined, "Raw storage key must never leak to client");

    const previewRes = await getDocRoute(
      new NextRequest(
        `http://localhost:3000/api/admin/admissions/documents?applicationId=${partialApp.id}&docId=10th-grade-marksheet&mode=preview`,
        { headers: makeAuthHeaders(adminAToken, false) }
      )
    );
    assert.equal(previewRes.status, 200);
    assert.equal(previewRes.headers.get("content-type"), "application/pdf");
    assert.match(previewRes.headers.get("content-disposition") || "", /^inline;/);
    const previewText = Buffer.from(await previewRes.arrayBuffer()).toString("utf8");
    assert.match(previewText, /10th-marksheet-test/);

    const downloadRes = await getDocRoute(
      new NextRequest(
        `http://localhost:3000/api/admin/admissions/documents?applicationId=${partialApp.id}&docId=10th-grade-marksheet&mode=download`,
        { headers: makeAuthHeaders(adminAToken, false) }
      )
    );
    assert.equal(downloadRes.status, 200);
    assert.match(downloadRes.headers.get("content-disposition") || "", /^attachment;/);

    // 2. Reject missing document verification & blank rejection reason
    const missingVerifyRes = await putDocRoute(
      new NextRequest("http://localhost:3000/api/admin/admissions/documents", {
        method: "PUT",
        headers: makeAuthHeaders(adminAToken),
        body: JSON.stringify({
          applicationId: partialApp.id,
          action: "VERIFY_DOCUMENT",
          docId: "transfer-certificate-tc",
          status: "VERIFIED",
        }),
      })
    );
    assert.equal(missingVerifyRes.status, 400);

    const blankRejectRes = await putDocRoute(
      new NextRequest("http://localhost:3000/api/admin/admissions/documents", {
        method: "PUT",
        headers: makeAuthHeaders(adminAToken),
        body: JSON.stringify({
          applicationId: partialApp.id,
          action: "VERIFY_DOCUMENT",
          docId: "12th-grade-marksheet",
          status: "REJECTED",
          rejectionReason: "   ",
        }),
      })
    );
    assert.equal(blankRejectRes.status, 400);

    // 3. Individual VERIFIED + REJECTED with reason
    const singleVerifyRes = await putDocRoute(
      new NextRequest("http://localhost:3000/api/admin/admissions/documents", {
        method: "PUT",
        headers: makeAuthHeaders(adminAToken),
        body: JSON.stringify({
          applicationId: partialApp.id,
          action: "VERIFY_DOCUMENT",
          docId: "10th-grade-marksheet",
          status: "VERIFIED",
        }),
      })
    );
    assert.equal(singleVerifyRes.status, 200);
    const singleVerifyJson = await singleVerifyRes.json();
    assert.equal(singleVerifyJson.data.documentStatus, "PARTIALLY_VERIFIED");
    assert.equal(singleVerifyJson.data.document.verificationStatus, "VERIFIED");
    assert.equal(singleVerifyJson.data.document.verifiedByName, "Priya Verifier");
    assert.ok(singleVerifyJson.data.document.verifiedAt);

    const singleRejectRes = await putDocRoute(
      new NextRequest("http://localhost:3000/api/admin/admissions/documents", {
        method: "PUT",
        headers: makeAuthHeaders(adminAToken),
        body: JSON.stringify({
          applicationId: partialApp.id,
          action: "VERIFY_DOCUMENT",
          docId: "12th-grade-marksheet",
          status: "REJECTED",
          rejectionReason: "Scan is blurry around roll number",
        }),
      })
    );
    assert.equal(singleRejectRes.status, 200);
    const singleRejectJson = await singleRejectRes.json();
    assert.equal(singleRejectJson.data.documentStatus, "REJECTED");
    assert.equal(singleRejectJson.data.document.verificationStatus, "REJECTED");
    assert.equal(singleRejectJson.data.document.rejectionReason, "Scan is blurry around roll number");

    // 4. MARK_ALL_VERIFIED on all-missing app fails 400
    const markEmptyRes = await putDocRoute(
      new NextRequest("http://localhost:3000/api/admin/admissions/documents", {
        method: "PUT",
        headers: makeAuthHeaders(adminAToken),
        body: JSON.stringify({
          applicationId: emptyApp.id,
          action: "MARK_ALL_VERIFIED",
        }),
      })
    );
    assert.equal(markEmptyRes.status, 400);

    // 5. MARK_ALL_VERIFIED on partialApp verifies submitted docs ONLY & leaves TC missing
    const markPartialRes = await putDocRoute(
      new NextRequest("http://localhost:3000/api/admin/admissions/documents", {
        method: "PUT",
        headers: makeAuthHeaders(adminAToken),
        body: JSON.stringify({
          applicationId: partialApp.id,
          action: "MARK_ALL_VERIFIED",
        }),
      })
    );
    assert.equal(markPartialRes.status, 200);
    const markPartialJson = await markPartialRes.json();
    assert.equal(markPartialJson.data.documentStatus, "PARTIALLY_VERIFIED");
    assert.equal(markPartialJson.data.verifiedCount, 2, "Only 12th and Aadhaar should transition to VERIFIED");
    assert.equal(markPartialJson.data.skippedMissingCount, 1);

    const tcDocAfterPartial = markPartialJson.data.documents.find((d: any) => d.id === "transfer-certificate-tc");
    assert.equal(tcDocAfterPartial.isSubmitted, false);
    assert.equal(tcDocAfterPartial.verificationStatus, "PENDING");
    assert.equal(tcDocAfterPartial.verifiedAt, undefined);

    const tenthVerifiedAt = markPartialJson.data.documents.find((d: any) => d.id === "10th-grade-marksheet")?.verifiedAt;
    assert.equal(tenthVerifiedAt, singleVerifyJson.data.document.verifiedAt, "Already-verified timestamp must be preserved");

    const auditBeforeIdempotent = await db.auditLog.count({
      where: { institutionId: instA, entityId: partialApp.id, action: "ADMISSION_DOCS_VERIFIED" },
    });

    // 6. Repeated MARK_ALL_VERIFIED is idempotent (no duplicate audit log or timestamp churn)
    const markRepeatRes = await putDocRoute(
      new NextRequest("http://localhost:3000/api/admin/admissions/documents", {
        method: "PUT",
        headers: makeAuthHeaders(adminAToken),
        body: JSON.stringify({
          applicationId: partialApp.id,
          action: "MARK_ALL_VERIFIED",
        }),
      })
    );
    assert.equal(markRepeatRes.status, 200);
    const markRepeatJson = await markRepeatRes.json();
    assert.equal(markRepeatJson.data.idempotent, true);
    assert.equal(markRepeatJson.data.verifiedCount, 0);

    const auditAfterIdempotent = await db.auditLog.count({
      where: { institutionId: instA, entityId: partialApp.id, action: "ADMISSION_DOCS_VERIFIED" },
    });
    assert.equal(auditAfterIdempotent, auditBeforeIdempotent);

    // 7. Upload remaining missing TC document & verify all -> VERIFIED
    const tcFd = new FormData();
    tcFd.append("applicationId", partialApp.id);
    tcFd.append("docId", "transfer-certificate-tc");
    tcFd.append("documentName", "Transfer Certificate (TC)");
    tcFd.append("file", new File([Buffer.from("PNG_TC_BYTES")], "tc.png", { type: "image/png" }));
    const tcUploadRes = await postDocRoute(
      new NextRequest("http://localhost:3000/api/admin/admissions/documents", {
        method: "POST",
        headers: makeAuthHeaders(adminAToken, false),
        body: tcFd,
      })
    );
    assert.equal(tcUploadRes.status, 201);

    const markAllFullRes = await putDocRoute(
      new NextRequest("http://localhost:3000/api/admin/admissions/documents", {
        method: "PUT",
        headers: makeAuthHeaders(adminAToken),
        body: JSON.stringify({
          applicationId: partialApp.id,
          action: "MARK_ALL_VERIFIED",
        }),
      })
    );
    assert.equal(markAllFullRes.status, 200);
    const markAllFullJson = await markAllFullRes.json();
    assert.equal(markAllFullJson.data.documentStatus, "VERIFIED");

    // 8. Reload persistence check via getAdmissions
    const reloaded = await getAdmissions(instA);
    const persistedPartial = reloaded.find((a: any) => a.id === partialApp.id) as any;
    assert.ok(persistedPartial);
    assert.equal(persistedPartial.documentStatus, "VERIFIED");
    assert.equal(persistedPartial.documents.length, 4);
    assert.ok(persistedPartial.documents.every((d: any) => d.isSubmitted && d.verificationStatus === "VERIFIED"));
    assert.equal(persistedPartial.documents.find((d: any) => d.id === "10th-grade-marksheet").hasFile, true);
    assert.equal(persistedPartial.documents.find((d: any) => d.id === "transfer-certificate-tc").hasFile, true);

    const legacyColumnCheck = await db.$queryRaw<Array<{ present: boolean }>>`
      SELECT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'admission_applications'
          AND column_name = 'documentsJson'
      ) AS present
    `;
    assert.equal(legacyColumnCheck[0]?.present, false, "fresh Prisma schema has no legacy documentsJson column");

    // Confirm the legacy read/write fallback remains compatible when an older
    // schema has the column. The ALTER and fixture are limited to this PGlite DB.
    await pg.exec(`ALTER TABLE public.admission_applications ADD COLUMN "documentsJson" TEXT`);
    const legacyPayload = [
      {
        id: "legacy-transcript",
        documentName: "Legacy Transcript",
        isSubmitted: true,
        verificationStatus: "VERIFIED",
        fileKey: "legacy/legacy-transcript.pdf",
      },
    ];
    await db.$executeRaw`
      UPDATE public.admission_applications
      SET "documentsJson" = ${JSON.stringify(legacyPayload)}
      WHERE id = ${partialApp.id} AND "institutionId" = ${instA}
    `;
    await db.platformSetting.deleteMany({
      where: { key: buildAdmissionDocsSettingKey(instA, partialApp.id) },
    });
    const legacyRead = await getStoredApplicationDocuments(instA, partialApp.id);
    assert.equal(legacyRead[0]?.id, "legacy-transcript", "legacy payload remains readable when the old column exists");
    const legacyMap = await getStoredAdmissionDocumentsMap(instA);
    assert.equal(legacyMap.get(partialApp.id)?.[0]?.id, "legacy-transcript", "admission list fallback reads legacy payloads");

    await syncApplicationChecklistFromSubmission(instA, partialApp.id, [
      { id: "legacy-transcript", documentName: "Legacy Transcript", isSubmitted: true },
    ]);
    const legacyWrite = await db.$queryRaw<Array<{ documentsJson: string }>>`
      SELECT "documentsJson" FROM public.admission_applications
      WHERE id = ${partialApp.id} AND "institutionId" = ${instA}
    `;
    assert.equal(
      JSON.parse(legacyWrite[0].documentsJson)[0]?.id,
      "legacy-transcript",
      "legacy compatibility write preserves document metadata"
    );

    // 9. Cross-institution isolation & RBAC enforcement
    const crossTenantGet = await getDocRoute(
      new NextRequest(
        `http://localhost:3000/api/admin/admissions/documents?applicationId=${partialApp.id}`,
        { headers: makeAuthHeaders(adminBToken, false) }
      )
    );
    assert.equal(crossTenantGet.status, 404);

    const crossTenantPut = await putDocRoute(
      new NextRequest("http://localhost:3000/api/admin/admissions/documents", {
        method: "PUT",
        headers: makeAuthHeaders(adminBToken),
        body: JSON.stringify({
          applicationId: partialApp.id,
          action: "MARK_ALL_VERIFIED",
        }),
      })
    );
    assert.equal(crossTenantPut.status, 404);

    const unauthorizedPut = await putDocRoute(
      new NextRequest("http://localhost:3000/api/admin/admissions/documents", {
        method: "PUT",
        headers: makeAuthHeaders(accountantAToken),
        body: JSON.stringify({
          applicationId: partialApp.id,
          action: "MARK_ALL_VERIFIED",
        }),
      })
    );
    assert.equal(unauthorizedPut.status, 403);
  } finally {
    await db.$disconnect().catch(() => {});
    await pgServer.stop().catch(() => {});
    await pg.close().catch(() => {});
    const uploadedInstDir = path.join(LOCAL_UPLOAD_ROOT, instA);
    fs.rmSync(uploadedInstDir, { recursive: true, force: true });
  }
});
