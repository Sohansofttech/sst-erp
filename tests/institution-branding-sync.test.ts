import assert from "node:assert/strict";
import { test } from "node:test";
import Module from "node:module";
import { NextResponse } from "next/server";
import db from "../lib/db";
import { DEFAULT_INSTITUTION_THEME } from "../lib/theme-utils";
import {
  saveInstitutionBranding,
  validateBrandingLogoUrl,
} from "../lib/services/institution-branding.service";

const routeState: {
  writeAllowed: boolean;
  savedInput: unknown;
  saveCalls: number;
} = { writeAllowed: true, savedInput: null, saveCalls: 0 };

const routeBranding = {
  institutionId: "tenant-route",
  displayName: "Route Institute",
  code: "ROUTE",
  slug: "route",
  logoUrl: null,
  primaryColor: DEFAULT_INSTITUTION_THEME.sidebarBackground,
  secondaryColor: DEFAULT_INSTITUTION_THEME.primaryButtonColor,
  themeConfig: DEFAULT_INSTITUTION_THEME,
};

const originalLoad = (Module as any)._load;
(Module as any)._load = function (request: string, parent: unknown, isMain: boolean) {
  if (request === "@/lib/security/admin-auth") {
    return {
      resolveAdminContext: async () => ({
        institutionId: routeBranding.institutionId,
        institutionName: routeBranding.displayName,
      }),
      handleAdminApiError: (error: Error & { status?: number }) =>
        NextResponse.json(
          { success: false, error: error.message },
          { status: error.status ?? 500 },
        ),
    };
  }
  if (request === "@/lib/security/support-access") {
    return {
      requireReadReq: async () => {},
      requireWriteReq: async () => {
        if (!routeState.writeAllowed) {
          throw Object.assign(new Error("Forbidden"), { status: 403 });
        }
      },
    };
  }
  if (request === "@/lib/services/institution-branding.service") {
    return {
      resolveInstitutionBranding: async () => routeBranding,
      saveInstitutionBranding: async (input: unknown) => {
        routeState.saveCalls += 1;
        routeState.savedInput = input;
        const themeConfig = (input as { themeConfig: typeof DEFAULT_INSTITUTION_THEME }).themeConfig;
        return { ...routeBranding, themeConfig };
      },
      resetInstitutionBrandingTheme: async () => routeBranding,
    };
  }
  return originalLoad.call(this, request, parent, isMain);
};

let themeRoute: typeof import("../app/api/admin/settings/theme/route");
try {
  themeRoute = require("../app/api/admin/settings/theme/route");
} finally {
  (Module as any)._load = originalLoad;
}

const teacherSession = {
  institution: { id: routeBranding.institutionId, name: routeBranding.displayName, code: "ROUTE", slug: "route-campus" },
  user: { id: "teacher-1" },
  teacher: { id: "teacher-record-1" },
  profile: {
    email: "teacher@example.test",
    fullName: "Test Teacher",
    employeeCode: "T-1",
    designation: "Teacher",
    departmentName: "Science",
  },
};
const teacherRouteOriginalLoad = (Module as any)._load;
(Module as any)._load = function (request: string, parent: unknown, isMain: boolean) {
  if (request === "@/lib/auth/teacher-session") {
    return {
      getTeacherSession: async (slug: string) =>
        slug === "route-campus" ? teacherSession : null,
    };
  }
  if (request === "@/lib/services/institution-branding.service") {
    return { resolveInstitutionBranding: async () => routeBranding };
  }
  return teacherRouteOriginalLoad.call(this, request, parent, isMain);
};
let teacherMeRoute: typeof import("../app/api/campus/[slug]/auth/me/route");
try {
  teacherMeRoute = require("../app/api/campus/[slug]/auth/me/route");
} finally {
  (Module as any)._load = teacherRouteOriginalLoad;
}

test("institution admin theme update persists through the branding service", async () => {
  routeState.writeAllowed = true;
  routeState.saveCalls = 0;
  routeState.savedInput = null;
  const updatedTheme = {
    ...DEFAULT_INSTITUTION_THEME,
    sidebarBackground: "#1E3A8A",
    workspaceBackground: "#F1F5F9",
  };
  const request = new Request("http://localhost/api/admin/settings/theme", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(updatedTheme),
  });

  test("faculty session route returns current tenant-scoped branding", async () => {
    const request = new Request("http://localhost/api/campus/route-campus/auth/me");
    const response = await teacherMeRoute.GET(request as never, {
      params: Promise.resolve({ slug: "route-campus" }),
    });
    const payload = await response.json();

    assert.equal(response.status, 200);
    assert.equal(payload.data.session.role, "TEACHER");
    assert.equal(payload.data.branding.institutionId, routeBranding.institutionId);
    assert.deepEqual(payload.data.branding.themeConfig, routeBranding.themeConfig);
  });

  const response = await themeRoute.POST(request as never);
  const payload = await response.json();

  assert.equal(response.status, 200);
  assert.equal(routeState.saveCalls, 1);
  assert.equal((routeState.savedInput as { institutionId: string }).institutionId, "tenant-route");
  assert.deepEqual(payload.theme, updatedTheme);
});

