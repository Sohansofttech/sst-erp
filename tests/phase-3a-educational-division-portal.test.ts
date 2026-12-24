import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { NextRequest } from "next/server";
import db from "../lib/db";
import { AUTH_COOKIE_NAME, computePasswordSignature, signToken } from "../lib/auth/jwt";
import {
  GET as getDivisionsRoute,
  POST as postDivisionsRoute,
  PATCH as patchDivisionsRoute,
  DELETE as deleteDivisionsRoute,
} from "../app/api/admin/divisions/route";
import {
  PATCH as patchDivisionByIdRoute,
  DELETE as deleteDivisionByIdRoute,
} from "../app/api/admin/divisions/[id]/route";
import {
  GET as getSettingsRoute,
  POST as postSettingsRoute,
} from "../app/api/admin/settings/route";
import { GET as getDepartmentsRoute } from "../app/api/admin/academics/departments/route";
import { GET as getIaRoute } from "../app/api/admin/ia/route";
import {
  getAllowedDivisionTypesForInstitution,
  getDefaultDivisionTypeForInstitution,
  getTerminology,
  getVisibleAcademicNavItems,
  isAdminPathAllowed,
  isFeatureEnabled,
  resolvePortalKindFromConfig,
  validateInstitutionDivisionCombination,
} from "../lib/institution-type-config";
import {
  ensureAuthoritativeInstitutionDivision,
  getDefaultInstitutionDivisionSummary,
} from "../lib/super-admin/institution-division";
import { resolveAdminContext } from "../lib/security/admin-auth";
import { resolveDivisionContext } from "../lib/security/division-context";
import {
  getPortalRedirectTarget,
  requireSchoolPortalPageWithDeps,
  requireSchoolTeacherPageWithDeps,
} from "../lib/security/portal-page-guard-core";
import { invalidateAdminSettingsProfileCache } from "../lib/cache/settings-cache";

