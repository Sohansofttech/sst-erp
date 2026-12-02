/**
 * Isolated verification suite for AIT2026 Institution Admin login flow:
 * 1. Correct AIT2026 Institution Admin (role: ADMIN, portalRole: ADMIN) succeeds
 * 2. Incorrect passwords are rejected (401)
 * 3. Incorrect institution codes are rejected (400)
 * 4. Accounts from another institution cannot log in to AIT2026
 * 5. Inactive accounts are denied (401)
 * 6. Unauthorized roles (STUDENT/TEACHER) cannot log into ADMIN portal (403)
 * 7. Valid session token & /api/auth/me resolution with AIT2026 identity
 * 8. Safe ?from=/admin/approvals redirect target resolution & open-redirect rejection
 * 9. Logout clears cookies and subsequent login succeeds cleanly
 */

import assert from "assert";
import crypto from "crypto";
import bcrypt from "bcryptjs";
import { NextRequest } from "next/server";

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.trim().length < 32) {
  process.env.JWT_SECRET = crypto.randomBytes(48).toString("base64");
}

import db from "../lib/db";
import { AUTH_COOKIE_NAME, verifyToken } from "../lib/auth/jwt";
import { resolveSafeAdminRedirectTarget } from "../lib/security/rbac";
import { POST as loginPost } from "../app/api/auth/login/route";
import { GET as authMeGet, POST as logoutPost } from "../app/api/auth/me/route";

let passed = 0;
let total = 0;

async function check(name: string, fn: () => Promise<void> | void) {
  total++;
  try {
    await fn();
    passed++;
    console.log(`  ✓ [PASS] ${name}`);
  } catch (err: any) {
    console.error(`  ✗ [FAIL] ${name}`);
    console.error(`      ${err?.message || err}`);
    process.exitCode = 1;
  }
}

const AIT_ID = "0772a46b-05dd-4ee7-beaa-f39e423bbf23";
const BETA_ID = "22222222-2222-4222-8222-222222222222";
const AIT_ADMIN_ID = "04e916c0-fdcd-4775-baf5-2cca219c953e";
const INACTIVE_ADMIN_ID = "04e916c0-fdcd-4775-baf5-2cca219c953f";
const BETA_ADMIN_ID = "22222222-2222-4222-8222-222222222201";
const AIT_STUDENT_ID = "04e916c0-fdcd-4775-baf5-2cca219c9540";
const VALID_PW = "SyntheticAdmin#2026!";

