import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import bcrypt from "bcryptjs";
import db from "../lib/db";
import { getRolePortalLoginUrl } from "../lib/services/email.service";
import {
  getRoleLandingRoute,
  isAdminPortalRole,
  resolveSafeAdminRedirectTarget,
} from "../lib/security/rbac";
import {
  assertStudentPasswordChanged,
  authorizeStudentOrParentAccess,
} from "../lib/security/authorize";
import { issueStudentCredentials } from "../lib/services/credential-management.service";
import type { SessionUser } from "../types";

async function runTests() {
  const results: Array<{ name: string; passed: boolean; error?: string }> = [];

  async function test(name: string, fn: () => Promise<void> | void) {
    try {
      await fn();
      results.push({ name, passed: true });
      console.log(`  ✔ ${name}`);
    } catch (err: any) {
      results.push({ name, passed: false, error: err?.message || String(err) });
      console.error(`  ✘ ${name}: ${err?.message || err}`);
    }
  }

  console.log("\n=== Student Portal Login, Credentials & RBAC Tests ===\n");

  await test("getRolePortalLoginUrl links STUDENT credentials directly to /login?role=student", () => {
    assert.equal(
      getRolePortalLoginUrl("STUDENT", "aarohan-institute-test", "http://localhost:3000"),
      "http://localhost:3000/login?role=student"
    );
    assert.equal(getRolePortalLoginUrl("STUDENT", undefined, ""), "/login?role=student");
    assert.equal(
      getRolePortalLoginUrl("TEACHER", "aarohan-institute-test", "http://localhost:3000"),
      "http://localhost:3000/campus/aarohan-institute-test/teacher"
    );
    assert.equal(
      getRolePortalLoginUrl("ADMIN", "aarohan-institute-test", "http://localhost:3000"),
      "http://localhost:3000/admin/login"
    );
  });

  await test("Role-based landing routes preserve /student/dashboard and isolate portals", () => {
    assert.equal(getRoleLandingRoute("STUDENT"), "/student/dashboard");
    assert.equal(getRoleLandingRoute("PARENT"), "/parent");
    assert.equal(getRoleLandingRoute("TEACHER"), "/teacher");
    assert.equal(getRoleLandingRoute("ADMIN"), "/admin");
    assert.equal(getRoleLandingRoute("SUPER_ADMIN"), "/super-admin");

    assert.equal(isAdminPortalRole("STUDENT"), false);
    assert.equal(
      resolveSafeAdminRedirectTarget("/admin/approvals", "STUDENT", [], "/student/dashboard"),
      "/student/dashboard"
    );
    const guardSource = fs.readFileSync(
      path.resolve(process.cwd(), "lib/security/portal-page-guard.ts"),
      "utf8"
    );
    assert.equal(guardSource.includes('/login?role=student'), true);
    assert.equal(guardSource.includes('return "/student/dashboard"'), true);
  });

  await test("MustChangePasswordBanner enforces mandatory modal in local and production environments", () => {
    const bannerSource = fs.readFileSync(
      path.resolve(process.cwd(), "components/shared/MustChangePasswordBanner.tsx"),
      "utf8"
    );
    assert.equal(bannerSource.includes('window.location.hostname === "localhost"'), false);
    assert.equal(bannerSource.includes("isMandatory={true}"), true);

    const modalSource = fs.readFileSync(
      path.resolve(process.cwd(), "components/admin/CredentialManagementModal.tsx"),
      "utf8"
    );
    assert.equal(modalSource.includes("/login?role=student"), true);

    const credRouteSource = fs.readFileSync(
      path.resolve(process.cwd(), "app/api/admin/credentials/route.ts"),
      "utf8"
    );
    assert.equal(credRouteSource.includes('dbUser.passwordHash.startsWith("$2")'), true);
    assert.equal(credRouteSource.includes("portalLoginUrl:"), true);
  });

  await test("issueStudentCredentials hashes temporary password and scopes strictly to institutionId", async () => {
    const originalStudentFindFirst = (db.student as any).findFirst;
    const originalUserFindFirst = (db.user as any).findFirst;
    const originalTransaction = (db as any).$transaction;

    const instId = "0772a46b-05dd-4ee7-beaa-f39e423bbf23";
    const studentId = "8033b64b-3170-4d10-89ad-ec85052e4fd2";
    const createdUserId = "11111111-2222-4333-8444-555555555555";
    let persistedPasswordHash = "";
    let persistedInstitutionId = "";
    let linkedUserId = "";
    let auditAction = "";

    try {
      (db.student as any).findFirst = async (args: any) => {
        if (args?.where?.institutionId !== instId) return null;
        return {
          id: studentId,
          institutionId: instId,
          userId: null,
          rollNumber: "AIT26CS101",
          admissionNumber: "ADM-DEMO-SEM1-A-01",
          firstName: "Demo",
          lastName: "Student",
          fullName: "Demo Student",
          email: "demo.ait26cs101@example.edu",
          institutionalEmail: null,
          user: null,
        };
      };
      (db.user as any).findFirst = async () => null;
      (db as any).$transaction = async (cb: any) => {
        const tx = {
          user: {
            create: async ({ data }: any) => {
              persistedPasswordHash = data.passwordHash;
              persistedInstitutionId = data.institutionId;
              assert.equal(data.role, "STUDENT");
              assert.equal(data.lastLoginAt, null);
              return { id: createdUserId, ...data };
            },
          },
          student: {
            update: async ({ where, data }: any) => {
              assert.equal(where.id, studentId);
              linkedUserId = data.userId;
              return { id: studentId, userId: linkedUserId };
            },
          },
          $executeRawUnsafe: async (_sql: string, ...params: any[]) => {
            auditAction = params[4];
            return 1;
          },
        };
        return cb(tx);
      };

      const res = await issueStudentCredentials({
        institutionId: instId,
        studentId,
        actorUserId: "04e916c0-fdcd-4775-baf5-2cca219c953e",
      });

      assert.equal(res.success, true);
      assert.equal(res.role, "STUDENT");
      assert.equal(persistedInstitutionId, instId);
      assert.equal(linkedUserId, createdUserId);
      assert.equal(auditAction, "CREDENTIAL_ISSUED");
      assert.ok(res.temporaryPassword && res.temporaryPassword.length >= 12);
      assert.ok(persistedPasswordHash.startsWith("$2"));
      assert.equal(await bcrypt.compare(res.temporaryPassword!, persistedPasswordHash), true);

      const wrongInstRes = await issueStudentCredentials({
        institutionId: "99999999-9999-4999-8999-999999999999",
        studentId,
      });
      assert.equal(wrongInstRes.success, false);
      assert.equal(wrongInstRes.code, "PROFILE_NOT_FOUND");
    } finally {
      (db.student as any).findFirst = originalStudentFindFirst;
      (db.user as any).findFirst = originalUserFindFirst;
      (db as any).$transaction = originalTransaction;
    }
  });

  await test("First-login temporary password & cross-institution / IDOR guards in authorizeStudentOrParentAccess", async () => {
    const aitInst = "0772a46b-05dd-4ee7-beaa-f39e423bbf23";
    const otherInst = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
    const myStudentId = "11111111-1111-4111-8111-111111111111";
    const peerStudentId = "22222222-2222-4222-8222-222222222222";
    const foreignStudentId = "33333333-3333-4333-8333-333333333333";

    const originalStudentFindUnique = (db.student as any).findUnique;
    try {
      (db.student as any).findUnique = async ({ where }: any) => {
        if (where.id === myStudentId || where.id === peerStudentId) {
          return { id: where.id, institutionId: aitInst };
        }
        if (where.id === foreignStudentId) {
          return { id: where.id, institutionId: otherInst };
        }
        return null;
      };

      const firstLoginStudent: SessionUser = {
        userId: "u-stu-1",
        email: "stu1@ait.edu",
        fullName: "Stu One",
        role: "STUDENT",
        institutionId: aitInst,
        institutionName: "Aarohan Institute of Technology (TEST)",
        studentId: myStudentId,
        mustChangePassword: true,
      };

      assert.throws(() => assertStudentPasswordChanged(firstLoginStudent), /Password change required/);
      await assert.rejects(
        () => authorizeStudentOrParentAccess(firstLoginStudent, myStudentId),
        /Password change required/
      );

      const activeStudent: SessionUser = {
        ...firstLoginStudent,
        mustChangePassword: false,
      };

      const ownAccess = await authorizeStudentOrParentAccess(activeStudent, myStudentId);
      assert.deepEqual(ownAccess, { studentId: myStudentId, isParent: false });

      await assert.rejects(
        () => authorizeStudentOrParentAccess(activeStudent, peerStudentId),
        /IDOR protection/
      );

      await assert.rejects(
        () => authorizeStudentOrParentAccess(activeStudent, foreignStudentId),
        /tenant isolation|institution/i
      );
    } finally {
      (db.student as any).findUnique = originalStudentFindUnique;
    }
  });

  await test("Teacher division endpoint explicitly blocks STUDENT and PARENT roles", () => {
    const teacherDivSource = fs.readFileSync(
      path.resolve(process.cwd(), "app/api/teacher/divisions/route.ts"),
      "utf8"
    );
    assert.equal(teacherDivSource.includes("TEACHER_DIVISION_ALLOWED_ROLES"), true);
    assert.equal(teacherDivSource.includes("status: 403"), true);
  });

  const failed = results.filter((r) => !r.passed);
  console.log(`\nSummary: ${results.length - failed.length}/${results.length} passed`);
  if (failed.length > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