async function makeSignedRequest(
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
  options: { method?: string; body?: unknown; headers?: Record<string, string>; cookies?: Record<string, string> } = {}
) {
  const token = await signToken(sessionPayload as any);
  const headers = new Headers(options.headers || {});
  headers.set("Authorization", `Bearer ${token}`);
  const cookieParts = [`${AUTH_COOKIE_NAME}=${token}`];
  for (const [k, v] of Object.entries(options.cookies || {})) {
    cookieParts.push(`${k}=${encodeURIComponent(v)}`);
  }
  headers.set("cookie", cookieParts.join("; "));
  if (options.body !== undefined) {
    headers.set("content-type", "application/json");
  }
  return new NextRequest(new URL(url, "http://localhost:3000"), {
    method: options.method || (options.body !== undefined ? "POST" : "GET"),
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
}

async function seedSyntheticTenant(tag: string, instType: "SCHOOL" | "COLLEGE" | "ACADEMY") {
  const institutionId = crypto.randomUUID();
  const userId = crypto.randomUUID();
  const platformUserId = crypto.randomUUID();
  const roleId = crypto.randomUUID();
  const subscriptionId = crypto.randomUUID();

  const suffix = `${tag}-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const code = `P3A${tag}${Date.now().toString().slice(-4)}${Math.floor(Math.random() * 10)}`;
  const slug = `p3a-${suffix.toLowerCase()}`;
  const email = `p3a.${suffix.toLowerCase()}@synth.local`;
  const passwordHash = `$2b$10$${crypto.randomBytes(24).toString("hex").slice(0, 53)}`;

  const institution = await db.institution.create({
    data: {
      id: institutionId,
      name: `Synth Portal ${tag}`,
      code,
      slug,
      type: instType,
      status: "ACTIVE",
    },
  });

  let createdPlanId: string | null = null;
  const cleanup = async () => {
    invalidateAdminSettingsProfileCache(institutionId);
    await db.institutionDivision.deleteMany({ where: { institutionId } }).catch(() => {});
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
        slug,
        type: instType,
        status: "ACTIVE",
      },
    });

    let plan = await db.subscriptionPlan.findFirst({ select: { id: true } });
    if (!plan) {
      createdPlanId = crypto.randomUUID();
      plan = await db.subscriptionPlan.create({
        data: {
          id: createdPlanId,
          code: `P3A-PLAN-${suffix}`,
          name: `P3A Plan ${suffix}`,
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
        fullName: `Portal Admin ${tag}`,
        role: "INSTITUTION_ADMIN",
        isActive: true,
        status: "ACTIVE",
      },
    });

    await db.platformUser.create({
      data: {
        id: platformUserId,
        email,
        name: `Portal Admin ${tag}`,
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

    const sessionPayload = {
      id: user.id,
      userId: user.id,
      email: user.email,
      name: user.fullName || `Portal Admin ${tag}`,
      role: "INSTITUTION_ADMIN",
      institutionId,
      passwordSig: computePasswordSignature(passwordHash),
    };

    return {
      institutionId,
      slug,
      name: institution.name,
      sessionPayload,
      cleanup,
    };
  } catch (err) {
    await cleanup();
    throw err;
  }
}

test("3A-1 & 3A-2: School vs College portal configuration drives navigation, terminology, and API gating consistently", async () => {
  const schoolTenant = await seedSyntheticTenant("SCH", "SCHOOL");
  const collegeTenant = await seedSyntheticTenant("COL", "COLLEGE");

  try {
    await ensureAuthoritativeInstitutionDivision({
      institutionId: schoolTenant.institutionId,
      institutionName: schoolTenant.name,
      institutionSlug: schoolTenant.slug,
      institutionType: "SCHOOL",
      divisionType: "SCHOOL",
    });

    await ensureAuthoritativeInstitutionDivision({
      institutionId: collegeTenant.institutionId,
      institutionName: collegeTenant.name,
      institutionSlug: collegeTenant.slug,
      institutionType: "COLLEGE",
      divisionType: "COLLEGE",
    });

    // 1. School portal configuration
    const schoolKind = resolvePortalKindFromConfig("SCHOOL", "SCHOOL");
    assert.equal(schoolKind, "SCHOOL");
    assert.equal(getTerminology(schoolKind).staffNav, "Teachers & Staff");
    assert.equal(getTerminology(schoolKind).dashboardTitle, "School / Montessori Dashboard");
    assert.equal(isFeatureEnabled(schoolKind, "departments"), false);
    assert.equal(isFeatureEnabled(schoolKind, "internalAssessment"), false);
    assert.equal(isFeatureEnabled(schoolKind, "library"), true);
    assert.equal(isAdminPathAllowed(schoolKind, "/admin/academics/departments"), false);
    assert.equal(isAdminPathAllowed(schoolKind, "/admin/ia"), false);
    assert.equal(isAdminPathAllowed(schoolKind, "/admin/library"), true);

    const schoolNav = getVisibleAcademicNavItems("SCHOOL", schoolKind);
    assert.ok(!schoolNav.some((i) => i.href === "/admin/academics/departments"));
    assert.ok(!schoolNav.some((i) => i.href === "/admin/academics/courses"));
    assert.ok(schoolNav.some((i) => i.href === "/admin/academics/classes"));

    // Backend agrees with School portal navigation (403 on College-only modules)
    const schoolDeptRes = await getDepartmentsRoute(
      await makeSignedRequest(schoolTenant.sessionPayload, "/api/admin/academics/departments")
    );
    assert.equal(schoolDeptRes.status, 403);

    const schoolIaRes = await getIaRoute(
      await makeSignedRequest(schoolTenant.sessionPayload, "/api/admin/ia")
    );
    assert.equal(schoolIaRes.status, 403);

    // 2. College/Institute portal configuration
    const collegeKind = resolvePortalKindFromConfig("COLLEGE", "COLLEGE");
    assert.equal(collegeKind, "COLLEGE");
    assert.equal(getTerminology(collegeKind).staffNav, "Faculty & Staff");
    assert.equal(getTerminology(collegeKind).dashboardTitle, "College Dashboard");
    assert.equal(isFeatureEnabled(collegeKind, "departments"), true);
    assert.equal(isFeatureEnabled(collegeKind, "internalAssessment"), true);
    assert.equal(isFeatureEnabled(collegeKind, "library"), false);
    assert.equal(isAdminPathAllowed(collegeKind, "/admin/academics/departments"), true);
    assert.equal(isAdminPathAllowed(collegeKind, "/admin/library"), false);

    const collegeNav = getVisibleAcademicNavItems("COLLEGE", collegeKind);
    assert.ok(collegeNav.some((i) => i.href === "/admin/academics/departments"));
    assert.ok(collegeNav.some((i) => i.href === "/api/admin/academics/courses" || i.href === "/admin/academics/courses"));

    const collegeDeptRes = await getDepartmentsRoute(
      await makeSignedRequest(collegeTenant.sessionPayload, "/api/admin/academics/departments")
    );
    assert.equal(collegeDeptRes.status, 200);
  } finally {
    await schoolTenant.cleanup();
    await collegeTenant.cleanup();
  }
});

test("3A-3: Institution Admin cannot modify Educational Division via UI or API, and /admin/divisions is strictly read-only", async () => {
  const tenant = await seedSyntheticTenant("NOEDIT", "SCHOOL");
  try {
    const defDiv = await ensureAuthoritativeInstitutionDivision({
      institutionId: tenant.institutionId,
      institutionName: tenant.name,
      institutionSlug: tenant.slug,
      institutionType: "SCHOOL",
      divisionType: "SCHOOL",
    });

    // POST /api/admin/divisions blocked with 403
    const createRes = await postDivisionsRoute(
      await makeSignedRequest(tenant.sessionPayload, "/api/admin/divisions", {
        method: "POST",
        body: { name: "Unauthorized Wing", type: "COLLEGE" },
      })
    );
    assert.equal(createRes.status, 403);
    const createJson = await createRes.json();
    assert.equal(createJson.code, "DIVISION_SUPER_ADMIN_ONLY");

    // PATCH /api/admin/divisions blocked with 403
    const patchRes = await patchDivisionsRoute(
      await makeSignedRequest(tenant.sessionPayload, "/api/admin/divisions", {
        method: "PATCH",
        body: { id: defDiv.id, type: "COLLEGE", name: "Changed" },
      })
    );
    assert.equal(patchRes.status, 403);

    // DELETE /api/admin/divisions blocked with 403
    const delRes = await deleteDivisionsRoute(
      await makeSignedRequest(
        tenant.sessionPayload,
        `/api/admin/divisions?id=${defDiv.id}`,
        { method: "DELETE" }
      )
    );
    assert.equal(delRes.status, 403);

    // /api/admin/divisions/[id] PATCH & DELETE blocked with 403
    const patchIdRes = await patchDivisionByIdRoute(
      await makeSignedRequest(tenant.sessionPayload, `/api/admin/divisions/${defDiv.id}`, {
        method: "PATCH",
        body: { type: "COLLEGE" },
      }),
      { params: Promise.resolve({ id: defDiv.id }) }
    );
    assert.equal(patchIdRes.status, 403);

    const delIdRes = await deleteDivisionByIdRoute(
      await makeSignedRequest(tenant.sessionPayload, `/api/admin/divisions/${defDiv.id}`, {
        method: "DELETE",
      }),
      { params: Promise.resolve({ id: defDiv.id }) }
    );
    assert.equal(delIdRes.status, 403);

    // Settings POST ignores type / institutionType override attempts
    const settingsPostRes = await postSettingsRoute(
      await makeSignedRequest(tenant.sessionPayload, "/api/admin/settings", {
        method: "POST",
        body: {
          name: tenant.name,
          type: "COLLEGE",
          institutionType: "COLLEGE",
          defaultDivisionType: "COLLEGE",
        },
      })
    );
    assert.equal(settingsPostRes.status, 200);
    const reloadedSettings = await getSettingsRoute(
      await makeSignedRequest(tenant.sessionPayload, "/api/admin/settings")
    );
    const reloadedJson = await reloadedSettings.json();
    assert.equal(reloadedJson.data.institutionType, "SCHOOL");

    // Verify UI source files remove Institution Admin division selector and write controls
    const root = process.cwd();
    const switcherSrc = fs.readFileSync(path.join(root, "components/layout/DivisionSwitcher.tsx"), "utf8");
    const divPageSrc = fs.readFileSync(path.join(root, "app/admin/divisions/page.tsx"), "utf8");
    const divStoreSrc = fs.readFileSync(path.join(root, "lib/division-store.tsx"), "utf8");
    const sidebarSrc = fs.readFileSync(path.join(root, "components/layout/AdminSidebar.tsx"), "utf8");
    const createSaSrc = fs.readFileSync(path.join(root, "components/super-admin/create-institution-form.tsx"), "utf8");
    const editSaSrc = fs.readFileSync(path.join(root, "components/super-admin/edit-institution-form.tsx"), "utf8");

    assert.ok(!switcherSrc.includes("ChevronDown"), "Institution Admin header must not render division selector dropdown");
    assert.ok(!switcherSrc.includes("handleSelect"), "DivisionSwitcher must be read-only");
    assert.ok(divPageSrc.includes("Managed by Super Admin"), "/admin/divisions must show read-only Super Admin notice");
    assert.ok(!divPageSrc.includes("Add Division"), "/admin/divisions must not offer Add Division button");
    assert.ok(!divPageSrc.includes("Create Division"), "/admin/divisions must not include division creation modal");
    assert.ok(!divStoreSrc.includes("writeCookie("), "DivisionProvider must not persist client cookie division overrides");
    assert.ok(sidebarSrc.includes("{terms.staffNav}"), "AdminSidebar must use dynamic staff terminology instead of hardcoded Teachers");
    assert.ok(createSaSrc.includes('name="divisionType"'), "Super Admin CreateInstitutionForm must expose Educational Division selection");
    assert.ok(editSaSrc.includes('name="divisionType"'), "Super Admin EditInstitutionForm must expose Educational Division selection");
  } finally {
    await tenant.cleanup();
  }
});

test("3A-4, 3A-5 & 3A-6: Super Admin configuration persists across reloads and existing divisions retain records", async () => {
  const tenant = await seedSyntheticTenant("SACFG", "SCHOOL");
  try {
    // Super Admin initially configures School + Higher Secondary
    const firstDiv = await ensureAuthoritativeInstitutionDivision({
      institutionId: tenant.institutionId,
      institutionName: tenant.name,
      institutionSlug: tenant.slug,
      institutionType: "SCHOOL",
      divisionType: "HIGHER_SECONDARY",
    });
    assert.equal(firstDiv.type, "HIGHER_SECONDARY");
    assert.equal(firstDiv.isDefault, true);

    // Reload context (including with a stale sst_active_division cookie pointing elsewhere)
    const fakeId = crypto.randomUUID();
    const divRes = await getDivisionsRoute(
      await makeSignedRequest(tenant.sessionPayload, "/api/admin/divisions", {
        cookies: { sst_active_division: fakeId },
      })
    );
    assert.equal(divRes.status, 200);
    const divJson = await divRes.json();
    assert.equal(divJson.authoritativeDivisionId, firstDiv.id);
    assert.equal(divJson.managedBy, "SUPER_ADMIN");

    // Pre-existing institution data: attach a class record so we prove retention during subsequent Super Admin edit
    const ayId = crypto.randomUUID();
    await db.academicYear.create({
      data: {
        id: ayId,
        institutionId: tenant.institutionId,
        name: "2026-27",
        startDate: new Date("2026-06-01T00:00:00.000Z"),
        endDate: new Date("2027-05-31T00:00:00.000Z"),
        status: "ACTIVE",
      },
    });
    await db.$executeRawUnsafe(
      `INSERT INTO courses (id, "institutionId", code, name, department, "totalSemesters", "createdAt", "updatedAt", status)
       VALUES ($1, $2, 'GEN-HS', 'Higher Secondary Stream', 'General', 2, NOW(), NOW(), 'ACTIVE')`,
      crypto.randomUUID(),
      tenant.institutionId
    );
    await db.class.create({
      data: {
        id: crypto.randomUUID(),
        institutionId: tenant.institutionId,
        academicYearId: ayId,
        divisionId: firstDiv.id,
        code: "CLS-12-SCI",
        name: "Class 12 Science",
      },
    });

    // Simulate Super Admin updating institution to SCHOOL + MONTESSORI
    const updatedDiv = await ensureAuthoritativeInstitutionDivision({
      institutionId: tenant.institutionId,
      institutionName: tenant.name,
      institutionSlug: tenant.slug,
      institutionType: "SCHOOL",
      divisionType: "MONTESSORI",
      category: "Montessori",
    });
    invalidateAdminSettingsProfileCache(tenant.institutionId);

    assert.equal(updatedDiv.type, "MONTESSORI");
    assert.equal(updatedDiv.isDefault, true);

    // Existing HIGHER_SECONDARY division & class record remain intact (historical configuration retained)
    const retainedOldDiv = await db.institutionDivision.findUnique({ where: { id: firstDiv.id } });
    assert.ok(retainedOldDiv);
    assert.equal(retainedOldDiv.type, "HIGHER_SECONDARY");
    assert.equal(await db.class.count({ where: { institutionId: tenant.institutionId, divisionId: firstDiv.id } }), 1);

    // Authenticated context & settings reflect MONTESSORI immediately on refresh
    const ctx = await resolveAdminContext(
      await makeSignedRequest(tenant.sessionPayload, "/api/admin/settings")
    );
    assert.equal(ctx.defaultDivisionType, "MONTESSORI");
    assert.equal(ctx.institutionType, "SCHOOL");

    const defaultSummary = await getDefaultInstitutionDivisionSummary(tenant.institutionId);
    assert.equal(defaultSummary?.type, "MONTESSORI");
  } finally {
    await db.class.deleteMany({ where: { institutionId: tenant.institutionId } }).catch(() => {});
    await db.course.deleteMany({ where: { institutionId: tenant.institutionId } }).catch(() => {});
    await db.academicYear.deleteMany({ where: { institutionId: tenant.institutionId } }).catch(() => {});
    await tenant.cleanup();
  }
});

test("3A-7: Institution isolation blocks cross-institution URL query and header manipulation", async () => {
  const alpha = await seedSyntheticTenant("ISO1", "SCHOOL");
  const beta = await seedSyntheticTenant("ISO2", "COLLEGE");

  try {
    const betaDiv = await ensureAuthoritativeInstitutionDivision({
      institutionId: beta.institutionId,
      institutionName: beta.name,
      institutionSlug: beta.slug,
      institutionType: "COLLEGE",
      divisionType: "COLLEGE",
    });

    // Alpha admin attempts ?institutionId=beta via URL parameter -> rejected (403 ForbiddenError)
    await assert.rejects(
      async () =>
        resolveAdminContext(
          await makeSignedRequest(
            alpha.sessionPayload,
            `/api/admin/settings?institutionId=${beta.institutionId}`
          )
        ),
      /Cross-institution administrative access is forbidden/
    );

    // Alpha admin attempts x-institution-id header spoofing -> rejected
    await assert.rejects(
      async () =>
        resolveAdminContext(
          await makeSignedRequest(alpha.sessionPayload, "/api/admin/settings", {
            headers: { "x-institution-id": beta.institutionId },
          })
        ),
      /Cross-institution administrative access is forbidden/
    );

    // Alpha admin attempts ?divisionId=<betaDiv> via URL parameter -> rejected
    await assert.rejects(
      async () =>
        resolveDivisionContext(
          await makeSignedRequest(
            alpha.sessionPayload,
            `/api/admin/dashboard?divisionId=${betaDiv.id}`
          )
        ),
      /Division does not belong to the verified institution/
    );
  } finally {
    await alpha.cleanup();
    await beta.cleanup();
  }
});

test("3A-8: Unsupported institution and educational division combinations are rejected server-side", () => {
  assert.deepEqual(getAllowedDivisionTypesForInstitution("COLLEGE"), ["COLLEGE"]);
  assert.deepEqual(getAllowedDivisionTypesForInstitution("SCHOOL"), [
    "SCHOOL",
    "HIGHER_SECONDARY",
    "MONTESSORI",
  ]);
  assert.deepEqual(getAllowedDivisionTypesForInstitution("ACADEMY"), ["ACADEMY"]);

  assert.equal(getDefaultDivisionTypeForInstitution("SCHOOL", "Montessori"), "MONTESSORI");
  assert.equal(getDefaultDivisionTypeForInstitution("COLLEGE"), "COLLEGE");

  const invalidPairs: Array<[string, string]> = [
    ["COLLEGE", "SCHOOL"],
    ["COLLEGE", "MONTESSORI"],
    ["COLLEGE", "HIGHER_SECONDARY"],
    ["SCHOOL", "COLLEGE"],
    ["SCHOOL", "ACADEMY"],
    ["ACADEMY", "SCHOOL"],
    ["ACADEMY", "COLLEGE"],
    ["SCHOOL", "UNKNOWN_DIV"],
  ];

  for (const [instType, divType] of invalidPairs) {
    const check = validateInstitutionDivisionCombination(instType, divType);
    assert.equal(check.valid, false, `${instType} + ${divType} should be rejected`);
    assert.ok(check.error);
  }

  assert.equal(validateInstitutionDivisionCombination("SCHOOL", "MONTESSORI").valid, true);
  assert.equal(validateInstitutionDivisionCombination("SCHOOL", "HIGHER_SECONDARY").valid, true);
  assert.equal(validateInstitutionDivisionCombination("COLLEGE", "COLLEGE").valid, true);
});

test("3A-9: Teacher and Student portal routing and School/College portal gates remain intact", async () => {
  assert.equal(getPortalRedirectTarget("STUDENT", "STUDENT"), null);
  assert.equal(getPortalRedirectTarget("TEACHER", "STUDENT"), "/dashboard");
  assert.equal(getPortalRedirectTarget("PARENT", "PARENT"), null);

  // School student can access school-only portal routes
  const schoolAuth = await requireSchoolPortalPageWithDeps("STUDENT", {
    connection: async () => {},
    getSession: async () => ({
      userId: "u1",
      role: "STUDENT",
      passwordSig: "sig-ok",
    }),
    findUserById: async () => ({
      id: "u1",
      email: "s@school.test",
      fullName: "Student One",
      role: "STUDENT",
      institutionId: "inst-1",
      isActive: true,
      status: "ACTIVE",
      passwordHash: "hash",
    }),
    computePasswordSignature: () => "sig-ok",
    getInstitutionTypeById: async () => "SCHOOL",
    redirect: ((url: string) => {
      throw new Error(`REDIRECT:${url}`);
    }) as any,
  });
  assert.equal(schoolAuth.institutionId, "inst-1");

  // College student hitting school-only route is redirected to /student/dashboard
  await assert.rejects(
    () =>
      requireSchoolPortalPageWithDeps("STUDENT", {
        connection: async () => {},
        getSession: async () => ({
          userId: "u2",
          role: "STUDENT",
          passwordSig: "sig-ok",
        }),
        findUserById: async () => ({
          id: "u2",
          email: "s@college.test",
          fullName: "Student Two",
          role: "STUDENT",
          institutionId: "inst-2",
          isActive: true,
          status: "ACTIVE",
          passwordHash: "hash",
        }),
        computePasswordSignature: () => "sig-ok",
        getInstitutionTypeById: async () => "COLLEGE",
        redirect: ((url: string) => {
          throw new Error(`REDIRECT:${url}`);
        }) as any,
      }),
    /REDIRECT:\/student\/dashboard/
  );

  // Teacher School route allows SCHOOL and redirects COLLEGE to /campus/[slug]/teacher
  const teacherSchoolSession = await requireSchoolTeacherPageWithDeps("demo-school", {
    connection: async () => {},
    getTeacherSession: async () => ({ institution: { type: "SCHOOL" } }),
    redirect: ((url: string) => {
      throw new Error(`REDIRECT:${url}`);
    }) as any,
  });
  assert.equal(teacherSchoolSession.institution?.type, "SCHOOL");

  await assert.rejects(
    () =>
      requireSchoolTeacherPageWithDeps("demo-college", {
        connection: async () => {},
        getTeacherSession: async () => ({ institution: { type: "COLLEGE" } }),
        redirect: ((url: string) => {
          throw new Error(`REDIRECT:${url}`);
        }) as any,
      }),
    /REDIRECT:\/campus\/demo-college\/teacher/
  );
});
