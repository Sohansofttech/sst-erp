import assert from "node:assert/strict";
import Module from "node:module";
import { test } from "node:test";
import {
  isSuperAdminNavigationItemActive,
  superAdminNavigation,
} from "../components/super-admin/navigation-items";

test("institution onboarding and management have distinct active sidebar entries", () => {
  const sidebarItems = superAdminNavigation.filter(
    (item) => !("showInSidebar" in item && item.showInSidebar === false),
  );
  const combinedItem = sidebarItems.find(
    (item) => item.href === "/super-admin/institutions",
  );

  assert.equal(combinedItem?.label, "Institution Management");
  assert.equal(
    sidebarItems.filter((item) => item.href === "/super-admin/institutions").length,
    1,
  );
  assert.ok(sidebarItems.some((item) => item.href === "/super-admin/onboarding"));
  assert.ok(superAdminNavigation.some((item) => item.section === "onboarding"));

  for (const pathname of [
    "/super-admin/institutions",
    "/super-admin/institutions/example",
  ]) {
    const activeItems = sidebarItems.filter((item) =>
      isSuperAdminNavigationItemActive(pathname, item.href),
    );
    assert.deepEqual(activeItems.map((item) => item.label), [
      "Institution Management",
    ]);
  }
  assert.deepEqual(
    sidebarItems.filter((item) => isSuperAdminNavigationItemActive("/super-admin/onboarding", item.href)).map((item) => item.label),
    ["Institution Onboarding"],
  );
});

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
        platformSetting: { findUnique: async () => ({ value: "first" }) },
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
      assert.doesNotMatch(rendered, /Copy Portal URL|CopyPortalUrlButton/);
      assert.match(rendered, /Open Institution Portal/);
      assert.match(rendered, /Manage Domain/);
      assert.match(rendered, /Archive Institution/);
      if (id === "first") assert.match(rendered, /First Division/);
      else assert.match(rendered, /No educational divisions registered/);
      if (id === "first") {
        assert.match(rendered, /sa-institution-default-badge/);
        assert.doesNotMatch(rendered, /Set as Default Portal/);
        assert.match(rendered, /Suspend Institution/);
      } else {
        assert.match(rendered, /Set as Default Portal/);
      }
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
    if (request === "next/navigation") return {
      usePathname: () => "/super-admin/institutions",
      useRouter: () => ({ push: () => {} }),
    };
    if (request === "next/link" || request === "next/image") return { __esModule: true, default: () => null };
    if (request === "lucide-react") return new Proxy({}, { get: () => () => null });
    if (request === "@/components/super-admin/logout-button") return { LogoutButton: () => null };
    return Reflect.apply(originalLoad, this, [request, ...args]);
  });

  try {
    const { SuperAdminShell } = await import("../components/super-admin/super-admin-shell");
    const { superAdminNavigation } = await import("../components/super-admin/navigation-items");
    const rendered = JSON.stringify(SuperAdminShell({ children: null, userEmail: "admin@example.com" }));
    const hiddenSections = [
      "support-access",
      "subscription-plans",
      "billing",
      "domains",
      "users",
    ];
    for (const item of superAdminNavigation) {
      if (
        ("showInSidebar" in item && item.showInSidebar === false) ||
        (item.section && hiddenSections.includes(item.section))
      ) {
        assert.ok(!rendered.includes(item.href), `${item.href} should be hidden`);
      } else {
        assert.ok(rendered.includes(item.href), `${item.href} should be visible`);
      }
    }
    for (const section of hiddenSections) {
      assert.ok(superAdminNavigation.some((item) => item.section === section));
    }
  } finally {
    Reflect.set(Module, "_load", originalLoad);
  }
});

test("institution edit form retains its save action and field groups", async () => {
  const originalLoad = Reflect.get(Module, "_load");
  const submittedAction = async () => {};
  Reflect.set(Module, "_load", function (this: unknown, request: string, ...args: unknown[]) {
    if (request === "react") {
      return {
        useActionState: () => [{ error: null, success: null }, submittedAction, false],
        useState: (initial: unknown) => [initial, () => {}],
      };
    }
    if (request === "@/components/shared/BrandLoadingScreen") return { InlineBrandSpinner: () => null };
    if (request === "@/app/super-admin/(protected)/institutions/actions") return { editInstitution: submittedAction };
    if (request === "@/lib/institution-type-config") return { schoolCategories: ["Primary", "Secondary"] };
    return Reflect.apply(originalLoad, this, [request, ...args]);
  });

  try {
    const { EditInstitutionForm } = await import("../components/super-admin/edit-institution-form");
    const form = EditInstitutionForm({
      institution: {
        id: "institution-id",
        name: "Example College",
        code: "EX",
        slug: "example-college",
        type: "COLLEGE",
        category: "University",
        email: "office@example.edu",
        phone: "1234567890",
        address: "Main Road",
        city: "Example City",
        state: "Example State",
        postalCode: "12345",
        country: "India",
        website: "https://example.edu",
      },
    });
    const rendered = JSON.stringify(form);

    assert.equal(form.props.action, submittedAction);
    for (const text of ["Institution identity", "Institution configuration", "Contact information", "Address", "Cancel", "Save changes"]) {
      assert.ok(rendered.includes(text), `${text} should be rendered`);
    }
    for (const field of ["name", "code", "slug", "type", "category", "email", "phone", "address", "city", "state", "postalCode", "country", "website"]) {
      assert.ok(rendered.includes(`"name":"${field}"`), `${field} field should be preserved`);
    }
  } finally {
    Reflect.set(Module, "_load", originalLoad);
  }
});
