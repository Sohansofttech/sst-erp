import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import Module from "node:module";
import { test } from "node:test";
import {
  isAllowedRemoteImageResponse,
  isPublicRemoteImageAddress,
  isSafeRemoteImageUrlSyntax,
  resolveSafeRemoteImageTarget,
} from "../lib/services/safe-remote-image";

test("remote image address checks reject private, reserved, and special-use ranges", () => {
  for (const address of [
    "0.1.2.3",
    "10.0.0.1",
    "100.64.0.1",
    "127.0.0.1",
    "169.254.169.254",
    "172.20.0.1",
    "192.0.2.10",
    "192.168.1.1",
    "198.18.0.1",
    "203.0.113.8",
    "224.0.0.1",
    "::",
    "::1",
    "::ffff:127.0.0.1",
    "64:ff9b::a00:1",
    "2001:db8::1",
    "2002:7f00:1::1",
    "fc00::1",
    "fe80::1",
    "ff02::1",
    "3fff::1",
  ]) {
    assert.equal(isPublicRemoteImageAddress(address), false, `${address} must be denied`);
  }

  assert.equal(isPublicRemoteImageAddress("93.184.216.34"), true);
  assert.equal(isPublicRemoteImageAddress("2606:4700:4700::1111"), true);
});

test("remote image URLs reject internal names, credentials, and private literals", () => {
  for (const url of [
    "http://localhost/logo.png",
    "https://images.internal/logo.png",
    "https://printer/logo.png",
    "https://127.0.0.1/logo.png",
    "https://[fd00::1]/logo.png",
    "https://user:password@cdn.example.org/logo.png",
    "file:///etc/passwd",
  ]) {
    assert.equal(isSafeRemoteImageUrlSyntax(url), false, `${url} must be denied`);
  }

  assert.equal(isSafeRemoteImageUrlSyntax("https://cdn.school.edu/logo.png"), true);
  assert.equal(isSafeRemoteImageUrlSyntax("http://images.school.edu/logo.png"), true);
});

test("remote DNS answers are validated together and pinned to a public address", async () => {
  const publicTarget = await resolveSafeRemoteImageTarget(
    "https://cdn.school.edu/logo.png",
    async (hostname) => {
      assert.equal(hostname, "cdn.school.edu");
      return [{ address: "93.184.216.34", family: 4 }];
    }
  );
  assert.equal(publicTarget?.address, "93.184.216.34");
  assert.equal(publicTarget?.family, 4);

  const rebindingTarget = await resolveSafeRemoteImageTarget(
    "https://cdn.school.edu/logo.png",
    async () => [
      { address: "93.184.216.34", family: 4 },
      { address: "10.0.0.8", family: 4 },
    ]
  );
  assert.equal(rebindingTarget, null);

  const privateTarget = await resolveSafeRemoteImageTarget(
    "https://cdn.school.edu/logo.png",
    async () => [{ address: "fd00::5", family: 6 }]
  );
  assert.equal(privateTarget, null);
});

test("remote image response validation rejects redirects and oversized content", () => {
  assert.equal(isAllowedRemoteImageResponse(302, "image/png", "64", 2048), false);
  assert.equal(isAllowedRemoteImageResponse(200, "text/html", "64", 2048), false);
  assert.equal(isAllowedRemoteImageResponse(200, "image/png", "4096", 2048), false);
  assert.equal(isAllowedRemoteImageResponse(200, "image/png", "64", 2048), true);
});

test("institution display-name branding writes do not replace canonical registry names", () => {
  const source = readFileSync("lib/services/institution-branding.service.ts", "utf8");
  const save = source.slice(source.indexOf("export async function saveInstitutionBranding("), source.indexOf("export async function resetInstitutionBrandingTheme("));
  const modulePage = readFileSync("app/super-admin/(protected)/[section]/page.tsx", "utf8");
  const form = readFileSync("components/super-admin/institution-branding-form.tsx", "utf8");
  assert.match(save, /institutionBranding\.upsert\([\s\S]*displayName: nextDisplayName/);
  assert.doesNotMatch(save, /platformInstitution\.update\(/);
  assert.doesNotMatch(save, /name:\s*nextDisplayName/);
  assert.match(modulePage, /displayName:\s*record\.branding\?\.displayName/);
  assert.match(form, /\{ id, name \}\) => <option value=\{id\} key=\{id\}>\{name\}<\/option>/);
});

async function withDatabaseStub<T>(database: unknown, run: () => Promise<T>): Promise<T> {
  const originalLoad = Reflect.get(Module, "_load");
  Reflect.set(Module, "_load", function (this: unknown, request: string, ...args: unknown[]) {
    if (request === "@/lib/db") return { __esModule: true, default: database };
    return Reflect.apply(originalLoad, this, [request, ...args]);
  });
  try {
    return await run();
  } finally {
    Reflect.set(Module, "_load", originalLoad);
  }
}

test("UUID legacy institutions persist logos through Institution.logoUrl", async () => {
  const institutionId = "123e4567-e89b-42d3-a456-426614174000";
  const updated: Array<{ where: { id: string }; data: { logoUrl?: string | null } }> = [];
  let brandingUpserts = 0;
  const tx = {
    institution: {
      findUnique: async () => ({ id: institutionId }),
      update: async (args: (typeof updated)[number]) => { updated.push(args); },
    },
    platformInstitution: { findUnique: async () => null },
    institutionBranding: { upsert: async () => { brandingUpserts += 1; } },
    platformSetting: { upsert: async () => undefined },
  };
  const database = { $transaction: async (callback: (value: typeof tx) => Promise<unknown>) => callback(tx) };

  await withDatabaseStub(database, async () => {
    const { saveInstitutionBranding } = await import("../lib/services/institution-branding.service");
    await saveInstitutionBranding({
      institutionId,
      logoUrl: "https://cdn.school.edu/logo.png",
      currentBranding: {
        institutionId,
        displayName: "Legacy School",
        code: null,
        slug: null,
        logoUrl: null,
        primaryColor: "#123B5A",
        secondaryColor: "#F5A000",
        themeConfig: {
          sidebarBackground: "#123B5A",
          primaryButtonColor: "#F5A000",
          activeSidebarNav: "#F5A000",
          workspaceBackground: "#F8FAFC",
          cardBackground: "#FFFFFF",
          primaryTextColor: "#0F172A",
          secondaryTextColor: "#64748B",
          accentColor: "#F5A000",
          chartPalette: ["#123B5A"],
        },
      },
    });
  });

  assert.equal(brandingUpserts, 0);
  assert.equal(updated.length, 1);
  assert.equal(updated[0].where.id, institutionId);
  assert.equal(updated[0].data.logoUrl, "https://cdn.school.edu/logo.png");
});
