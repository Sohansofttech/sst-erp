import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import Module from "node:module";
import { resolve } from "node:path";
import { test } from "node:test";
import {
  isSuperAdminNavigationItemActive,
  superAdminNavigation,
} from "../components/super-admin/navigation-items";
import { assertInstitutionIsNotProtected, isProtectedApplicationInstitutionId } from "../lib/super-admin/protected-institutions";
import { DeletionDependencyQueryError, getDeletionDependencyDiagnostic, getDeletionDependencyFailure, reconcileInstitutionRegistries } from "../lib/super-admin/deletion-dependencies";

test("institution onboarding remains routed inside one combined sidebar destination", () => {
  const sidebarItems = superAdminNavigation.filter(
    (item) => !("showInSidebar" in item && item.showInSidebar === false),
  );
  const combinedItem = sidebarItems.find(
    (item) => item.href === "/super-admin/institutions",
  );

  assert.equal(combinedItem?.label, "Institution Management & Onboarding");
  assert.equal(
    sidebarItems.filter((item) => item.href === "/super-admin/institutions").length,
    1,
  );
  assert.ok(!sidebarItems.some((item) => item.href === "/super-admin/onboarding"));
  assert.ok(superAdminNavigation.some((item) => item.section === "onboarding"));

  for (const pathname of [
    "/super-admin/institutions",
    "/super-admin/institutions/example",
  ]) {
    const activeItems = sidebarItems.filter((item) =>
      isSuperAdminNavigationItemActive(pathname, item.href),
    );
    assert.deepEqual(activeItems.map((item) => item.label), [
      "Institution Management & Onboarding",
    ]);
  }
  assert.deepEqual(
    sidebarItems.filter((item) => isSuperAdminNavigationItemActive("/super-admin/onboarding", item.href)).map((item) => item.label),
    [],
  );
});

