/**
 * Regression verification for:
 * 1. Roles & Permissions UUID catalog, PUT validation, and save/reload persistence
 * 2. End-to-end RBAC permission chain (Admissions Officer allowed/denied, Accountant denied, Admin allowed)
 * 3. PostgreSQL UUID lookup safety (no `mode: "insensitive"` on `@db.Uuid` columns)
 * 4. Lazy Supabase client initialization and controlled 503 when unconfigured
 */

import assert from "assert";
import crypto from "crypto";
import { NextRequest } from "next/server";

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.trim().length < 32) {
  process.env.JWT_SECRET = crypto.randomBytes(48).toString("base64");
}

import db from "../lib/db";
import { signToken, computePasswordSignature, AUTH_COOKIE_NAME } from "../lib/auth/jwt";
import {
  canAccessAdminPage,
  hasPermission,
  PERMISSIONS,
} from "../lib/security/rbac";
import {
  groupDbPermissionsByCategory,
  isValidPermissionUuid,
} from "../lib/security/permission-catalog";
import { GET as rolesGet, POST as rolesPost, PUT as rolesPut } from "../app/api/admin/roles/route";
import { GET as authMeGet } from "../app/api/auth/me/route";
import { GET as importHistoryGet } from "../app/api/admin/students/import/history/route";
import { GET as publicInstitutionGet } from "../app/api/public/institution/route";
import { resolvePreTenantLoginIdentity } from "../lib/auth/two-phase-login";
import {
  getSupabaseStorageClient,
} from "../lib/supabase/storage";
import { getSupabaseConfig, isSupabaseConfigured, SupabaseConfigError } from "../lib/supabase/config";
import { reconcileInstitutionStorage } from "../lib/services/storage-reconciliation.service";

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

const INST_ID = "11111111-1111-4111-8111-111111111111";
const ADMIN_ID = "66666666-6666-4666-8666-666666666666";
const OFFICER_WITH_IMPORT_ID = "usr_officer_with_import";
const OFFICER_NO_IMPORT_ID = "usr_officer_no_import";
const ACCOUNTANT_ID = "usr_accountant_01";
const ROLE_CUSTOM_ADM_ID = "22222222-2222-4222-8222-222222222222";
const ROLE_OFFICER_RESTRICTED_ID = "33333333-3333-4333-8333-333333333333";
const PERM_ADMISSIONS_READ_UUID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const PERM_STUDENTS_IMPORT_UUID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2";
const PERM_ADMIN_ALL_UUID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3";
const PW_HASH = "$2a$10$mockhashvalue";

