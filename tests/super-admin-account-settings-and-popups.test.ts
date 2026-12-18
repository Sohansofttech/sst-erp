import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";

const root = process.cwd();
const read = (path: string) => readFileSync(resolve(root, path), "utf8");

test("Super Admin account settings is a dedicated protected route and Global Settings stays separate", () => {
  const pagePath = "app/super-admin/(protected)/account-settings/page.tsx";
  const page = read(pagePath);
  const shell = read("components/super-admin/super-admin-shell.tsx");
  const navigation = read("components/super-admin/navigation-items.ts");

  assert.match(page, /requireSuperAdmin\(\)/);
  assert.match(page, /<Suspense fallback=/);
  assert.match(page, /await connection\(\);[\s\S]*?const actor = await requireSuperAdmin\(\)/);
  assert.match(shell, /pathname === "\/super-admin\/account-settings"[\s\S]*?label: "Account Settings"/);
  assert.match(page, /where: \{ id: actor\.id \}/);
  assert.match(shell, /href="\/super-admin\/account-settings"/);
  assert.match(navigation, /label: "Global Settings", href: "\/super-admin\/settings"/);
  assert.notEqual("/super-admin/account-settings", "/super-admin/settings");
});

test("profile updates are server-authorized and restricted to the authenticated account", () => {
  const action = read("app/super-admin/(protected)/account-settings/actions.ts");
  const page = read("app/super-admin/(protected)/account-settings/page.tsx");

  assert.match(action, /requireSuperAdmin\(\)/);
  assert.match(action, /where: \{ id: actorId \}/);
  assert.match(action, /platformUser\.platformRole !== "SUPER_ADMIN"/);
  assert.match(action, /platformUser\.status !== "ACTIVE"/);
  assert.match(action, /tx\.platformAuditLog\.create/);
  assert.doesNotMatch(page, /passwordHash/);
});

test("password settings reuse the existing current-password workflow and server policy", () => {
  const form = read("app/super-admin/(protected)/account-settings/settings-forms.tsx");
  const route = read("app/api/auth/change-password/route.ts");

  assert.match(form, /fetch\("\/api\/auth\/change-password"/);
  assert.match(form, /currentPassword/);
  assert.match(form, /confirmPassword/);
  assert.match(route, /verifyPassword\(currentPassword, user\.passwordHash\)/);
  assert.match(route, /validatePasswordWithPolicy/);
  assert.match(route, /revokeAllAccountSessions/);
});

test("Super Admin header popups share outside-click, Escape, and route-change dismissal", () => {
  const popup = read("components/super-admin/use-super-admin-popup.ts");
  const shell = read("components/super-admin/super-admin-shell.tsx");
  const bell = read("components/super-admin/support-notification-bell.tsx");

  assert.match(popup, /document\.addEventListener\("pointerdown", handlePointerDown, true\)/);
  assert.match(popup, /rootRef\.current\?\.contains\(event\.target\)/);
  assert.match(popup, /event\.key === "Escape"/);
  assert.match(popup, /previousPathname\.current !== pathname/);
  assert.match(popup, /activePopup\.close\(\)/);
  assert.match(shell, /useSuperAdminPopup<HTMLDivElement>\("super-admin-profile"/);
  assert.match(shell, /useSuperAdminPopup<HTMLElement>\("super-admin-mobile-navigation"/);
  assert.match(bell, /useSuperAdminPopup<HTMLDivElement>\("support-notifications"/);
});
