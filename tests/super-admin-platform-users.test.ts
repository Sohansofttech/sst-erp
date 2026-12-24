import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { getManagedPlatformAdmins, primaryPlatformAdminEmail } from "../lib/super-admin/platform-users";
import { isSuperAdminNavigationItemActive, superAdminNavigation } from "../components/super-admin/navigation-items";
import { classifyExistingPlatformAccount, normalizePlatformAdminEmail } from "../lib/super-admin/platform-admin-invitations";
import { renderPlatformAdminInvitationEmail, renderPlatformAdminRoleAssignedEmail } from "../lib/email/templates";

test("platform-user management keeps the retained admin and includes invited or role-assigned accounts", async () => {
  const previousClients = globalThis.rolePrismaClients;
  const previousFingerprints = globalThis.roleDbConfigFingerprints;
  const previousUrl = process.env.SUPER_ADMIN_DATABASE_URL;
  const mockUrl = "postgresql://localhost/test";
  let where: { platformRole?: string; OR: Array<{ email?: unknown; id?: unknown }> } | undefined;
  const user = {
    id: "00000000-0000-4000-8000-000000000001",
    name: "DarshanThejomaya M",
    email: primaryPlatformAdminEmail,
    platformRole: "SUPER_ADMIN",
    status: "ACTIVE",
    createdAt: new Date("2025-01-01T00:00:00.000Z"),
  };
  const client = {
    platformAuditLog: {
      findMany: async () => [],
    },
    platformUser: {
      findMany: async (args: { where: { platformRole?: string; OR: Array<{ email?: unknown; id?: unknown }> } }) => {
        where = args.where;
        return [user];
      },
    },
  };
  Object.defineProperty(globalThis, "rolePrismaClients", { configurable: true, writable: true, value: { SUPER_ADMIN: client } });
  Object.defineProperty(globalThis, "roleDbConfigFingerprints", {
    configurable: true,
    writable: true,
    value: { SUPER_ADMIN: createHash("sha256").update(mockUrl).digest("hex") },
  });
  process.env.SUPER_ADMIN_DATABASE_URL = mockUrl;
  try {
    assert.deepEqual(await getManagedPlatformAdmins(), [user]);
    assert.ok(where);
    assert.equal(where.platformRole, "SUPER_ADMIN");
    assert.deepEqual(where.OR[0], { email: "kiran@junkitout.in" });
    assert.deepEqual(where.OR[1], { id: { in: [] } });
  } finally {
    globalThis.rolePrismaClients = previousClients;
    globalThis.roleDbConfigFingerprints = previousFingerprints;
    if (previousUrl === undefined) delete process.env.SUPER_ADMIN_DATABASE_URL;
    else process.env.SUPER_ADMIN_DATABASE_URL = previousUrl;
  }
});

test("platform-user navigation has one visible entry and keeps the legacy route active", () => {
  const entries = superAdminNavigation.filter((item) => item.section === "platform-users");
  assert.equal(entries.length, 1);
  assert.equal(entries[0].href, "/super-admin/platform-users");
  assert.equal(isSuperAdminNavigationItemActive("/super-admin/platform-users", entries[0].href), true);
  assert.equal(isSuperAdminNavigationItemActive("/super-admin/users", entries[0].href), true);
});