async function makeSignedRequest(
  url: string,
  method: string,
  role: string,
  userId: string,
  body?: any
) {
  const token = await signToken({
    userId,
    email: `${userId}@ait2026.test`,
    fullName: "Test Actor",
    role: role as any,
    institutionId: INST_ID,
    institutionName: "Aarohan Institute of Technology",
    passwordSig: computePasswordSignature(PW_HASH),
    mustChangePassword: false,
  });
  return new NextRequest(url, {
    method,
    headers: {
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
      cookie: `${AUTH_COOKIE_NAME}=${token}`,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

async function main() {
  console.log("\n=== SST-ERP Permissions UUID, RBAC, UUID-Lookup & Build Safety Suite ===\n");

  const orig = {
    userFindUnique: db.user.findUnique,
    userFindFirst: db.user.findFirst,
    instFindUnique: db.institution.findUnique,
    instFindFirst: db.institution.findFirst,
    platInstFindFirst: db.platformInstitution.findFirst,
    platInstFindUnique: db.platformInstitution.findUnique,
    brandingFindUnique: db.institutionBranding.findUnique,
    subFindFirst: db.institutionSubscription.findFirst,
    subFindMany: db.institutionSubscription.findMany,
    platformSettingFindUnique: db.platformSetting.findUnique,
    platformUserFindMany: db.platformUser.findMany,
    membershipFindFirst: db.institutionMembership.findFirst,
    roleFindMany: db.role.findMany,
    roleFindFirst: db.role.findFirst,
    roleCreate: db.role.create,
    permFindMany: db.permission.findMany,
    uraFindMany: db.userRoleAssignment.findMany,
    uraGroupBy: (db.userRoleAssignment as any).groupBy,
    importJobFindMany: db.studentImportJob.findMany,
    tx: db.$transaction,
    queryRaw: db.$queryRaw,
    queryRawUnsafe: db.$queryRawUnsafe,
    tempPwd: (db as any).temporaryPassword?.findFirst,
  };

  let persistedRolePermissions: Array<{ roleId: string; permissionId: string }> = [];

  function installMocks() {
    persistedRolePermissions = [];

    const permCatalog = [
      {
        id: PERM_ADMISSIONS_READ_UUID,
        code: PERMISSIONS.ADMISSIONS_READ,
        name: "View Admissions",
        description: "View admissions portal",
      },
      {
        id: PERM_STUDENTS_IMPORT_UUID,
        code: PERMISSIONS.STUDENTS_IMPORT,
        name: "Bulk Student Import",
        description: "Validate and import institution-scoped student roster files.",
      },
      {
        id: PERM_ADMIN_ALL_UUID,
        code: PERMISSIONS.ADMIN_ALL,
        name: "Full Admin",
        description: "Reserved",
      },
    ];

    (db.user as any).findUnique = async ({ where }: any) => {
      const id = where?.id;
      const roleMap: Record<string, string> = {
        [ADMIN_ID]: "INSTITUTION_ADMIN",
        [OFFICER_WITH_IMPORT_ID]: "ADMISSIONS_OFFICER",
        [OFFICER_NO_IMPORT_ID]: "ADMISSIONS_OFFICER",
        [ACCOUNTANT_ID]: "ACCOUNTANT",
      };
      if (!id || !roleMap[id]) return null;
      return {
        id,
        email: `${id}@ait2026.test`,
        fullName: "Test User",
        role: roleMap[id],
        isActive: true,
        status: "ACTIVE",
        passwordHash: PW_HASH,
        institutionId: INST_ID,
      };
    };

    (db.user as any).findFirst = async () => null;
    (db.institutionMembership as any).findFirst = async () => ({
      id: "mem-1",
      status: "ACTIVE",
    });
    (db.platformUser as any).findMany = async () => [{ id: "platform-admin-1" }];
    (db as any).$queryRawUnsafe = async () => [];
    (db.institution as any).findUnique = async () => ({
      id: INST_ID,
      name: "Aarohan Institute of Technology",
      code: "AIT2026",
      slug: "ait2026",
      subscriptionStatus: "ACTIVE",
      trialEndsAt: new Date(Date.now() + 86400_000),
      address: null,
      phone: null,
      email: null,
      website: null,
      city: null,
      state: null,
      country: null,
    });
    (db.institutionBranding as any).findUnique = async () => null;
    (db.platformSetting as any).findUnique = async () => null;
    (db.institutionSubscription as any).findFirst = async () => ({
      id: "sub_1",
      institutionId: INST_ID,
      status: "ACTIVE",
      isTrial: false,
      startsAt: new Date(Date.now() - 86400_000),
      endsAt: new Date(Date.now() + 86400_000),
      plan: { name: "Pro", code: "PRO", priceMonthly: 1000, currency: "INR" },
    });
    (db.institutionSubscription as any).findMany = async () => ([
      {
        id: "sub_1",
        institutionId: INST_ID,
        status: "ACTIVE",
        startsAt: new Date(Date.now() - 86400_000),
        endsAt: new Date(Date.now() + 86400_000),
        createdAt: new Date(Date.now() - 86400_000),
        plan: { name: "Pro", code: "PRO", priceMonthly: 1000, currency: "INR" },
        events: [],
      },
    ]);
    (db as any).$queryRaw = async (strings: TemplateStringsArray) => {
      const sql = strings.join(" ");
      if (sql.includes('FROM "Institution" pi')) {
        return [{
          platformStatus: "ACTIVE",
          archivedAt: null,
          applicationStatus: "ACTIVE",
          applicationActive: true,
        }];
      }
      return [{ id: "mem-1", status: "ACTIVE" }];
    };

    (db.permission as any).findMany = async (args?: any) => {
      const ids = args?.where?.id?.in;
      if (Array.isArray(ids)) {
        return permCatalog.filter((p) => ids.includes(p.id));
      }
      return permCatalog;
    };
    (db.role as any).findMany = async () => [
      {
        id: ROLE_CUSTOM_ADM_ID,
        institutionId: INST_ID,
        name: "Custom Admissions Officer",
        code: "CUSTOM_ADMISSIONS",
        description: "Editable role",
        isSystem: false,
        permissions: persistedRolePermissions
          .filter((rp) => rp.roleId === ROLE_CUSTOM_ADM_ID)
          .map((rp) => ({
            roleId: rp.roleId,
            permissionId: rp.permissionId,
            permission: permCatalog.find((p) => p.id === rp.permissionId),
          })),
      },
    ];
    (db.role as any).findFirst = async ({ where }: any) => {
      if (where?.id === ROLE_CUSTOM_ADM_ID && where?.institutionId === INST_ID) {
        return {
          id: ROLE_CUSTOM_ADM_ID,
          institutionId: INST_ID,
          name: "Custom Admissions Officer",
          code: "CUSTOM_ADMISSIONS",
          isSystem: false,
        };
      }
      return null;
    };
    (db.userRoleAssignment as any).findMany = async ({ where }: any) => {
      if (where?.userId === OFFICER_WITH_IMPORT_ID) {
        return [
          {
            role: {
              code: "CUSTOM_ADMISSIONS",
              permissions: persistedRolePermissions
                .filter((rp) => rp.roleId === ROLE_CUSTOM_ADM_ID)
                .map((rp) => ({
                  permission: permCatalog.find((p) => p.id === rp.permissionId),
                })),
            },
          },
        ];
      }
      if (where?.userId === OFFICER_NO_IMPORT_ID) {
        return [
          {
            role: {
              id: ROLE_OFFICER_RESTRICTED_ID,
              code: "ADMISSIONS_RESTRICTED",
              permissions: [
                {
                  permission: permCatalog.find((p) => p.id === PERM_ADMISSIONS_READ_UUID),
                },
              ],
            },
          },
        ];
      }
      return [];
    };
    (db.userRoleAssignment as any).groupBy = async () => [
      { roleId: ROLE_CUSTOM_ADM_ID, _count: { _all: 1 } },
    ];
    (db.studentImportJob as any).findMany = async () => [];

    (db as any).$transaction = async (fn: (tx: any) => Promise<any>) => {
      const tx = {
        role: {
          update: async ({ where, data }: any) => ({
            id: where.id_institutionId.id,
            institutionId: where.id_institutionId.institutionId,
            ...data,
          }),
        },
        rolePermission: {
          deleteMany: async ({ where }: any) => {
            persistedRolePermissions = persistedRolePermissions.filter(
              (rp) => rp.roleId !== where.roleId
            );
          },
          createMany: async ({ data }: any) => {
            for (const row of data) {
              persistedRolePermissions.push({
                roleId: row.roleId,
                permissionId: row.permissionId,
              });
            }
          },
        },
        auditLog: {
          create: async () => ({ id: "audit-1" }),
        },
        $executeRaw: async () => 1,
      };
      return fn(tx);
    };
  }

  try {
    installMocks();

    await check("1. Permission catalog grouping preserves real UUIDs and excludes mock strings & admin:all", () => {
      const categories = groupDbPermissionsByCategory([
        { id: PERM_ADMISSIONS_READ_UUID, code: "admissions:read", name: "View Admissions" },
        { id: PERM_STUDENTS_IMPORT_UUID, code: "students:import", name: "Bulk Student Import" },
        { id: PERM_ADMIN_ALL_UUID, code: "admin:all", name: "Full Admin" },
        { id: "students:import", code: "students:import", name: "Mock Non-UUID Entry" },
      ]);
      const items = categories.flatMap((c) => c.permissions);
      assert.strictEqual(items.length, 2);
      assert.ok(items.every((item) => isValidPermissionUuid(item.id)));
      assert.ok(items.some((item) => item.id === PERM_STUDENTS_IMPORT_UUID && item.code === "students:import"));
      assert.ok(!items.some((item) => item.code === "admin:all"));
    });

    await check("2. PUT /api/admin/roles blocks mock codes with 400 and persists real UUIDs across reload", async () => {
      installMocks();
      const badRes = await rolesPut(
        await makeSignedRequest("http://localhost/api/admin/roles", "PUT", "INSTITUTION_ADMIN", ADMIN_ID, {
          id: ROLE_CUSTOM_ADM_ID,
          permissionIds: ["students:import"],
        })
      );
      assert.strictEqual(badRes.status, 400);
      const badJson = await badRes.json();
      assert.strictEqual(badJson.error, "Valid UUID permission IDs are required.");

      const goodRes = await rolesPut(
        await makeSignedRequest("http://localhost/api/admin/roles", "PUT", "INSTITUTION_ADMIN", ADMIN_ID, {
          id: ROLE_CUSTOM_ADM_ID,
          permissionIds: [PERM_ADMISSIONS_READ_UUID, PERM_STUDENTS_IMPORT_UUID],
        })
      );
      assert.strictEqual(goodRes.status, 200);

      const reloadRes = await rolesGet(
        await makeSignedRequest("http://localhost/api/admin/roles", "GET", "INSTITUTION_ADMIN", ADMIN_ID)
      );
      assert.strictEqual(reloadRes.status, 200);
      const reloadJson = await reloadRes.json();
      const reloadedRole = reloadJson.data.roles.find((r: any) => r.id === ROLE_CUSTOM_ADM_ID);
      assert.ok(reloadedRole, "Reloaded role must be present");
      const savedPermIds = reloadedRole.permissions.map((p: any) => p.permissionId);
      assert.deepStrictEqual(savedPermIds.sort(), [PERM_ADMISSIONS_READ_UUID, PERM_STUDENTS_IMPORT_UUID].sort());
    });

    await check("3. /api/auth/me, page guard, and import API enforce real DB permissions across roles", async () => {
      // Ensure CUSTOM_ADMISSIONS has both ADMISSIONS_READ and STUDENTS_IMPORT assigned from check 2
      const meOfficerOk = await authMeGet(
        await makeSignedRequest("http://localhost/api/auth/me", "GET", "ADMISSIONS_OFFICER", OFFICER_WITH_IMPORT_ID)
      );
      assert.strictEqual(meOfficerOk.status, 200);
      const meOfficerOkJson = await meOfficerOk.json();
      const okPerms: string[] = meOfficerOkJson.data.session.permissions;
      assert.strictEqual(hasPermission(okPerms, PERMISSIONS.STUDENTS_IMPORT, "ADMISSIONS_OFFICER"), true);
      assert.strictEqual(canAccessAdminPage("ADMISSIONS_OFFICER", okPerms, "/admin/students/import"), true);
      const historyOkRes = await importHistoryGet(
        await makeSignedRequest("http://localhost/api/admin/students/import/history", "GET", "ADMISSIONS_OFFICER", OFFICER_WITH_IMPORT_ID)
      );
      assert.strictEqual(historyOkRes.status, 200);

      // Admissions Officer WITHOUT students:import
      const meOfficerDenied = await authMeGet(
        await makeSignedRequest("http://localhost/api/auth/me", "GET", "ADMISSIONS_OFFICER", OFFICER_NO_IMPORT_ID)
      );
      const meOfficerDeniedJson = await meOfficerDenied.json();
      const deniedPerms: string[] = meOfficerDeniedJson.data.session.permissions;
      assert.strictEqual(hasPermission(deniedPerms, PERMISSIONS.ADMISSIONS_READ, "ADMISSIONS_OFFICER"), true);
      assert.strictEqual(hasPermission(deniedPerms, PERMISSIONS.STUDENTS_IMPORT, "ADMISSIONS_OFFICER"), false);
      assert.strictEqual(canAccessAdminPage("ADMISSIONS_OFFICER", deniedPerms, "/admin/students/import"), false);
      const historyDeniedRes = await importHistoryGet(
        await makeSignedRequest("http://localhost/api/admin/students/import/history", "GET", "ADMISSIONS_OFFICER", OFFICER_NO_IMPORT_ID)
      );
      assert.strictEqual(historyDeniedRes.status, 403);

      // Accountant denied admissions + import
      assert.strictEqual(canAccessAdminPage("ACCOUNTANT", [PERMISSIONS.FEES_READ], "/admin/admissions"), false);
      assert.strictEqual(canAccessAdminPage("ACCOUNTANT", [PERMISSIONS.FEES_READ], "/admin/students/import"), false);
      const historyAcctRes = await importHistoryGet(
        await makeSignedRequest("http://localhost/api/admin/students/import/history", "GET", "ACCOUNTANT", ACCOUNTANT_ID)
      );
      assert.strictEqual(historyAcctRes.status, 403);

      // Institution Admin allowed via admin:all
      const meAdmin = await authMeGet(
        await makeSignedRequest("http://localhost/api/auth/me", "GET", "INSTITUTION_ADMIN", ADMIN_ID)
      );
      const adminPerms: string[] = (await meAdmin.json()).data.session.permissions;
      assert.ok(adminPerms.includes(PERMISSIONS.ADMIN_ALL));
      assert.strictEqual(hasPermission(adminPerms, PERMISSIONS.STUDENTS_IMPORT, "INSTITUTION_ADMIN"), true);
      const historyAdminRes = await importHistoryGet(
        await makeSignedRequest("http://localhost/api/admin/students/import/history", "GET", "INSTITUTION_ADMIN", ADMIN_ID)
      );
      assert.strictEqual(historyAdminRes.status, 200);
    });

    await check("4. Institution lookups never use mode:'insensitive' on @db.Uuid id columns", async () => {
      const capturedWhereClauses: any[] = [];
      (db.institution as any).findFirst = async (args: any) => {
        capturedWhereClauses.push(args?.where);
        return { id: INST_ID, name: "Aarohan Institute of Technology", code: "AIT2026", slug: "ait2026" };
      };
      (db.platformInstitution as any).findFirst = async (args: any) => {
        capturedWhereClauses.push(args?.where);
        return null;
      };

      const pubRes = await publicInstitutionGet(
        new NextRequest("http://localhost/api/public/institution?code=AIT2026")
      );
      assert.strictEqual(pubRes.status, 200);

      for (const where of capturedWhereClauses) {
        const serialized = JSON.stringify(where);
        assert.ok(
          !serialized.includes('"id":{"equals":"AIT2026","mode":"insensitive"}'),
          `Unsafe insensitive UUID filter detected: ${serialized}`
        );
      }

      const twoPhaseWhere: any[] = [];
      await resolvePreTenantLoginIdentity(
        {
          institution: {
            findFirst: async (args: any) => {
              twoPhaseWhere.push(args?.where);
              return {
                id: INST_ID,
                name: "Aarohan Institute of Technology",
                code: "AIT2026",
                slug: "ait2026",
                status: "ACTIVE",
                isActive: true,
              };
            },
          },
          user: {
            findFirst: async () => ({
              id: ADMIN_ID,
              email: "admin@ait2026.test",
              phone: null,
              passwordHash: PW_HASH,
              role: "INSTITUTION_ADMIN",
              platformRole: null,
              isActive: true,
              status: "ACTIVE",
              institutionId: INST_ID,
              fullName: "Admin",
            }),
          },
          platformSetting: {
            findUnique: async () => null,
          },
        },
        { email: "admin@ait2026.test", institutionCode: "AIT2026" }
      );

      assert.strictEqual(twoPhaseWhere.length, 1);
      const serializedPhase = JSON.stringify(twoPhaseWhere[0]);
      assert.ok(
        !serializedPhase.includes('"mode":"insensitive"') ||
          !twoPhaseWhere[0].OR.some((clause: any) => clause.id?.mode === "insensitive"),
        `two-phase login must not filter UUID column id with mode:insensitive: ${serializedPhase}`
      );
    });

    await check("5. Lazy Supabase initialization throws controlled 503 SupabaseConfigError when env vars missing", async () => {
      const prevUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
      const prevKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
      delete process.env.NEXT_PUBLIC_SUPABASE_URL;
      delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

      try {
        assert.strictEqual(isSupabaseConfigured(), false);
        assert.throws(() => getSupabaseConfig(), (err: unknown) => err instanceof SupabaseConfigError);
        assert.throws(() => getSupabaseStorageClient(), (err: unknown) => err instanceof SupabaseConfigError);
        await assert.rejects(
          () => reconcileInstitutionStorage(INST_ID),
          (err: unknown) => err instanceof SupabaseConfigError && err.statusCode === 503
        );
      } finally {
        if (prevUrl !== undefined) process.env.NEXT_PUBLIC_SUPABASE_URL = prevUrl;
        if (prevKey !== undefined) process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = prevKey;
      }
    });
  } finally {
    (db.user as any).findUnique = orig.userFindUnique;
    (db.user as any).findFirst = orig.userFindFirst;
    (db.institution as any).findUnique = orig.instFindUnique;
    (db.institution as any).findFirst = orig.instFindFirst;
    (db.platformInstitution as any).findFirst = orig.platInstFindFirst;
    (db.platformInstitution as any).findUnique = orig.platInstFindUnique;
    (db.institutionBranding as any).findUnique = orig.brandingFindUnique;
    (db.institutionSubscription as any).findFirst = orig.subFindFirst;
    (db.institutionSubscription as any).findMany = orig.subFindMany;
    (db.platformSetting as any).findUnique = orig.platformSettingFindUnique;
    (db.platformUser as any).findMany = orig.platformUserFindMany;
    (db.institutionMembership as any).findFirst = orig.membershipFindFirst;
    (db.role as any).findMany = orig.roleFindMany;
    (db.role as any).findFirst = orig.roleFindFirst;
    (db.role as any).create = orig.roleCreate;
    (db.permission as any).findMany = orig.permFindMany;
    (db.userRoleAssignment as any).findMany = orig.uraFindMany;
    (db.userRoleAssignment as any).groupBy = orig.uraGroupBy;
    (db.studentImportJob as any).findMany = orig.importJobFindMany;
    (db as any).$transaction = orig.tx;
    (db as any).$queryRaw = orig.queryRaw;
    (db as any).$queryRawUnsafe = orig.queryRawUnsafe;
  }

  console.log(`\n=== RESULTS: ${passed} / ${total} CHECKS PASSED ===\n`);
}

main();