test("unauthorized theme updates stop before branding persistence", async () => {
  routeState.writeAllowed = false;
  routeState.saveCalls = 0;
  const request = new Request("http://localhost/api/admin/settings/theme", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(DEFAULT_INSTITUTION_THEME),
  });

  const response = await themeRoute.POST(request as never);

  assert.equal(response.status, 403);
  assert.equal(routeState.saveCalls, 0);
});

test("logo persistence rejects local data URLs and accepts public HTTP URLs", () => {
  assert.throws(
    () => validateBrandingLogoUrl("data:image/png;base64,ZmFrZQ=="),
    /Base64 logo uploads are not supported/,
  );
  assert.equal(
    validateBrandingLogoUrl("https://cdn.example.test/logo.png"),
    "https://cdn.example.test/logo.png",
  );
});

test("branding service persists and resolves the full institution theme", async () => {
  const alphaId = "44444444-4444-4444-8444-444444444444";
  const betaId = "55555555-5555-4555-8555-555555555555";
  const originals = {
    institution: (db as any).institution,
    institutionBranding: (db as any).institutionBranding,
    platformInstitution: (db as any).platformInstitution,
    $queryRaw: (db as any).$queryRaw,
    $transaction: (db as any).$transaction,
  };
  const institution = {
    id: alphaId,
    name: "Alpha Institute",
    code: "ALPHA",
    slug: "alpha",
    logoUrl: null,
  };
  const betaInstitution = {
    id: betaId,
    name: "Beta Institute",
    code: "BETA",
    slug: "beta",
    logoUrl: null,
  };
  const institutions = new Map([
    [alphaId, institution],
    [betaId, betaInstitution],
  ]);
  const storedBrandings = new Map<string, Record<string, unknown>>();
  const storedThemes = new Map<string, unknown>();

  const transaction = {
    institution: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        institutions.get(where.id) || null,
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Record<string, unknown>;
      }) => Object.assign(institutions.get(where.id)!, data),
    },
    institutionBranding: {
      upsert: async ({
        where,
        update,
        create,
      }: {
        where: { institutionId: string };
        update: Record<string, unknown>;
        create: Record<string, unknown>;
      }) => {
        const current = storedBrandings.get(where.institutionId);
        const next = { ...(current || create), ...update };
        storedBrandings.set(where.institutionId, next);
        return next;
      },
    },
    platformInstitution: {
      findUnique: async () => null,
      update: async () => null,
    },
    platformSetting: {
      upsert: async ({
        where,
        update,
        create,
      }: {
        where: { key: string };
        update: { value: unknown };
        create: { value: unknown };
      }) => {
        storedThemes.set(where.key, update.value ?? create.value);
      },
    },
  };

  (db as any).institution = {
    findUnique: async ({ where }: { where: { id: string } }) =>
      institutions.get(where.id) || null,
    update: async () => institution,
  };
  (db as any).institutionBranding = {
    findUnique: async ({ where }: { where: { institutionId: string } }) =>
      storedBrandings.get(where.institutionId) || null,
  };
  (db as any).platformInstitution = { findUnique: async () => null };
  (db as any).$queryRaw = async (_query: TemplateStringsArray, settingKey: string) => {
    const theme = storedThemes.get(settingKey);
    return theme ? [{ value: theme }] : [];
  };
  (db as any).$transaction = async (callback: (tx: typeof transaction) => Promise<unknown>) =>
    callback(transaction);

  try {
    const themeConfig = {
      ...DEFAULT_INSTITUTION_THEME,
      sidebarBackground: "#581C87",
      primaryButtonColor: "#D97706",
      activeSidebarNav: "#D97706",
      chartPalette: ["#581C87", "#D97706", "#2563EB", "#059669", "#DC2626"],
    };
    const saved = await saveInstitutionBranding({
      institutionId: alphaId,
      displayName: "Alpha Academy",
      themeConfig,
    });

    const betaTheme = {
      ...DEFAULT_INSTITUTION_THEME,
      sidebarBackground: "#1E3A8A",
      primaryButtonColor: "#10B981",
    };
    const savedBeta = await saveInstitutionBranding({
      institutionId: betaId,
      displayName: "Beta Academy",
      themeConfig: betaTheme,
    });

    assert.equal(storedBrandings.get(alphaId)?.displayName, "Alpha Academy");
    assert.equal(storedBrandings.get(betaId)?.displayName, "Beta Academy");
    assert.deepEqual(storedThemes.get(`theme:${alphaId}`), themeConfig);
    assert.deepEqual(storedThemes.get(`theme:${betaId}`), betaTheme);
    assert.equal(saved.displayName, "Alpha Academy");
    assert.deepEqual(saved.themeConfig, themeConfig);
    assert.equal(saved.primaryColor, themeConfig.sidebarBackground);
    assert.equal(saved.secondaryColor, themeConfig.primaryButtonColor);
    assert.equal(savedBeta.displayName, "Beta Academy");
    assert.deepEqual(savedBeta.themeConfig, betaTheme);
    assert.notDeepEqual(saved.themeConfig, savedBeta.themeConfig);
  } finally {
    (db as any).institution = originals.institution;
    (db as any).institutionBranding = originals.institutionBranding;
    (db as any).platformInstitution = originals.platformInstitution;
    (db as any).$queryRaw = originals.$queryRaw;
    (db as any).$transaction = originals.$transaction;
  }
});