test("Super Admin sidebar defers pathname-dependent active markup until after hydration", () => {
  const shell = readFileSync(resolve(process.cwd(), "components/super-admin/super-admin-shell.tsx"), "utf8");
  assert.match(shell, /useSyncExternalStore\(\s*subscribeToHydration,\s*getClientHydrationSnapshot,\s*getServerHydrationSnapshot/);
  assert.match(shell, /const hydratedPathname = isHydrated \? pathname : null/);
  assert.match(shell, /hydratedPathname !== null && isSuperAdminNavigationItemActive\(hydratedPathname, href\)/);
  assert.doesNotMatch(shell, /suppressHydrationWarning/);
});

test("safe deletion is a direct authenticated mutation with typed confirmation and a transactional audit", async () => {
  const actions = readFileSync(resolve(process.cwd(), "app/super-admin/(protected)/[section]/actions.ts"), "utf8");
  const workflow = readFileSync(resolve(process.cwd(), "lib/super-admin/deletion-workflow.ts"), "utf8");
  const foreignKeyInspector = readFileSync(resolve(process.cwd(), "lib/super-admin/deletion-foreign-keys.ts"), "utf8");
  const page = readFileSync(resolve(process.cwd(), "app/super-admin/(protected)/[section]/page.tsx"), "utf8");
  const institutionLoader = readFileSync(resolve(process.cwd(), "lib/super-admin/deletion-institutions.ts"), "utf8");
  const deletionPanel = readFileSync(resolve(process.cwd(), "components/super-admin/safe-deletion-panel.tsx"), "utf8");
  assert.match(actions, /export async function deleteInstitution\(formData: FormData\)/);
  assert.doesNotMatch(actions, /export async function (?:requestInstitutionDeletion|approveAndDeleteInstitution)\(/);
  const actionStart = actions.indexOf("export async function deleteInstitution");
  const actionEnd = actions.indexOf("export async function recoverInstitutionArchive");
  const deleteAction = actions.slice(actionStart, actionEnd);
  assert.ok(deleteAction.indexOf("await requireSuperAdmin()") < deleteAction.indexOf("permanentlyDeleteInstitution("));
  assert.match(actions, /await permanentlyDeleteInstitution\(prisma,/);
  assert.match(actions, /reason: z\.string\(\)\.trim\(\)\.min\(20\)/);
  assert.match(workflow, /institutionId: string; reason: string; actingSuperAdminId: string; confirmedInstitutionName: string/);
  assert.match(workflow, /input\.confirmedInstitutionName !== platformInstitution\.name/);
  assert.match(workflow, /platformInstitution\.id !== applicationInstitution\.id/);
  assert.match(workflow, /FOR UPDATE/);
  assert.match(workflow, /isolationLevel: "Serializable"/);
  assert.match(workflow, /INSTITUTION_PERMANENTLY_DELETED/);
  assert.match(workflow, /institutionSnapshot/);
  assert.match(workflow, /outcome: "SUCCESS"/);
  assert.doesNotMatch(workflow, /assertIndependentDeletionAuthorization|institutionDeletionRequest\.create/);
  assert.match(workflow, /transaction\.institution\.deleteMany\(/);
  assert.match(workflow, /transaction\.platformInstitution\.deleteMany\(/);
  assert.match(workflow, /related records/);
  assert.match(workflow, /actingSuperAdminId: input\.actingSuperAdminId/);
  assert.match(deletionPanel, /Institution ID/);
  assert.match(deletionPanel, /Reason for deletion/);
  assert.match(deletionPanel, /Type the exact institution name to confirm/);
  assert.match(deletionPanel, /typedName === selected\.name/);
  assert.match(deletionPanel, /onSubmit=\{submitDeletion\}/);
  assert.doesNotMatch(deletionPanel, /Pending independent approvals|Requester cannot approve|Approve and delete/);
  assert.match(deletionPanel, /Recent deletion history/);
  assert.match(page, /safeDeletionRecords/);
  assert.match(page, /INSTITUTION_PERMANENTLY_DELETED/);
  assert.match(institutionLoader, /reconcileInstitutionRegistries\(institutions, applicationIdentities\)/);
  assert.doesNotMatch(institutionLoader, /loadApplicationDependencyCounts|FacultySubjectAssignment|applicationCount/);
  assert.match(foreignKeyInspector, /pg_constraint/);
  assert.doesNotMatch(page, /applicationCount\?\.[A-Za-z]+ \?\? 0/);
  assert.doesNotMatch(page, /moduleItem\.label\} records[\s\S]*?reviewDeletionRequest/);
});

test("safe deletion reconciles platform and application institutions by exact identity only", () => {
  const platform = [{ id: "platform-1", name: "Example College", code: "EX" }];
  const exact = reconcileInstitutionRegistries(platform, [{ id: "platform-1", name: "Example College", code: "EX" }])[0];
  assert.equal(exact.status, "MATCHED");
  assert.equal(exact.application?.id, "platform-1");

  const exactWithDuplicateName = reconcileInstitutionRegistries(platform, [
    { id: "platform-1", name: "Example College", code: "EX" },
    { id: "app-duplicate", name: "Example College", code: "EX-2" },
  ])[0];
  assert.equal(exactWithDuplicateName.status, "MATCHED");
  assert.equal(exactWithDuplicateName.application?.id, "platform-1");
  assert.deepEqual(exactWithDuplicateName.candidates.map(({ id }) => id), ["app-duplicate"]);

  const mismatch = reconcileInstitutionRegistries(platform, [{ id: "app-9", name: "Example College", code: "EX" }])[0];
  assert.equal(mismatch.status, "ID_MISMATCH");
  assert.equal(mismatch.application, null);
  assert.equal(mismatch.candidates.length, 1);

  const ambiguous = reconcileInstitutionRegistries(platform, [
    { id: "app-9", name: "Example College", code: "EX" },
    { id: "app-10", name: "Example College Annex", code: "EX" },
  ])[0];
  assert.equal(ambiguous.status, "AMBIGUOUS");
  assert.equal(ambiguous.application, null);

  const missing = reconcileInstitutionRegistries(platform, [])[0];
  assert.equal(missing.status, "MISSING_APPLICATION");
  assert.equal(missing.application, null);

  const exactIdentityConflict = reconcileInstitutionRegistries(platform, [{ id: "platform-1", name: "Different Name", code: "EX" }])[0];
  assert.equal(exactIdentityConflict.status, "IDENTITY_CONFLICT");
  assert.equal(exactIdentityConflict.application, null);
});

test("approved application IDs are protected by server-side archival guards", () => {
  const protectedId = "9b16966d-b271-4578-a26b-ecd6a1be51b9";
  assert.equal(isProtectedApplicationInstitutionId(protectedId), true);
  assert.throws(() => assertInstitutionIsNotProtected(protectedId), /protected/);
  assert.doesNotThrow(() => assertInstitutionIsNotProtected("unprotected-id"));
});

test("safe deletion dependency errors distinguish connectivity from schema failures", () => {
  assert.match(getDeletionDependencyFailure({ code: "P1001", name: "PrismaClientKnownRequestError" }).message, /database could not be reached \(P1001\)/);
  assert.match(getDeletionDependencyFailure({ code: "P2021", name: "PrismaClientKnownRequestError" }).message, /missing required table/);
  assert.match(getDeletionDependencyFailure({ code: "P2022", name: "PrismaClientKnownRequestError" }).message, /missing required column/);
  const denied = new DeletionDependencyQueryError("PlatformInstitution", "findMany with dependency counts", Object.assign(new Error("permission denied for table Institution"), { code: "42501" }));
  assert.match(getDeletionDependencyFailure(denied).message, /grant SELECT on public\."Institution"/);
  assert.match(getDeletionDependencyFailure(denied).message, /erp_super_admin/);
  const page = readFileSync(resolve(process.cwd(), "app/super-admin/(protected)/[section]/page.tsx"), "utf8");
  assert.match(page, /Permanent deletion is blocked until the registry and dependency checks succeed/);
  const cause = Object.assign(new Error("schema detail"), { name: "PrismaClientKnownRequestError", code: "P2021", meta: { table: "institutions" } });
  const wrapped = new DeletionDependencyQueryError("Institution", "findMany dependency counts", cause);
  assert.equal(wrapped.cause, cause);
  assert.deepEqual(getDeletionDependencyDiagnostic(wrapped, "request-123"), {
    correlationId: "request-123", name: "PrismaClientKnownRequestError", code: "P2021", sqlState: null, message: "schema detail", model: "Institution", operation: "findMany dependency counts", table: "institutions", column: null,
  });
  assert.match(getDeletionDependencyFailure(wrapped).message, /table institutions used by Institution\.findMany dependency counts/);
  const tableInMessage = new DeletionDependencyQueryError("Institution", "findMany", Object.assign(new Error('The table "institutions" does not exist.'), { code: "P2021" }));
  assert.equal(getDeletionDependencyDiagnostic(tableInMessage, "request-456").table, "institutions");
  const hiddenCause = new DeletionDependencyQueryError("PlatformInstitution", "findMany", Object.assign(new Error("adapter wrapper"), { cause: Object.assign(new Error("permission denied for table Institution"), { code: "42501" }) }));
  const hiddenDiagnostic = getDeletionDependencyDiagnostic(hiddenCause, "request-789");
  assert.equal(hiddenDiagnostic.sqlState, "42501");
  assert.equal(hiddenDiagnostic.table, "Institution");
  assert.match(hiddenDiagnostic.message, /permission denied for table Institution/);
  assert.match(getDeletionDependencyFailure(hiddenDiagnostic).message, /grant SELECT on public\."Institution"/);
});

test("safe deletion institution selector and announcements use database-backed choices with validation", () => {
  const panel = readFileSync(resolve(process.cwd(), "components/super-admin/safe-deletion-panel.tsx"), "utf8");
  const announcements = readFileSync(resolve(process.cwd(), "components/super-admin/announcement-form.tsx"), "utf8");
  assert.match(panel, /availableInstitutions\.map\(\(institution\)/);
  assert.match(panel, /selected\.id/);
  assert.match(panel, /selected\.status/);
  assert.match(panel, /deleteInstitution\(/);
  assert.match(panel, /onSubmit=\{submitDeletion\}/);
  assert.doesNotMatch(panel, /role="dialog"|deletion-approvals|approveAndDeleteInstitution/);
  assert.doesNotMatch(panel, /Guardian|Teachers \/ staff|Dependency report/);
  assert.match(announcements, /Search institutions/);
  assert.match(announcements, /Select visible/);
  assert.match(announcements, /disabled=\{targetMode === "all"\}/);
  assert.match(announcements, /selectedIds\.length === 0/);
  assert.match(announcements, /Save Draft/);
  assert.match(announcements, /Publish Announcement/);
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
      assert.match(readFileSync(resolve(process.cwd(), "components/super-admin/open-institution-portal-button.tsx"), "utf8"), /Opening portal/);
      assert.match(readFileSync(resolve(process.cwd(), "components/super-admin/open-institution-portal-button.tsx"), "utf8"), /Open Institution Portal/);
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
    if (request === "react") return {
      useState: (initial: unknown) => [initial, () => {}],
      useSyncExternalStore: (_subscribe: unknown, _getClientSnapshot: unknown, getServerSnapshot: () => boolean) => getServerSnapshot(),
    };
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