test("platform admin deletion is scoped, authorized, dependency-aware, and leaves identity history intact", () => {
  const action = readFileSync(resolve(process.cwd(), "app/super-admin/(protected)/platform-users/actions.ts"), "utf8");
  const component = readFileSync(resolve(process.cwd(), "app/super-admin/(protected)/platform-users/platform-user-delete-action.tsx"), "utf8");
  const deleteAction = action.slice(action.indexOf("export async function deletePlatformAdminAccount"));
  assert.match(deleteAction, /const actor = await requireSuperAdmin\(\)/);
  assert.match(deleteAction, /parsed\.data\.id === actor\.id/);
  assert.match(deleteAction, /where: \{ id: parsed\.data\.id \}/);
  assert.match(deleteAction, /activeSuperAdmins <= 1/);
  assert.match(deleteAction, /prisma\.\$transaction\(async \(tx\)/);
  assert.match(deleteAction, /dependencyCount > 0/);
  assert.match(deleteAction, /PLATFORM_ADMIN_ACCESS_REMOVED/);
  assert.match(deleteAction, /PLATFORM_ADMIN_ACCOUNT_REMOVED/);
  assert.match(deleteAction, /identityRetained: true/);
  assert.match(deleteAction, /authIdentityRetained: true/);
  assert.doesNotMatch(deleteAction, /tx\.user\.delete/);
  assert.match(component, /window\.confirm\(`Remove platform administrator access for \$\{name\} \(\$\{email\}\)/);
  assert.match(component, /disabled=\{pending\}/);
  assert.match(component, /router\.refresh\(\)/);
  assert.match(component, /toast\.success\(/);
});

test("platform-admin list query excludes accounts whose current role is NONE", () => {
  const source = readFileSync(resolve(process.cwd(), "lib/super-admin/platform-users.ts"), "utf8");
  assert.match(source, /where:\s*\{[\s\S]*platformRole:\s*"SUPER_ADMIN"/);
});

test("application user platform fields match Supabase text columns while platform registry fields remain enums", () => {
  const schema = readFileSync(resolve(process.cwd(), "prisma/schema.prisma"), "utf8");
  const appUser = schema.slice(schema.indexOf("model User {"), schema.indexOf("model AuditLog {"));
  const platformUser = schema.slice(schema.indexOf("model PlatformUser {"), schema.indexOf("model InstitutionMembership {"));
  const deletionAction = readFileSync(resolve(process.cwd(), "app/super-admin/(protected)/platform-users/actions.ts"), "utf8");
  assert.match(appUser, /status\s+String\?\s+@default\("ACTIVE"\)\s+@db\.Text/);
  assert.match(appUser, /platformRole\s+String\?\s+@default\("NONE"\)\s+@db\.Text/);
  assert.match(platformUser, /status\s+UserStatus\s+@default\(ACTIVE\)/);
  assert.match(platformUser, /platformRole\s+PlatformRole\s+@default\(NONE\)/);
  assert.match(deletionAction, /where: \{ id: current\.id \}, data: \{ platformRole: "NONE" \}/);
  assert.doesNotMatch(deletionAction, /tx\.user\.updateMany\(\{ where: \{ id: current\.id, platformRole:/);
  assert.match(deletionAction, /normalizePlatformAdminEmail\(erpIdentity\.email\).*normalizePlatformAdminEmail\(current\.email\)/);
});

test("platform user update validates role and status and returns the backend failure to its form", () => {
  const action = readFileSync(resolve(process.cwd(), "app/super-admin/(protected)/[section]/actions.ts"), "utf8");
  const component = readFileSync(resolve(process.cwd(), "app/super-admin/(protected)/platform-users/platform-user-update-action.tsx"), "utf8");
  const updateAction = action.slice(action.indexOf("export async function updatePlatformUser"), action.indexOf("export async function savePlatformSetting"));
  assert.match(updateAction, /await requireSuperAdmin\(\)/);
  assert.match(updateAction, /platformRole: z\.enum\(\["NONE", "SUPER_ADMIN"\]\)/);
  assert.match(updateAction, /status: z\.enum\(\["ACTIVE", "INACTIVE", "LOCKED"\]\)/);
  assert.match(updateAction, /error instanceof Error \? error\.message/);
  assert.match(updateAction, /PLATFORM_USER_UPDATED/);
  assert.match(component, /useActionState\(updatePlatformUser/);
  assert.match(component, /state\.message/);
});

test("platform-user invite card follows the heading and records table stays within a responsive grid", () => {
  const component = readFileSync(resolve(process.cwd(), "app/super-admin/(protected)/platform-users/add-platform-admin-form.tsx"), "utf8");
  const page = readFileSync(resolve(process.cwd(), "app/super-admin/(protected)/[section]/page.tsx"), "utf8");
  const styles = readFileSync(resolve(process.cwd(), "app/super-admin/super-admin.css"), "utf8");

  assert.match(component, /sa-page-intro sa-platform-user-heading/);
  assert.match(component, /aria-expanded=\{isOpen\}/);
  assert.match(component, /className="sa-card sa-add-admin-panel"/);
  assert.match(component, /<h3>Invite a platform administrator<\/h3>[\s\S]*?<form action=\{action\} className="sa-add-admin-form"/);
  assert.match(page, /<AddPlatformAdminForm title=\{moduleItem\.label\} description=\{moduleItem\.description\} \/>/);
  assert.match(page, /sa-platform-users-records/);
  assert.match(styles, /\.sa-add-admin-panel \{ width:min\(100%,1100px\); margin-inline:auto;/);
  assert.match(styles, /\.sa-add-admin-form \{ display:grid; grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(styles, /@media\(max-width:520px\)[\s\S]*?\.sa-add-admin-form \{ grid-template-columns:1fr; \}/);
  assert.match(styles, /\.sa-platform-users-table \{ width:100%; min-width:920px; table-layout:fixed; \}/);
  assert.match(styles, /\.sa-platform-users-table \.sa-row-action-form \{ display:grid; min-width:0; grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.doesNotMatch(styles, /sa-platform-users-intro|sa-add-admin \{[^}]*justify-items:end/);
});

test("institution management header no longer renders the onboarding workflow shortcut", () => {
  const page = readFileSync(resolve(process.cwd(), "app/super-admin/(protected)/institutions/page.tsx"), "utf8");
  assert.doesNotMatch(page, /className="[^"]*sa-institution-onboarding-link/);
  assert.match(page, /<CreateInstitutionForm/);
});

test("existing platform invitation email addresses are normalized before registry checks", () => {
  assert.equal(normalizePlatformAdminEmail("  Admin.Example@SohanSoft.in "), "admin.example@sohansoft.in");
});

test("existing platform admin accounts are classified without mutating the account", () => {
  const platform = { id: "user-1", name: "Platform Admin", email: "admin@example.test", platformRole: "SUPER_ADMIN", status: "ACTIVE", emailVerifiedAt: new Date(), hasPendingInvite: false, hasInstitutionMembership: false };
  const result = classifyExistingPlatformAccount({ platformUser: platform, applicationUser: null, institutionInvitation: null, authUser: null });
  assert.deepEqual(result, {
    kind: "PLATFORM_ADMIN",
    id: "user-1",
    name: "Platform Admin",
    email: "admin@example.test",
    role: "Super Admin",
    status: "ACTIVE",
    canAssignPlatformRole: false,
    message: "This email already belongs to a platform administrator. Use the platform user records below to review its status or role.",
  });
});

test("invitation email distinguishes pending, institution-admin, ordinary and auth-only identities", () => {
  const pending = classifyExistingPlatformAccount({
    platformUser: null, applicationUser: null,
    institutionInvitation: { name: "Campus Admin", email: "campus@example.test", role: "Institution administrator", status: "Pending invitation" },
    authUser: null,
  });
  assert.ok(pending);
  assert.equal(pending.kind, "PENDING_INVITATION");

  const institutionAdmin = classifyExistingPlatformAccount({
    platformUser: null,
    applicationUser: { id: "erp-1", name: "Campus Admin", email: "campus@example.test", role: "ADMIN", status: "ACTIVE" , platformRole: null, isActive: true },
    institutionInvitation: null, authUser: null,
  });
  assert.ok(institutionAdmin);
  assert.equal(institutionAdmin.kind, "INSTITUTION_ADMIN");

  const ordinary = classifyExistingPlatformAccount({
    platformUser: null,
    applicationUser: { id: "erp-2", name: "Member", email: "member@example.test", role: "TEACHER", status: "ACTIVE", platformRole: null, isActive: true },
    institutionInvitation: null, authUser: null,
  });
  assert.ok(ordinary);
  assert.equal(ordinary.kind, "ORDINARY_USER");

  const authOnly = classifyExistingPlatformAccount({
    platformUser: null, applicationUser: null, institutionInvitation: null,
    authUser: { id: "auth-1", name: "Registered User", email: "user@example.test", status: "Email verified" },
  });
  assert.ok(authOnly);
  assert.equal(authOnly.kind, "AUTH_ACCOUNT");
});

test("platform admin invitation email contains branded secure link and expiry guidance", () => {
  const email = renderPlatformAdminInvitationEmail({
    name: "Asha <Admin>",
    role: "SUPER_ADMIN",
    inviteUrl: "https://erp.example.test/invite?token=a&next=/super-admin",
    expiresIn: "the configured authentication email expiry window",
    supportEmail: "info@sohansoft.in",
  });
  assert.match(email.subject, /SST ERP Platform Administrator/);
  assert.match(email.html, /SOHAN SOFT TECH/);
  assert.match(email.html, /Asha &lt;Admin&gt;/);
  assert.match(email.html, /Platform Administrator/);
  assert.match(email.html, /https:\/\/erp\.example\.test\/invite\?token=a&amp;next=\/super-admin/);
  assert.match(email.html, /configured authentication email expiry window/);
  assert.match(email.html, /info@sohansoft\.in/);
  assert.match(email.text, /If you did not expect this invitation/);
});

test("platform invitations use authenticated links and existing transactional email provider for both invites and role assignments", () => {
  const action = readFileSync(resolve(process.cwd(), "app/super-admin/(protected)/platform-users/actions.ts"), "utf8");
  const callback = readFileSync(resolve(process.cwd(), "app/super-admin/auth/callback/route.ts"), "utf8");
  assert.match(action, /auth\.admin\.generateLink\(\{[\s\S]*?type: "invite"/);
  assert.match(action, /signPasswordSetupToken\(/);
  assert.match(action, /\/auth\/setup-password\?token=/);
  assert.match(action, /sendPlatformAdminInvitation\(/);
  assert.match(action, /sendPlatformAdminRoleAssignmentNotification\(/);
  assert.doesNotMatch(action, /inviteUserByEmail/);
  assert.match(action, /if \(!delivery\.success\)[\s\S]*?platformRole: "NONE", status: "LOCKED"/);
  assert.match(action, /action_link/);
  assert.match(action, /PLATFORM_ADMIN_INVITATION_PENDING/);
  assert.match(action, /SUPABASE_SERVICE_ROLE_KEY/);
  assert.match(action, /accepted the invitation/);
  assert.match(action, /accepted the notification email/);
  assert.match(action, /invitationFailureMessage\(delivery\.code/);
  assert.match(action, /next=\/super-admin\/reset-password/);
  assert.match(callback, /next\.startsWith\("\/super-admin\/"\)/);
  assert.match(callback, /emailVerifiedAt: acceptedAt/);
  assert.match(callback, /PLATFORM_ADMIN_INVITATION_ACCEPTED/);

  const roleEmail = renderPlatformAdminRoleAssignedEmail({
    name: "Pragathi",
    email: "admin@example.test",
    role: "SUPER_ADMIN",
    loginUrl: "https://ssterp.in/super-admin/login",
    supportEmail: "info@sohansoft.in",
  });
  assert.match(roleEmail.subject, /Super Admin/);
  assert.match(roleEmail.html, /SOHAN SOFT TECH/);
  assert.match(roleEmail.html, /preserved/i);
  assert.match(roleEmail.html, /https:\/\/ssterp\.in\/super-admin\/login/);
});

test("platform invitation diagnostics identify provider configuration and never log credentials or action links", () => {
  const service = readFileSync(resolve(process.cwd(), "lib/services/email.service.ts"), "utf8");
  assert.match(service, /\[PlatformAdminInvitation\] provider=/);
  assert.match(service, /recipient=\$\{maskEmailAddress\(recipient\.email\)\}/);
  assert.match(service, /messageId=\$\{result\.messageId \|\| "none"\}/);
  assert.match(service, /senderDomain=\$\{senderDomain\}/);
  assert.match(service, /SENDER_DOMAIN_NOT_VERIFIED/);
  assert.doesNotMatch(service, /console\.(?:info|log|warn|error)\([^\n]*(?:apiKey|action_link|inviteUrl)/i);
});
