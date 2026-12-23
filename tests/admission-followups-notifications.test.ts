import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

const REPO_ROOT = process.cwd();
const PG_PORT = 55455;

function extractSqlStatements(): string[] {
  const schemaPath = path.join(REPO_ROOT, "prisma", "schema.prisma");
  const prismaCli = path.join(REPO_ROOT, "node_modules", "prisma", "build", "index.js");
  const { execFileSync } = require("node:child_process") as typeof import("node:child_process");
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

test("Admission follow-up notification routing points admins and admissions officers to followups tab", () => {
  const routeSrc = fs.readFileSync(
    path.join(REPO_ROOT, "app", "api", "shared", "notifications", "route.ts"),
    "utf8"
  );
  const serviceSrc = fs.readFileSync(
    path.join(REPO_ROOT, "lib", "services", "admission-followups.service.ts"),
    "utf8"
  );
  assert.match(routeSrc, /ADMISSION_FOLLOWUP/);
  assert.match(routeSrc, /\/admin\/admissions\?tab=followups/);
  assert.match(serviceSrc, /suppressExternalEmail:\s*true/);
});

test("Admission follow-ups API & service support create, overdue/due-today/upcoming classification, completion chaining, dedupe, PII redaction, and isolation", async () => {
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

  const db = (await import("../lib/db")).default;
  const { signToken, computePasswordSignature } = await import("../lib/auth/jwt");
  const { createAdmissionApplication, createCourse } = await import(
    "../lib/services/institution-admin.service"
  );
  const {
    GET: getFollowUpsRoute,
    POST: postFollowUpsRoute,
    PUT: putFollowUpsRoute,
  } = await import("../app/api/admin/admissions/followups/route");
  const { GET: getSharedNotifications } = await import("../app/api/shared/notifications/route");

  const instA = crypto.randomUUID();
  const instB = crypto.randomUUID();
  const adminAId = crypto.randomUUID();
  const officerAId = crypto.randomUUID();
  const acctAId = crypto.randomUUID();
  const adminBId = crypto.randomUUID();
  const ayA = crypto.randomUUID();

  try {
    const hashA = "$2b$10$regressiontestfakehashvalue1234567890123456789012A";
    const hashB = "$2b$10$regressiontestfakehashvalue1234567890123456789012B";

    await pg.query(
      `INSERT INTO "institutions" ("id", "name", "slug", "code", "type", "status", "isActive", "updatedAt")
       VALUES ($1::uuid, 'FollowUp Inst A', 'followup-a', 'FIA', 'COLLEGE', 'ACTIVE', true, NOW()),
              ($2::uuid, 'FollowUp Inst B', 'followup-b', 'FIB', 'COLLEGE', 'ACTIVE', true, NOW())`,
      [instA, instB]
    );
    await pg.query(
      `INSERT INTO "Institution" ("id", "name", "code", "slug", "type", "status", "onboardingStage", "provisioningStatus", "updatedAt")
       VALUES ($1::uuid, 'FollowUp Inst A', 'FIA', 'followup-a', 'COLLEGE', 'ACTIVE', 'COMPLETED', 'ACTIVATED', NOW()),
              ($2::uuid, 'FollowUp Inst B', 'FIB', 'followup-b', 'COLLEGE', 'ACTIVE', 'COMPLETED', 'ACTIVATED', NOW())`,
      [instA, instB]
    );

    const planId = crypto.randomUUID();
    await pg.query(
      `INSERT INTO "SubscriptionPlan" ("id", "code", "name", "billingCycle", "price", "currency", "isActive", "updatedAt")
       VALUES ($1::uuid, 'BUG5_ENT', 'Enterprise', 'MONTHLY', 9999, 'INR', true, NOW())`,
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
       VALUES ($1::uuid, 'Admin A', 'fua@test.local', 'ACTIVE', 'NONE', NOW()),
              ($2::uuid, 'Admissions Officer A', 'offa@test.local', 'ACTIVE', 'NONE', NOW()),
              ($3::uuid, 'Accountant A', 'acca@test.local', 'ACTIVE', 'NONE', NOW()),
              ($4::uuid, 'Admin B', 'fub@test.local', 'ACTIVE', 'NONE', NOW())`,
      [adminAId, officerAId, acctAId, adminBId]
    );
    await pg.query(
      `INSERT INTO "users" ("id", "name", "fullName", "email", "institutionId", "role", "status", "isActive", "passwordHash", "updatedAt")
       VALUES ($1::uuid, 'Admin A', 'Admin A', 'fua@test.local', $2::uuid, 'INSTITUTION_ADMIN', 'ACTIVE', true, $3, NOW()),
              ($4::uuid, 'Admissions Officer A', 'Admissions Officer A', 'offa@test.local', $2::uuid, 'ADMISSIONS_OFFICER', 'ACTIVE', true, $3, NOW()),
              ($5::uuid, 'Accountant A', 'Accountant A', 'acca@test.local', $2::uuid, 'ACCOUNTANT', 'ACTIVE', true, $3, NOW()),
              ($6::uuid, 'Admin B', 'Admin B', 'fub@test.local', $7::uuid, 'INSTITUTION_ADMIN', 'ACTIVE', true, $8, NOW())`,
      [adminAId, instA, hashA, officerAId, acctAId, adminBId, instB, hashB]
    );

    const rAdminA = crypto.randomUUID();
    const rOffA = crypto.randomUUID();
    const rAcctA = crypto.randomUUID();
    const rAdminB = crypto.randomUUID();
    const mAdminA = crypto.randomUUID();
    const mOffA = crypto.randomUUID();
    const mAcctA = crypto.randomUUID();
    const mAdminB = crypto.randomUUID();
    await pg.query(
      `INSERT INTO "Role" ("id", "institutionId", "name", "code", "isSystem", "updatedAt")
       VALUES ($1::uuid, $2::uuid, 'Institution Admin', 'INSTITUTION_ADMIN', true, NOW()),
              ($3::uuid, $2::uuid, 'Admissions Officer', 'ADMISSIONS_OFFICER', true, NOW()),
              ($4::uuid, $2::uuid, 'Accountant', 'ACCOUNTANT', true, NOW()),
              ($5::uuid, $6::uuid, 'Institution Admin', 'INSTITUTION_ADMIN', true, NOW())`,
      [rAdminA, instA, rOffA, rAcctA, rAdminB, instB]
    );
    await pg.query(
      `INSERT INTO "InstitutionMembership" ("id", "userId", "institutionId", "status", "joinedAt", "updatedAt")
       VALUES ($1::uuid, $2::uuid, $3::uuid, 'ACTIVE', NOW(), NOW()),
              ($4::uuid, $5::uuid, $3::uuid, 'ACTIVE', NOW(), NOW()),
              ($6::uuid, $7::uuid, $3::uuid, 'ACTIVE', NOW(), NOW()),
              ($8::uuid, $9::uuid, $10::uuid, 'ACTIVE', NOW(), NOW())`,
      [mAdminA, adminAId, instA, mOffA, officerAId, mAcctA, acctAId, mAdminB, adminBId, instB]
    );
    await pg.query(
      `INSERT INTO "MembershipRole" ("membershipId", "roleId", "institutionId")
       VALUES ($1::uuid, $2::uuid, $3::uuid),
              ($4::uuid, $5::uuid, $3::uuid),
              ($6::uuid, $7::uuid, $3::uuid),
              ($8::uuid, $9::uuid, $10::uuid)`,
      [mAdminA, rAdminA, instA, mOffA, rOffA, mAcctA, rAcctA, mAdminB, rAdminB, instB]
    );
    await pg.query(
      `INSERT INTO "academic_years" ("id", "institutionId", "name", "startDate", "endDate", "isCurrent", "updatedAt")
       VALUES ($1::uuid, $2::uuid, '2026-27', '2026-06-01', '2027-05-31', true, NOW())`,
      [ayA, instA]
    );

    const divCollege = crypto.randomUUID();
    const divSchool = crypto.randomUUID();
    await pg.query(
      `INSERT INTO "institution_divisions" ("id", "institutionId", "code", "name", "slug", "type", "status", "isDefault", "updatedAt")
       VALUES ($1::uuid, $3::uuid, 'COL', 'College Div', 'col', 'COLLEGE', 'ACTIVE', true, NOW()),
              ($2::uuid, $3::uuid, 'SCH', 'School Div', 'sch', 'SCHOOL', 'ACTIVE', false, NOW())`,
      [divCollege, divSchool, instA]
    );

    const colCourse = await createCourse(instA, {
      code: "BSC-M",
      name: "B.Sc Mathematics",
      durationYears: 3,
      totalSemesters: 6,
      divisionId: divCollege,
    });
    const schCourse = await createCourse(instA, {
      code: "SCH-K10",
      name: "School K-10",
      durationYears: 10,
      totalSemesters: 10,
      divisionId: divSchool,
    });

    const colApp = await createAdmissionApplication(instA, {
      applicantName: "Sanya MissingDocs",
      email: "private.sanya@personal.test",
      phone: "+91 9812345678",
      courseId: colCourse.id,
      academicYearId: ayA,
      divisionId: divCollege,
      divisionType: "COLLEGE",
      documents: [
        { documentName: "10th Grade Marksheet", isSubmitted: true },
        { documentName: "Transfer Certificate (TC)", isSubmitted: false },
      ],
    });
    const schApp = await createAdmissionApplication(instA, {
      applicantName: "Arjun SchoolApp",
      email: "private.arjun@personal.test",
      phone: "+91 9899887766",
      courseId: schCourse.id,
      academicYearId: ayA,
      divisionId: divSchool,
      divisionType: "SCHOOL",
      documents: [{ documentName: "Birth Certificate", isSubmitted: false }],
    });

    const tokenAdminA = await signToken({
      userId: adminAId,
      email: "fua@test.local",
      institutionId: instA,
      institutionName: "FollowUp Inst A",
      role: "INSTITUTION_ADMIN",
      fullName: "Admin A",
      passwordSig: computePasswordSignature(hashA),
    });
    const tokenOffA = await signToken({
      userId: officerAId,
      email: "offa@test.local",
      institutionId: instA,
      institutionName: "FollowUp Inst A",
      role: "ADMISSIONS_OFFICER",
      fullName: "Admissions Officer A",
      passwordSig: computePasswordSignature(hashA),
    });
    const tokenAcctA = await signToken({
      userId: acctAId,
      email: "acca@test.local",
      institutionId: instA,
      institutionName: "FollowUp Inst A",
      role: "ACCOUNTANT",
      fullName: "Accountant A",
      passwordSig: computePasswordSignature(hashA),
    });
    const tokenAdminB = await signToken({
      userId: adminBId,
      email: "fub@test.local",
      institutionId: instB,
      institutionName: "FollowUp Inst B",
      role: "INSTITUTION_ADMIN",
      fullName: "Admin B",
      passwordSig: computePasswordSignature(hashB),
    });

    const makeReq = (
      url: string,
      method: "GET" | "POST" | "PUT",
      token = tokenAdminA,
      body?: unknown,
      divisionId?: string
    ) => {
      const headers: Record<string, string> = {
        cookie: divisionId
          ? `erp_session=${token}; sst_active_division=${divisionId}`
          : `erp_session=${token}`,
      };
      if (body !== undefined) headers["content-type"] = "application/json";
      if (divisionId) headers["x-division-id"] = divisionId;
      return new NextRequest(url, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    };

    const fixedToday = "2026-12-23";
    const pastDate = "2026-12-20";
    const futureDate = "2026-12-28";

    // 1. Identify applications requiring action (division scoped vs unscoped)
    const initialGet = await getFollowUpsRoute(
      makeReq(`http://localhost:3000/api/admin/admissions/followups?todayDate=${fixedToday}`, "GET", tokenAdminA, undefined, divCollege)
    );
    assert.equal(initialGet.status, 200);
    const initialJson = await initialGet.json();
    assert.equal(initialJson.data.actionRequired.length, 1);
    assert.equal(initialJson.data.actionRequired[0].applicationId, colApp.id);
    assert.deepEqual(initialJson.data.actionRequired[0].missingDocumentNames, ["Transfer Certificate (TC)"]);

    // 2. Schedule overdue, due today, and upcoming follow-ups
    const createOverdue = await postFollowUpsRoute(
      makeReq(
        "http://localhost:3000/api/admin/admissions/followups",
        "POST",
        tokenOffA,
        {
          applicationId: colApp.id,
          followUpDate: pastDate,
          channel: "EMAIL",
          notes: "Call guardian regarding missing TC",
          todayDate: fixedToday,
        },
        divCollege
      )
    );
    assert.equal(createOverdue.status, 201);
    const overdueJson = await createOverdue.json();
    assert.equal(overdueJson.data.dueState, "OVERDUE");
    assert.equal(overdueJson.data.notificationDispatched, true);

    const createDueToday = await postFollowUpsRoute(
      makeReq(
        "http://localhost:3000/api/admin/admissions/followups",
        "POST",
        tokenAdminA,
        {
          applicationId: colApp.id,
          followUpDate: fixedToday,
          channel: "PHONE",
          notes: "Confirm interview slot today",
          todayDate: fixedToday,
        },
        divCollege
      )
    );
    assert.equal(createDueToday.status, 201);
    const dueTodayJson = await createDueToday.json();
    assert.equal(dueTodayJson.data.dueState, "DUE_TODAY");

    const createUpcoming = await postFollowUpsRoute(
      makeReq(
        "http://localhost:3000/api/admin/admissions/followups",
        "POST",
        tokenAdminA,
        {
          applicationId: schApp.id,
          followUpDate: futureDate,
          channel: "SMS",
          notes: "Check birth certificate upload",
          todayDate: fixedToday,
        },
        divSchool
      )
    );
    assert.equal(createUpcoming.status, 201);
    const upcomingJson = await createUpcoming.json();
    assert.equal(upcomingJson.data.dueState, "UPCOMING");

    // 3. Duplicate prevention: triggering reminders on same day skips already-notified follow-ups
    const notifCountBefore = await db.notification.count({ where: { institutionId: instA } });
    const triggerAgain = await postFollowUpsRoute(
      makeReq("http://localhost:3000/api/admin/admissions/followups", "POST", tokenAdminA, {
        action: "TRIGGER_REMINDERS",
        todayDate: fixedToday,
      })
    );
    assert.equal(triggerAgain.status, 200);
    const triggerJson = await triggerAgain.json();
    assert.equal(triggerJson.data.sentCount, 0);
    assert.equal(triggerJson.data.skippedDuplicatesCount, 2);
    const notifCountAfter = await db.notification.count({ where: { institutionId: instA } });
    assert.equal(notifCountAfter, notifCountBefore, "Duplicate notifications must never be created");

    // 4. Verify in-app notifications delivered to Admin A & Officer A, NEVER Accountant A or Admin B, and PII excluded
    const offSharedRes = await getSharedNotifications(
      makeReq("http://localhost:3000/api/shared/notifications", "GET", tokenOffA)
    );
    assert.equal(offSharedRes.status, 200);
    const offSharedJson = await offSharedRes.json();
    const followUpNotifs = (offSharedJson.data || []).filter((n: any) => n.category === "ADMISSION_FOLLOWUP");
    assert.ok(followUpNotifs.length >= 2);
    assert.equal(followUpNotifs[0].actionUrl, "/admin/admissions?tab=followups");
    for (const n of followUpNotifs) {
      assert.equal(String(n.message).includes("private.sanya@personal.test"), false);
      assert.equal(String(n.message).includes("9812345678"), false);
    }

    const acctRecipientsCount = await db.notificationRecipient.count({ where: { userId: acctAId } });
    const adminBRecipientsCount = await db.notificationRecipient.count({ where: { userId: adminBId } });
    assert.equal(acctRecipientsCount, 0, "Non-admissions Accountant must not receive follow-up alerts");
    assert.equal(adminBRecipientsCount, 0, "Other institution admin must not receive follow-up alerts");

    // Zero external email/SMS delivery logs in local test
    const extDeliveryCount = await db.notificationDeliveryLog.count({ where: { institutionId: instA } });
    assert.equal(extDeliveryCount, 0);

    // 5. Complete a follow-up with outcome notes & chained nextFollowUpDate + reload persistence
    const completeRes = await putFollowUpsRoute(
      makeReq(
        "http://localhost:3000/api/admin/admissions/followups",
        "PUT",
        tokenAdminA,
        {
          followUpId: overdueJson.data.id,
          status: "COMPLETED",
          outcomeNotes: "Spoke with parent; TC promised on 2026-12-27",
          nextFollowUpDate: "2026-12-27",
          todayDate: fixedToday,
        },
        divCollege
      )
    );
    assert.equal(completeRes.status, 200);
    const completeJson = await completeRes.json();
    assert.equal(completeJson.data.status, "COMPLETED");
    assert.equal(completeJson.data.nextScheduledFollowUp.followUpDate, "2026-12-27");
    assert.equal(completeJson.data.nextScheduledFollowUp.dueState, "UPCOMING");

    const reloadCol = await getFollowUpsRoute(
      makeReq(`http://localhost:3000/api/admin/admissions/followups?todayDate=${fixedToday}`, "GET", tokenAdminA, undefined, divCollege)
    );
    const reloadColJson = await reloadCol.json();
    assert.equal(reloadColJson.data.summary.completed, 1);
    assert.equal(reloadColJson.data.summary.dueToday, 1);
    assert.equal(reloadColJson.data.summary.upcoming, 1);
    assert.equal(reloadColJson.data.summary.overdue, 0);
    assert.ok(reloadColJson.data.notificationHistory.length >= 2);

    // 6. Enforce RBAC (Accountant 403), cross-division (403), and cross-tenant (404)
    const acctRes = await getFollowUpsRoute(
      makeReq("http://localhost:3000/api/admin/admissions/followups", "GET", tokenAcctA)
    );
    assert.equal(acctRes.status, 403);

    const crossDivCreate = await postFollowUpsRoute(
      makeReq(
        "http://localhost:3000/api/admin/admissions/followups",
        "POST",
        tokenAdminA,
        {
          applicationId: colApp.id,
          followUpDate: futureDate,
          notes: "Cross division test",
        },
        divSchool
      )
    );
    assert.equal(crossDivCreate.status, 403);

    const crossTenantGet = await getFollowUpsRoute(
      makeReq(`http://localhost:3000/api/admin/admissions/followups?applicationId=${colApp.id}`, "GET", tokenAdminB)
    );
    const crossTenantJson = await crossTenantGet.json();
    assert.equal(crossTenantJson.data.followUps.length, 0);

    const crossTenantComplete = await putFollowUpsRoute(
      makeReq("http://localhost:3000/api/admin/admissions/followups", "PUT", tokenAdminB, {
        followUpId: dueTodayJson.data.id,
        status: "COMPLETED",
      })
    );
    assert.equal(crossTenantComplete.status, 404);
  } finally {
    await db.$disconnect().catch(() => {});
    await pgServer.stop().catch(() => {});
    await pg.close().catch(() => {});
  }
});