async function main() {
  console.log("\n=== SST-ERP AIT2026 Institution Admin Login Verification Suite ===\n");
  const validHash = await bcrypt.hash(VALID_PW, 8);

  const orig = {
    instFindMany: db.institution.findMany,
    instFindUnique: db.institution.findUnique,
    platInstFindUnique: db.platformInstitution.findUnique,
    brandingFindUnique: db.institutionBranding.findUnique,
    userFindFirst: db.user.findFirst,
    userFindUnique: db.user.findUnique,
    platformUserFindMany: db.platformUser.findMany,
    membershipFindFirst: db.institutionMembership.findFirst,
    platformSettingFindUnique: db.platformSetting.findUnique,
    uraFindMany: db.userRoleAssignment.findMany,
    studentFindFirst: db.student.findFirst,
    studentFindUnique: db.student.findUnique,
    loginRateLimit: (db as any).loginRateLimit,
    queryRaw: db.$queryRaw,
    queryRawUnsafe: db.$queryRawUnsafe,
    executeRaw: db.$executeRaw,
  };

  const aitInst = {
    id: AIT_ID,
    name: "Aarohan Institute of Technology (TEST)",
    code: "AIT2026",
    slug: "aarohan-institute-test",
    status: "ACTIVE",
    isActive: true,
    address: null,
    phone: null,
    email: null,
    website: null,
    city: null,
    state: null,
    country: null,
  };

  const betaInst = {
    id: BETA_ID,
    name: "Beta College",
    code: "BETA",
    slug: "beta-college",
    status: "ACTIVE",
    isActive: true,
    address: null,
    phone: null,
    email: null,
    website: null,
    city: null,
    state: null,
    country: null,
  };

  const users = [
    {
      id: AIT_ADMIN_ID,
      email: "ait.admin@ait2026.test",
      fullName: "AIT Institution Admin",
      phone: null,
      passwordHash: validHash,
      role: "ADMIN",
      platformRole: "NONE",
      isActive: true,
      status: "ACTIVE",
      lastLoginAt: null,
      institutionId: AIT_ID,
      institution: aitInst,
    },
    {
      id: INACTIVE_ADMIN_ID,
      email: "inactive.admin@ait2026.test",
      fullName: "Inactive Admin",
      phone: null,
      passwordHash: validHash,
      role: "ADMIN",
      platformRole: "NONE",
      isActive: false,
      status: "INACTIVE",
      lastLoginAt: null,
      institutionId: AIT_ID,
      institution: aitInst,
    },
    {
      id: BETA_ADMIN_ID,
      email: "beta.admin@beta.test",
      fullName: "Beta Admin",
      phone: null,
      passwordHash: validHash,
      role: "ADMIN",
      platformRole: "NONE",
      isActive: true,
      status: "ACTIVE",
      lastLoginAt: null,
      institutionId: BETA_ID,
      institution: betaInst,
    },
    {
      id: AIT_STUDENT_ID,
      email: "student@ait2026.test",
      fullName: "AIT Student",
      phone: null,
      passwordHash: validHash,
      role: "STUDENT",
      platformRole: "NONE",
      isActive: true,
      status: "ACTIVE",
      lastLoginAt: null,
      institutionId: AIT_ID,
      institution: aitInst,
    },
  ];

  function installMocks() {
    (db.institution as any).findMany = async ({ where }: any) => {
      const orList: any[] = where?.OR || [];
      const candidates = [aitInst, betaInst];
      return candidates.filter((inst) =>
        orList.some(
          (clause) =>
            (clause.code?.equals &&
              inst.code.toLowerCase() === String(clause.code.equals).toLowerCase()) ||
            (clause.slug?.equals &&
              inst.slug.toLowerCase() === String(clause.slug.equals).toLowerCase())
        )
      );
    };
    (db.institution as any).findUnique = async ({ where }: any) => {
      if (where?.id === AIT_ID) return aitInst;
      if (where?.id === BETA_ID) return betaInst;
      return null;
    };
    (db.platformInstitution as any).findUnique = async () => null;
    (db.institutionBranding as any).findUnique = async () => null;
    (db.platformSetting as any).findUnique = async () => null;
    (db.userRoleAssignment as any).findMany = async () => [];
    (db.student as any).findFirst = async () => null;
    (db.student as any).findUnique = async () => null;
    (db.user as any).findFirst = async ({ where }: any) => {
      const targetEmail = String(where?.email?.equals || "").toLowerCase();
      const targetInstId = where?.institutionId;
      return (
        users.find(
          (u) =>
            u.email.toLowerCase() === targetEmail &&
            (!targetInstId || u.institutionId === targetInstId)
        ) || null
      );
    };
    (db.user as any).findUnique = async ({ where }: any) => {
      return users.find((u) => u.id === where?.id) || null;
    };
    (db.platformUser as any).findMany = async ({ where }: any) => {
      const targetEmail = String(where?.email?.equals || "").toLowerCase();
      const matched = users.find((u) => u.email.toLowerCase() === targetEmail && u.isActive);
      return matched ? [{ id: matched.id }] : [];
    };
    (db.institutionMembership as any).findFirst = async ({ where }: any) => {
      if (where?.userId === AIT_ADMIN_ID && where?.institutionId === AIT_ID) {
        return { id: "mem-ait-admin" };
      }
      if (where?.userId === BETA_ADMIN_ID && where?.institutionId === BETA_ID) {
        return { id: "mem-beta-admin" };
      }
      return null;
    };
    (db as any).loginRateLimit = {
      findUnique: async () => null,
      upsert: async () => ({}),
      deleteMany: async () => ({ count: 0 }),
    };
    (db as any).$queryRaw = async (strings: TemplateStringsArray) => {
      const sql = strings.join(" ");
      if (sql.includes('FROM "Institution" pi')) {
        return [
          {
            platformStatus: "ACTIVE",
            archivedAt: null,
            applicationStatus: "ACTIVE",
            applicationActive: true,
          },
        ];
      }
      if (sql.includes('FROM "Institution"')) {
        return [];
      }
      return [];
    };
    (db as any).$queryRawUnsafe = async () => [];
    (db as any).$executeRaw = async () => 1;
  }

  function makeLoginReq(body: Record<string, unknown>) {
    return new NextRequest("http://localhost:3001/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  try {
    installMocks();

    let capturedToken = "";

    await check("1. Valid AIT2026 ADMIN credentials succeed with active session and permissions", async () => {
      const res = await loginPost(
        makeLoginReq({
          institutionCode: "AIT2026",
          email: "  AIT.ADMIN@ait2026.test ",
          password: VALID_PW,
          portalRole: "ADMIN",
        })
      );
      assert.strictEqual(res.status, 200);
      const json = await res.json();
      assert.strictEqual(json.success, true);
      assert.strictEqual(json.data.user.institutionCode, "AIT2026");
      assert.strictEqual(json.data.user.institutionId, AIT_ID);
      assert.strictEqual(json.data.user.role, "ADMIN");
      assert.ok(json.data.user.permissions.includes("admin:all"));
      capturedToken = json.data.token;
      const decoded = await verifyToken(capturedToken);
      assert.ok(decoded && decoded.userId === AIT_ADMIN_ID && decoded.institutionId === AIT_ID);
    });

    await check("2. Incorrect password is rejected with 401", async () => {
      const res = await loginPost(
        makeLoginReq({
          institutionCode: "AIT2026",
          email: "ait.admin@ait2026.test",
          password: "WrongPassword#123",
          portalRole: "ADMIN",
        })
      );
      assert.strictEqual(res.status, 401);
      const json = await res.json();
      assert.strictEqual(json.success, false);
    });

    await check("3. Incorrect institution code is rejected with 400", async () => {
      const res = await loginPost(
        makeLoginReq({
          institutionCode: "INVALID_INST_999",
          email: "ait.admin@ait2026.test",
          password: VALID_PW,
          portalRole: "ADMIN",
        })
      );
      assert.strictEqual(res.status, 400);
      const json = await res.json();
      assert.strictEqual(json.success, false);
    });

    await check("4. Account from another institution (BETA) cannot log in to AIT2026", async () => {
      const res = await loginPost(
        makeLoginReq({
          institutionCode: "AIT2026",
          email: "beta.admin@beta.test",
          password: VALID_PW,
          portalRole: "ADMIN",
        })
      );
      assert.strictEqual(res.status, 401);
    });

    await check("5. Inactive account is denied with 401", async () => {
      const res = await loginPost(
        makeLoginReq({
          institutionCode: "AIT2026",
          email: "inactive.admin@ait2026.test",
          password: VALID_PW,
          portalRole: "ADMIN",
        })
      );
      assert.strictEqual(res.status, 401);
    });

    await check("6. Unauthorized portal role (STUDENT) cannot access ADMIN portal (403)", async () => {
      const res = await loginPost(
        makeLoginReq({
          institutionCode: "AIT2026",
          email: "student@ait2026.test",
          password: VALID_PW,
          portalRole: "ADMIN",
        })
      );
      assert.strictEqual(res.status, 403);
    });

    await check("7. /api/auth/me resolves active AIT2026 session and full identity", async () => {
      const meRes = await authMeGet(
        new NextRequest("http://localhost:3001/api/auth/me", {
          headers: { cookie: `${AUTH_COOKIE_NAME}=${capturedToken}` },
        })
      );
      assert.strictEqual(meRes.status, 200);
      const meJson = await meRes.json();
      assert.strictEqual(meJson.data.session.institutionCode, "AIT2026");
      assert.strictEqual(meJson.data.session.institutionId, AIT_ID);
      assert.strictEqual(meJson.data.session.role, "ADMIN");
    });

    await check("8. Safe redirect resolution honors /admin/approvals for ADMIN and blocks open redirects", () => {
      assert.strictEqual(
        resolveSafeAdminRedirectTarget("/admin/approvals", "ADMIN", ["admin:all"], "/admin"),
        "/admin/approvals"
      );
      assert.strictEqual(
        resolveSafeAdminRedirectTarget("https://evil.example/admin/approvals", "ADMIN", ["admin:all"], "/admin"),
        "/admin"
      );
      assert.strictEqual(
        resolveSafeAdminRedirectTarget("//evil.example/admin", "ADMIN", ["admin:all"], "/admin"),
        "/admin"
      );
      assert.strictEqual(
        resolveSafeAdminRedirectTarget("/admin/approvals", "ACCOUNTANT", ["fees:read"], "/admin/fees"),
        "/admin/fees"
      );
    });

    await check("9. Logout expires session cookies and subsequent login works cleanly", async () => {
      const outRes = await logoutPost();
      assert.strictEqual(outRes.status, 200);
      const authCookie = outRes.cookies.get(AUTH_COOKIE_NAME);
      assert.ok(authCookie && authCookie.value === "");

      const reLoginRes = await loginPost(
        makeLoginReq({
          institutionCode: "AIT2026",
          email: "ait.admin@ait2026.test",
          password: VALID_PW,
          portalRole: "ADMIN",
        })
      );
      assert.strictEqual(reLoginRes.status, 200);
    });

    await check("10. Database connectivity failure (ECONNREFUSED) returns clean 503 without leaking Prisma details", async () => {
      const prevInstFindMany = (db.institution as any).findMany;
      try {
        (db.institution as any).findMany = async () => {
          const err: any = new Error("Invalid `prisma.institution.findMany()` invocation: ECONNREFUSED 127.0.0.1:5432");
          err.code = "ECONNREFUSED";
          err.name = "PrismaClientKnownRequestError";
          throw err;
        };
        const res = await loginPost(
          makeLoginReq({
            institutionCode: "AIT2026",
            email: "ait.admin@ait2026.test",
            password: VALID_PW,
            portalRole: "ADMIN",
          })
        );
        assert.strictEqual(res.status, 503);
        const json = await res.json();
        assert.strictEqual(json.success, false);
        assert.ok(!String(json.error).includes("prisma.institution"), "Must not expose raw Prisma trace");
        assert.ok(!String(json.error).includes("5432"), "Must not expose connection port");
      } finally {
        (db.institution as any).findMany = prevInstFindMany;
      }
    });
  } finally {
    (db.institution as any).findMany = orig.instFindMany;
    (db.institution as any).findUnique = orig.instFindUnique;
    (db.platformInstitution as any).findUnique = orig.platInstFindUnique;
    (db.institutionBranding as any).findUnique = orig.brandingFindUnique;
    (db.user as any).findFirst = orig.userFindFirst;
    (db.user as any).findUnique = orig.userFindUnique;
    (db.platformUser as any).findMany = orig.platformUserFindMany;
    (db.institutionMembership as any).findFirst = orig.membershipFindFirst;
    (db.platformSetting as any).findUnique = orig.platformSettingFindUnique;
    (db.userRoleAssignment as any).findMany = orig.uraFindMany;
    (db.student as any).findFirst = orig.studentFindFirst;
    (db.student as any).findUnique = orig.studentFindUnique;
    (db as any).loginRateLimit = orig.loginRateLimit;
    (db as any).$queryRaw = orig.queryRaw;
    (db as any).$queryRawUnsafe = orig.queryRawUnsafe;
    (db as any).$executeRaw = orig.executeRaw;
  }

  console.log(`\n=== RESULTS: ${passed} / ${total} CHECKS PASSED ===\n`);
}

main();
