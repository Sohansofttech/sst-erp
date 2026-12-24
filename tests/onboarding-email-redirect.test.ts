import test from "node:test";
import assert from "node:assert/strict";
import { getRolePortalLoginUrl } from "../lib/services/email.service";
import { renderRoleCredentialInvitationEmail } from "../lib/email/templates";
import {
  resolveAppBaseUrl,
  CANONICAL_APP_BASE_URL,
  isCanonicalHost,
} from "../lib/security/canonical-domain";
import { resolvePostSetupLoginRedirect } from "../lib/security/onboarding-redirect";

const CANONICAL = "https://ssterp.in";

function withEnv(env: Record<string, string | undefined>, fn: () => void) {
  const keys = ["NODE_ENV", "NEXT_PUBLIC_APP_URL", "NEXT_PUBLIC_SITE_URL", "APP_BASE_URL"];
  const saved: Record<string, string | undefined> = {};
  for (const k of keys) saved[k] = process.env[k];
  for (const k of keys) delete process.env[k];
  for (const [k, v] of Object.entries(env)) if (v !== undefined) process.env[k] = v;
  try {
    fn();
  } finally {
    for (const k of keys) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
}

test("onboarding email uses canonical domain and role-specific login URLs", () => {
  // Student
  assert.equal(getRolePortalLoginUrl("STUDENT", "pra-gathi", CANONICAL), `${CANONICAL}/login?role=student`);
  // Teacher (role-specific login page; login API then lands on /campus/<slug>/teacher)
  assert.equal(getRolePortalLoginUrl("TEACHER", "pra-gathi", CANONICAL), `${CANONICAL}/login?role=teacher`);
  // HOD uses the teacher login page
  assert.equal(getRolePortalLoginUrl("HOD", "pra-gathi", CANONICAL), `${CANONICAL}/login?role=teacher`);
  // Admin
  assert.equal(getRolePortalLoginUrl("ADMIN", "pra-gathi", CANONICAL), `${CANONICAL}/admin/login`);
  // Super admin
  assert.equal(getRolePortalLoginUrl("SUPER_ADMIN", undefined, CANONICAL), `${CANONICAL}/super-admin/login`);
});

test("canonical domain resolver rejects legacy/incorrect host in production", () => {
  withEnv({ NODE_ENV: "production", NEXT_PUBLIC_APP_URL: "https://www.erpsst.in" }, () => {
    assert.equal(resolveAppBaseUrl(), CANONICAL_APP_BASE_URL);
  });
  withEnv({ NODE_ENV: "production", NEXT_PUBLIC_APP_URL: "https://ssterp.in" }, () => {
    assert.equal(resolveAppBaseUrl(), "https://ssterp.in");
  });
  withEnv({ NODE_ENV: "production", NEXT_PUBLIC_APP_URL: "http://www.ssterp.in/custom-path" }, () => {
    assert.equal(resolveAppBaseUrl(), CANONICAL_APP_BASE_URL, "production links always use the canonical HTTPS origin");
  });
  withEnv({ NODE_ENV: "production" }, () => {
    assert.equal(resolveAppBaseUrl(), "");
  });
  withEnv({ NODE_ENV: "production", NEXT_PUBLIC_APP_URL: "not-a-url" }, () => {
    assert.equal(resolveAppBaseUrl(), "");
  });
  // Non-production accepts any valid absolute http(s) URL (preview/local).
  withEnv({ NODE_ENV: "development", NEXT_PUBLIC_APP_URL: "http://localhost:3000" }, () => {
    assert.equal(resolveAppBaseUrl(), "http://localhost:3000");
  });
  assert.equal(isCanonicalHost("ssterp.in"), true);
  assert.equal(isCanonicalHost("www.ssterp.in"), true);
  assert.equal(isCanonicalHost("erpsst.in"), false);
});

test("post-setup redirect is role-specific and never a dashboard", () => {
  assert.equal(resolvePostSetupLoginRedirect("STUDENT"), "/login?role=student");
  assert.equal(resolvePostSetupLoginRedirect("TEACHER"), "/login?role=teacher");
  assert.equal(resolvePostSetupLoginRedirect("HOD"), "/login?role=teacher");
  assert.equal(resolvePostSetupLoginRedirect("ADMIN"), "/admin/login");
  assert.equal(resolvePostSetupLoginRedirect("INSTITUTION_ADMIN"), "/admin/login");
  assert.equal(resolvePostSetupLoginRedirect("ACCOUNTANT"), "/admin/login");
  assert.equal(resolvePostSetupLoginRedirect("SUPER_ADMIN"), "/super-admin/login");
  // Invalid / unknown role is rejected (no guessing).
  assert.equal(resolvePostSetupLoginRedirect("HACKER"), null);
  assert.equal(resolvePostSetupLoginRedirect(""), null);
  assert.equal(resolvePostSetupLoginRedirect(undefined), null);
});

test("no open-redirect: every resolved path is relative with no external host", () => {
  for (const role of ["STUDENT", "TEACHER", "HOD", "PARENT", "ADMIN", "SUPER_ADMIN", "STAFF"]) {
    const p = resolvePostSetupLoginRedirect(role)!;
    assert.ok(p.startsWith("/"), `${role} -> ${p} must be relative`);
    assert.ok(!p.startsWith("//"), `${role} -> ${p} must not be protocol-relative`);
    assert.ok(!/^https?:/i.test(p), `${role} -> ${p} must not be absolute`);
  }
});

test("rendered invitation email has canonical setup + role login links, no legacy domain", () => {
  const appUrl = CANONICAL;
  const studentLogin = getRolePortalLoginUrl("STUDENT", "pra-gathi", appUrl);
  const html = renderRoleCredentialInvitationEmail({
    name: "Asha",
    role: "STUDENT",
    setupUrl: `${appUrl}/auth/setup-password?token=SAMPLE_TOKEN`,
    loginUrl: studentLogin,
    username: "asha@example.com",
    institutionName: "Shri Chaithanya Academy",
  }).html;
  assert.ok(html.includes(`${CANONICAL}/auth/setup-password?token=SAMPLE_TOKEN`));
  assert.ok(html.includes(`${CANONICAL}/login?role=student`));
  assert.ok(!html.includes("erpsst.in"));
});

test("email login URL and post-setup redirect agree for every in-scope role", () => {
  for (const role of ["STUDENT", "TEACHER", "HOD", "ADMIN", "INSTITUTION_ADMIN", "ACCOUNTANT", "SUPER_ADMIN"]) {
    const emailUrl = getRolePortalLoginUrl(role, "pra-gathi", CANONICAL);
    const redirect = resolvePostSetupLoginRedirect(role)!;
    assert.equal(emailUrl, `${CANONICAL}${redirect}`, `${role} email/redirect mismatch`);
  }
});

test("referenced login routes actually exist in the app", () => {
  const path = require("node:path");
  const fs = require("node:fs");
  const root = path.join(__dirname, "..");
  for (const route of [
    "app/login/page.tsx",
    "app/admin/login/page.tsx",
    "app/super-admin/login/page.tsx",
  ]) {
    assert.ok(fs.existsSync(path.join(root, route)), `missing route ${route}`);
  }
});

test("teacher invitation email uses teacher login URL", () => {
  const teacherLogin = getRolePortalLoginUrl("TEACHER", "pra-gathi", CANONICAL);
  const html = renderRoleCredentialInvitationEmail({
    name: "Ravi",
    role: "TEACHER",
    setupUrl: `${CANONICAL}/auth/setup-password?token=SAMPLE_TOKEN`,
    loginUrl: teacherLogin,
    username: "ravi@example.com",
  }).html;
  assert.ok(html.includes(`${CANONICAL}/login?role=teacher`));
  assert.ok(!html.includes("erpsst.in"));
});
