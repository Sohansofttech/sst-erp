import assert from "node:assert/strict";
import Module from "node:module";
import { test } from "node:test";

test("institution details require Super Admin authorization but not support access", async () => {
  const originalLoad = Reflect.get(Module, "_load");
  let authorized = true;
  const institutionQueries: string[] = [];
  const divisionQueries: string[] = [];
  let supportChecks = 0;
  const institutions: Record<string, { id: string; name: string }> = {
    first: { id: "first", name: "First Institution" },
    second: { id: "second", name: "Second Institution" },
  };

  Reflect.set(Module, "_load", function (this: unknown, request: string, ...args: unknown[]) {
    if (request === "server-only") return {};
    if (request === "next/server") return { connection: async () => {} };
    if (request === "next/navigation") return { notFound: () => { throw new Error("not found"); } };
    if (request === "next/link") return { __esModule: true, default: () => null };
    if (request === "@/lib/super-admin/require-super-admin") {
      return { requireSuperAdmin: async () => {
        if (!authorized) throw new Error("Super Admin access is required.");
        return { id: "admin", developmentMode: false };
      } };
    }
    if (request === "@/lib/security/support-access") {
      return { assertSupportAccess: async () => { supportChecks++; throw new Error("No support access"); }, SUPPORT_READ: "READ" };
    }
    if (request === "@/lib/super-admin/prisma") {
      return { prisma: {
        platformInstitution: { findUnique: async ({ where }: { where: { id: string } }) => {
          institutionQueries.push(where.id);
          const institution = institutions[where.id];
          return institution ? {
            ...institution, code: institution.id, slug: institution.id, type: "SCHOOL",
            status: "ACTIVE", createdAt: new Date("2026-01-01"), archivedAt: null,
            invitations: [], memberships: [], subscriptions: [], usageMetrics: [],
            featureOverrides: [], auditLogs: [], domains: [],
          } : null;
        } },
        platformFeature: { findMany: async () => [] },
        platformSetting: { findUnique: async () => null },
        institutionDivision: { findMany: async ({ where, ...query }: { where: { institutionId: string }; include?: unknown }) => {
          divisionQueries.push(where.institutionId);
          assert.equal(query.include, undefined, "Unused relation counts must not join mismatched database types");
          return where.institutionId === "first"
            ? [{ id: "division-1", name: "First Division", code: "D1", slug: "first", type: "SCHOOL", status: "ACTIVE", isDefault: true }]
            : [];
        } },
      } };
    }
    if (request === "@/lib/super-admin/institution-portal") return { getInstitutionPortalUrl: () => "/portal" };
    if (request === "../actions") return {};
    if (request.startsWith("@/components/super-admin/")) {
      return new Proxy({}, { get: () => () => null });
    }
    return Reflect.apply(originalLoad, this, [request, ...args]);
  });

  try {
    const { default: InstitutionDetailsPage } = await import("../app/super-admin/(protected)/institutions/[id]/page");
    for (const id of ["first", "second"]) {
      const page = await InstitutionDetailsPage({ params: Promise.resolve({ id }) });
      const rendered = JSON.stringify(page);
      assert.match(rendered, new RegExp(institutions[id].name));
      assert.doesNotMatch(rendered, new RegExp(institutions[id === "first" ? "second" : "first"].name));
      if (id === "first") assert.match(rendered, /First Division/);
      else assert.match(rendered, /No educational divisions registered/);
    }
    assert.deepEqual(institutionQueries, ["first", "second"]);
    assert.deepEqual(divisionQueries, ["first", "second"]);
    assert.equal(supportChecks, 0);

    authorized = false;
    await assert.rejects(InstitutionDetailsPage({ params: Promise.resolve({ id: "first" }) }), /Super Admin access is required/);
    assert.deepEqual(institutionQueries, ["first", "second"]);

    authorized = true;
    await assert.rejects(InstitutionDetailsPage({ params: Promise.resolve({ id: "missing" }) }), /not found/);
    assert.deepEqual(divisionQueries, ["first", "second"]);
  } finally {
    Reflect.set(Module, "_load", originalLoad);
  }
});

test("sidebar hides selected sections without removing their module routes", async () => {
  const originalLoad = Reflect.get(Module, "_load");
  Reflect.set(Module, "_load", function (this: unknown, request: string, ...args: unknown[]) {
    if (request === "react") return { useState: (initial: unknown) => [initial, () => {}] };
    if (request === "next/navigation") return { usePathname: () => "/super-admin/institutions" };
    if (request === "next/link" || request === "next/image") return { __esModule: true, default: () => null };
    if (request === "lucide-react") return new Proxy({}, { get: () => () => null });
    if (request === "@/components/super-admin/logout-button") return { LogoutButton: () => null };
    return Reflect.apply(originalLoad, this, [request, ...args]);
  });

  try {
    const { SuperAdminShell } = await import("../components/super-admin/super-admin-shell");
    const { superAdminNavigation } = await import("../components/super-admin/navigation-items");
    const rendered = JSON.stringify(SuperAdminShell({ children: null, userEmail: "admin@example.com" }));
    const hiddenSections = ["support-access", "modules", "settings"];
    for (const item of superAdminNavigation) {
      if (item.section && hiddenSections.includes(item.section)) {
        assert.ok(!rendered.includes(item.label));
      } else {
        assert.ok(rendered.includes(item.label));
      }
    }
    for (const section of hiddenSections) {
      assert.ok(superAdminNavigation.some((item) => item.section === section));
    }
  } finally {
    Reflect.set(Module, "_load", originalLoad);
  }
});
