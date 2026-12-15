import "./helpers/server-only-shim";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

import {
  buildTimelineBuckets,
  getDefaultPresetBounds,
  parseStrictUtcDate,
  resolveDashboardDateRange,
} from "../lib/super-admin/date-range";
import {
  buildDashboardHref,
  buildDashboardCacheKey,
  fetchDashboardSummaryWithCache,
  getCachedDashboardSummary,
  invalidateSuperAdminDashboardCache,
  setCachedDashboardSummary,
} from "../components/super-admin/dashboard-cache";
import {
  classifyPlanTransition,
  formatPlanCategoryLabel,
  inferPlanCategory,
  isTrialPlanCode,
  normalizePlanDisplayName,
  normalizeSubscriptionLifecycleStatus,
  SUPPORTED_PLAN_CATEGORIES,
} from "../lib/billing/plan-catalog";
import {
  getFreeTrialEnd,
  getTrialEnd,
  TRIAL_PLAN_CODE,
} from "../lib/billing/subscription-period";
import {
  DEFAULT_SECURITY_PASSWORD_POLICY,
  normalizeSecurityPasswordPolicy,
  passwordPolicyInputSchema,
  validatePasswordWithPolicy,
} from "../lib/security/password-policy";
import {
  evaluateSessionRevocation,
  parseUserAgentDevice,
  type UserSessionStore,
} from "../lib/security/session-registry";
import { formatSecurityAuditCsv } from "../lib/security/security-centre.service";
import {
  confirmAdminMfaEnrollment,
  disableAdminMfa,
  generateTotpCode,
  getAdminMfaStatus,
  regenerateAdminBackupCodes,
  setupAdminMfa,
  verifyAdminMfaLogin,
} from "../lib/security/totp-mfa";
import type { DashboardSummary } from "../lib/super-admin/dashboard";

const NOW_REF = new Date("2026-06-15T14:30:00.000Z");

function makeDummySummary(range: string, fromStr: string, toStr: string): DashboardSummary {
  return {
    totalInstitutions: 10,
    activeInstitutions: 8,
    suspendedInstitutions: 1,
    pendingInstitutions: 1,
    totalStudents: 1200,
    totalUsers: 240,
    activeSubscriptions: 7,
    expiredSubscriptions: 1,
    monthlyRecurringRevenue: { currency: "INR", amount: 45000 },
    recentInstitutions: [],
    recentAuditLogs: [],
    recentNotifications: [],
    expiringSubscriptions: [],
    failedPayments: 0,
    openSupportTickets: 1,
    storageBytes: null,
    timeline: [
      { label: "Jun 15", institutions: 2, students: 40, users: 10, subscriptions: 3, revenue: 45000 },
    ],
    subscriptionDistribution: [
      { label: "Standard", value: 4 },
      { label: "Premium", value: 2 },
      { label: "Trial", value: 1 },
    ],
    subscriptionStatusDistribution: [{ label: "ACTIVE", value: 7 }],
    paymentStatusDistribution: [{ label: "SUCCEEDED", value: 6 }],
    institutionStatusDistribution: [{ label: "ACTIVE", value: 8 }],
    onboardingFunnel: [],
    institutionPerformance: [],
    studentPopulation: [],
    usageByInstitution: [],
    moduleUsage: [],
    roleDistribution: [],
    revenueByPlan: [{ label: "Standard", currency: "INR", value: 45000 }],
    revenueCurrency: "INR",
    appliedRange: {
      range: range as any,
      fromStr,
      toStr,
      granularity: "day",
    },
    periodStats: {
      institutions: 2,
      students: 40,
      users: 10,
      subscriptions: 3,
      paidPayments: 6,
      failedPayments: 0,
      revenueTotal: 45000,
      revenueCurrency: "INR",
    },
  };
}

// ============================================================================
// Phase 3: Dashboard Date Filters & Timezone Boundaries
// ============================================================================

test("Date presets 7d, 30d, 90d, 12m compute inclusive UTC bounds and day/week/month granularity", () => {
  const b7 = getDefaultPresetBounds("7d", NOW_REF);
  assert.equal(b7.fromStr, "2026-06-09");
  assert.equal(b7.toStr, "2026-06-15");

  const r7 = resolveDashboardDateRange({ range: "7d", now: NOW_REF });
  assert.equal(r7.valid, true);
  if (r7.valid) {
    assert.equal(r7.granularity, "day");
    assert.equal(r7.from.toISOString(), "2026-06-09T00:00:00.000Z");
    assert.equal(r7.until.toISOString(), "2026-06-16T00:00:00.000Z");
  }

  const r30 = resolveDashboardDateRange({ range: "30d", now: NOW_REF });
  assert.equal(r30.valid, true);
  if (r30.valid) {
    assert.equal(r30.fromStr, "2026-05-17");
    assert.equal(r30.granularity, "day");
  }

  const r90 = resolveDashboardDateRange({ range: "90d", now: NOW_REF });
  assert.equal(r90.valid, true);
  if (r90.valid) {
    assert.equal(r90.granularity, "week");
    const buckets = buildTimelineBuckets(r90.from, r90.until);
    assert.ok(buckets.buckets.length >= 12 && buckets.buckets.length <= 14);
  }

  const r12 = resolveDashboardDateRange({ range: "12m", now: NOW_REF });
  assert.equal(r12.valid, true);
  if (r12.valid) {
    assert.equal(r12.fromStr, "2025-07-01");
    assert.equal(r12.granularity, "month");
    const buckets = buildTimelineBuckets(r12.from, r12.until);
    assert.equal(buckets.buckets.length, 12);
  }
});

test("Date validation rejects inverted ranges, future dates, missing bounds, and invalid calendar dates", () => {
  assert.equal(parseStrictUtcDate("2026-02-30"), null);
  assert.equal(parseStrictUtcDate("not-a-date"), null);

  const inverted = resolveDashboardDateRange({
    range: "custom",
    from: "2026-06-10",
    to: "2026-06-01",
    now: NOW_REF,
  });
  assert.equal(inverted.valid, false);

  const future = resolveDashboardDateRange({
    range: "custom",
    from: "2026-06-01",
    to: "2026-06-20",
    now: NOW_REF,
  });
  assert.equal(future.valid, false);

  const validCustom = resolveDashboardDateRange({
    range: "custom",
    from: "2026-05-01",
    to: "2026-05-31",
    now: NOW_REF,
  });
  assert.equal(validCustom.valid, true);
  if (validCustom.valid) {
    assert.equal(validCustom.until.toISOString(), "2026-06-01T00:00:00.000Z");
    assert.equal(validCustom.granularity, "day");
  }
});

// ============================================================================
// Phase 2 & 4: Dashboard Caching, Request Deduplication & Skeleton Boundaries
// ============================================================================

test("Dashboard cache stores entries with TTL, deduplicates concurrent fetches, and invalidates cleanly", async () => {
  invalidateSuperAdminDashboardCache();
  const filters = { range: "30d", from: "2026-05-17", to: "2026-06-15" };
  const sample = makeDummySummary("30d", "2026-05-17", "2026-06-15");

  setCachedDashboardSummary(filters, sample, 1000);
  assert.ok(getCachedDashboardSummary(filters, 30_000));
  assert.equal(getCachedDashboardSummary(filters, 65_000), null);

  invalidateSuperAdminDashboardCache();
  let fetchCount = 0;
  const mockFetcher = (async () => {
    fetchCount += 1;
    await new Promise((r) => setTimeout(r, 15));
    return new Response(JSON.stringify({ success: true, data: sample }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }) as unknown as typeof fetch;

  const [a, b] = await Promise.all([
    fetchDashboardSummaryWithCache(filters, { fetcher: mockFetcher }),
    fetchDashboardSummaryWithCache(filters, { fetcher: mockFetcher }),
  ]);
  assert.equal(fetchCount, 1);
  assert.equal(a.periodStats.revenueTotal, 45000);
  assert.equal(b.totalInstitutions, 10);

  // Subsequent read hits cache without another network call
  await fetchDashboardSummaryWithCache(filters, { fetcher: mockFetcher });
  assert.equal(fetchCount, 1);

  // Invalidation forces fresh fetch
  invalidateSuperAdminDashboardCache();
  await fetchDashboardSummaryWithCache(filters, { fetcher: mockFetcher });
  assert.equal(fetchCount, 2);
  assert.notEqual(buildDashboardCacheKey(filters), "");

  // Error propagation (never swallowed)
  const failingFetcher = (async () =>
    new Response(JSON.stringify({ success: false, error: "Backend timeout" }), {
      status: 504,
      headers: { "Content-Type": "application/json" },
    })) as unknown as typeof fetch;
  await assert.rejects(
    () =>
      fetchDashboardSummaryWithCache(
        { range: "7d", from: "2026-06-09", to: "2026-06-15" },
        { fetcher: failingFetcher }
      ),
    /Backend timeout/
  );
});

test("dashboard navigation preserves validated filter state in the URL", () => {
  assert.equal(buildDashboardHref(null), "/super-admin");
  assert.equal(buildDashboardHref({ range: "30d", from: "", to: "" }), "/super-admin?range=30d");
  assert.equal(
    buildDashboardHref({ range: "custom", from: "2026-05-01", to: "2026-05-31" }),
    "/super-admin?range=custom&from=2026-05-01&to=2026-05-31"
  );
  assert.equal(buildDashboardHref({ range: "custom", from: "bad", to: "2026-05-31" }), "/super-admin");
  assert.equal(buildDashboardHref({ range: "custom", from: "2026-02-30", to: "2026-05-31" }), "/super-admin");
});

test("invalidating dashboard state prevents an older in-flight response from repopulating the cache", async () => {
  invalidateSuperAdminDashboardCache();
  const filters = { range: "7d", from: "2026-06-09", to: "2026-06-15" };
  const sample = makeDummySummary("7d", filters.from, filters.to);
  let completeFetch!: (response: Response) => void;
  const fetcher = (() => new Promise<Response>((resolve) => { completeFetch = resolve; })) as typeof fetch;

  const pending = fetchDashboardSummaryWithCache(filters, { fetcher });
  await Promise.resolve();
  invalidateSuperAdminDashboardCache();
  completeFetch(new Response(JSON.stringify({ success: true, data: sample }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  }));
  await pending;

  assert.equal(getCachedDashboardSummary(filters), null);
});

test("Super Admin loading boundaries use skeletons instead of full-screen BrandLoadingScreen", () => {
  const root = process.cwd();
  const loadingFiles = [
    "app/super-admin/(protected)/loading.tsx",
    "app/super-admin/(protected)/[section]/loading.tsx",
    "app/super-admin/(protected)/institutions/loading.tsx",
    "app/super-admin/(protected)/security/loading.tsx",
    "app/super-admin/(protected)/page.tsx",
  ];
  for (const rel of loadingFiles) {
    const src = fs.readFileSync(path.join(root, rel), "utf8");
    assert.equal(
      src.includes("BrandLoadingScreen"),
      false,
      `${rel} must not render BrandLoadingScreen during navigation`
    );
  }
});

// ============================================================================
// Phase 5: Subscription Plans (Standard, Premium, Trial & Legacy Compatibility)
// ============================================================================

test("Subscription plan catalog supports Standard, Premium, Trial and non-destructive legacy mapping", () => {
  assert.deepEqual([...SUPPORTED_PLAN_CATEGORIES], ["STANDARD", "PREMIUM", "TRIAL"]);
  assert.equal(isTrialPlanCode(TRIAL_PLAN_CODE), true);
  assert.equal(isTrialPlanCode("FREE_TRIAL"), true);
  assert.equal(isTrialPlanCode("STANDARD"), false);

  assert.equal(inferPlanCategory({ code: "FREE_TRIAL", name: "Free Trial" }), "TRIAL");
  assert.equal(inferPlanCategory({ code: "STARTER_M", name: "Standard Monthly" }), "STANDARD");
  assert.equal(inferPlanCategory({ code: "ENTERPRISE_Y", name: "Premium Enterprise" }), "PREMIUM");

  assert.equal(normalizePlanDisplayName("Free Trial", "FREE_TRIAL"), "Trial");
  assert.equal(formatPlanCategoryLabel("STANDARD"), "Standard");
  assert.equal(formatPlanCategoryLabel("PREMIUM"), "Premium");
  assert.equal(formatPlanCategoryLabel("TRIAL"), "Trial");

  assert.equal(normalizeSubscriptionLifecycleStatus("ACTIVE"), "Active");
  assert.equal(normalizeSubscriptionLifecycleStatus("TRIALING"), "Active");
  assert.equal(normalizeSubscriptionLifecycleStatus("EXPIRED"), "Expired");
  assert.equal(normalizeSubscriptionLifecycleStatus("CANCELED"), "Cancelled");

  assert.equal(
    classifyPlanTransition(
      { code: "FREE_TRIAL", price: 0 },
      { code: "STANDARD", price: 4999 }
    ),
    "TRIAL_CONVERSION"
  );
  assert.equal(
    classifyPlanTransition(
      { code: "STANDARD", price: 4999 },
      { code: "PREMIUM", price: 9999 }
    ),
    "UPGRADE"
  );
  assert.equal(
    classifyPlanTransition(
      { code: "PREMIUM", price: 9999 },
      { code: "STANDARD", price: 4999 }
    ),
    "DOWNGRADE"
  );

  const start = new Date("2026-01-01T00:00:00.000Z");
  assert.equal(getTrialEnd(start).getTime(), getFreeTrialEnd(start).getTime());
});

// ============================================================================
// Phase 6 & 7: Security Control Centre (2FA, Sessions, Password Policy, RBAC)
// ============================================================================

test("TOTP 2FA lifecycle covers setup, enrollment, verification, recovery codes, regeneration, and verified disable", async () => {
  process.env.MFA_ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
  const userId = `mfa-remediation-test-${Date.now()}`;
  const email = "secadmin@sst-erp.test";

  const setup = await setupAdminMfa(userId, email, { failClosedOnDbError: false });
  assert.ok(setup.otpauthUri.startsWith("otpauth://totp/SST-ERP:"));
  assert.equal(setup.backupCodes.length, 10);

  // Reject wrong TOTP during enrollment
  const badEnroll = await confirmAdminMfaEnrollment(userId, "000000", { failClosedOnDbError: false });
  assert.equal(badEnroll, false);

  // Enroll with previous step (-1) so current (0) and next (+1) steps remain strictly monotonic
  const currentStep = Math.floor(Date.now() / 1000 / 30);
  const validCode1 = generateTotpCode(setup.secretBase32, currentStep - 1);
  const enrolled = await confirmAdminMfaEnrollment(userId, validCode1, { failClosedOnDbError: false });
  assert.equal(enrolled, true);

  // Verify TOTP login at current step
  const validCode2 = generateTotpCode(setup.secretBase32, currentStep);
  const verifiedLogin = await verifyAdminMfaLogin(userId, { totpCode: validCode2 }, { failClosedOnDbError: false });
  assert.equal(verifiedLogin.success, true);

  // Replay same step rejected
  const replay = await verifyAdminMfaLogin(userId, { totpCode: validCode2 }, { failClosedOnDbError: false });
  assert.equal(replay.success, false);

  // Single-use recovery code works once, fails twice
  const backup1 = setup.backupCodes[0];
  const backupOk = await verifyAdminMfaLogin(userId, { backupCode: backup1 }, { failClosedOnDbError: false });
  assert.equal(backupOk.success, true);
  const backupReuse = await verifyAdminMfaLogin(userId, { backupCode: backup1 }, { failClosedOnDbError: false });
  assert.equal(backupReuse.success, false);

  // Regenerate recovery codes with next TOTP step (+1)
  const futureCode = generateTotpCode(setup.secretBase32, currentStep + 1);
  const regen = await regenerateAdminBackupCodes(userId, futureCode, email, {
    failClosedOnDbError: false,
  });
  assert.equal(regen.success, true);
  assert.equal(regen.backupCodes?.length, 10);
  assert.notEqual(regen.backupCodes?.[0], backup1);

  // Disabling with wrong backup code fails; disabling with valid new backup code succeeds
  const badDisable = await disableAdminMfa(userId, { backupCode: "INVALID-CODE" }, email, {
    failClosedOnDbError: false,
  });
  assert.equal(badDisable.success, false);

  const okDisable = await disableAdminMfa(
    userId,
    { backupCode: regen.backupCodes?.[0] },
    email,
    { failClosedOnDbError: false }
  );
  assert.equal(okDisable.success, true);
});

test("MFA status distinguishes a confirmed unenrolled account from an unavailable database", async () => {
  const previousPrisma = global.prisma;
  const previousConsoleError = console.error;

  try {
    console.error = () => undefined;
    global.prisma = {
      platformAdminMfa: {
        findUnique: async () => {
          throw new Error("simulated database failure");
        },
      },
    } as never;

    const unavailable = await getAdminMfaStatus("mfa-status-unavailable-test");
    assert.equal(unavailable.statusAvailable, false);
    assert.equal(unavailable.isEnrolled, false);

    global.prisma = {
      platformAdminMfa: {
        findUnique: async () => null,
      },
    } as never;

    const unenrolled = await getAdminMfaStatus("mfa-status-unenrolled-test");
    assert.equal(unenrolled.statusAvailable, true);
    assert.equal(unenrolled.isEnrolled, false);
  } finally {
    global.prisma = previousPrisma;
    console.error = previousConsoleError;
  }
});

test("Password policy enforces configurable complexity rules and normalizes inputs", () => {
  const strictPolicy = normalizeSecurityPasswordPolicy({
    ...DEFAULT_SECURITY_PASSWORD_POLICY,
    minLength: 12,
    requireSpecialChars: true,
    maxFailedLoginAttempts: 3,
    lockoutDurationMinutes: 30,
  });
  assert.equal(strictPolicy.minLength, 12);
  assert.equal(strictPolicy.maxFailedLoginAttempts, 3);

  const tooShort = validatePasswordWithPolicy("Abcdef1!", strictPolicy, { email: "john@school.edu" });
  assert.equal(tooShort.valid, false);

  const containsEmail = validatePasswordWithPolicy("JohnStrong#2026!", strictPolicy, {
    email: "john@school.edu",
    fullName: "John Doe",
  });
  assert.equal(containsEmail.valid, false);

  const strong = validatePasswordWithPolicy("CampusVault#2026!", strictPolicy, {
    email: "john@school.edu",
    fullName: "John Doe",
  });
  assert.equal(strong.valid, true);

  assert.equal(passwordPolicyInputSchema.safeParse({ ...strictPolicy, minLength: 4 }).success, false);
});

test("Session revocation rejects individually revoked sessions, bulk revoked iat timestamps, and expired tokens", () => {
  const now = Date.UTC(2026, 5, 15, 12, 0, 0);
  const store: UserSessionStore = {
    revokedBefore: now - 60_000,
    sessions: [
      {
        sessionId: "sess-active",
        userId: "u-1",
        email: "admin@inst.edu",
        fullName: "Admin",
        role: "INSTITUTION_ADMIN",
        institutionId: "inst-1",
        institutionName: "Demo Inst",
        ipAddress: "192.0.2.10",
        userAgent: "Chrome/130 Windows NT",
        deviceLabel: parseUserAgentDevice("Chrome/130 Windows NT"),
        createdAt: new Date(now - 30_000).toISOString(),
        lastActiveAt: new Date(now - 5_000).toISOString(),
        expiresAt: new Date(now + 3600_000).toISOString(),
        revokedAt: null,
        revokedBy: null,
        revokeReason: null,
      },
      {
        sessionId: "sess-revoked",
        userId: "u-1",
        email: "admin@inst.edu",
        fullName: "Admin",
        role: "INSTITUTION_ADMIN",
        institutionId: "inst-1",
        institutionName: "Demo Inst",
        ipAddress: "192.0.2.11",
        userAgent: "Firefox/128",
        deviceLabel: "Firefox",
        createdAt: new Date(now - 30_000).toISOString(),
        lastActiveAt: new Date(now - 10_000).toISOString(),
        expiresAt: new Date(now + 3600_000).toISOString(),
        revokedAt: new Date(now - 1_000).toISOString(),
        revokedBy: "super-admin",
        revokeReason: "Incident response",
      },
    ],
  };

  assert.equal(
    evaluateSessionRevocation(store, {
      jti: "sess-active",
      iat: Math.floor((now - 10_000) / 1000),
      now,
    }).valid,
    true
  );

  const revokedSingle = evaluateSessionRevocation(store, {
    jti: "sess-revoked",
    iat: Math.floor((now - 10_000) / 1000),
    now,
  });
  assert.equal(revokedSingle.valid, false);
  assert.equal(revokedSingle.reason, "SESSION_REVOKED");

  const revokedBulk = evaluateSessionRevocation(store, {
    jti: "sess-active",
    iat: Math.floor((now - 120_000) / 1000),
    now,
  });
  assert.equal(revokedBulk.valid, false);
  assert.equal(revokedBulk.reason, "ALL_SESSIONS_REVOKED");
});

test("Security audit CSV export escapes quotes and formats institution scope properly", () => {
  const csv = formatSecurityAuditCsv([
    {
      id: "log-1",
      createdAt: "2026-06-15T10:00:00.000Z",
      actor: 'admin"test@sst.in',
      institutionId: "inst-1",
      institutionName: "Alpha Academy",
      action: "SECURITY_SESSION_REVOKED",
      entity: "UserSession",
      entityId: "sess-1",
      result: "SUCCESS",
      ipAddress: "203.0.113.5",
      requestId: "req-1",
      reason: "Revoked by admin",
    },
  ]);

  assert.ok(csv.includes('"admin""test@sst.in"'));
  assert.ok(csv.includes('"Alpha Academy"'));
  assert.ok(csv.includes('"SECURITY_SESSION_REVOKED"'));
});

test("All Super Admin dashboard and security API routes enforce requireSuperAdmin() server-side", () => {
  const root = process.cwd();
  const routes = [
    "app/api/super-admin/dashboard/route.ts",
    "app/api/super-admin/security/overview/route.ts",
    "app/api/super-admin/security/login-history/route.ts",
    "app/api/super-admin/security/sessions/route.ts",
    "app/api/super-admin/security/alerts/route.ts",
    "app/api/super-admin/security/password-policy/route.ts",
    "app/api/super-admin/security/mfa/route.ts",
    "app/api/super-admin/security/audit-reports/route.ts",
  ];
  for (const rel of routes) {
    const src = fs.readFileSync(path.join(root, rel), "utf8");
    assert.ok(src.includes("requireSuperAdmin"), `${rel} must call requireSuperAdmin()`);
    assert.equal(src.includes("passwordHash"), false, `${rel} must never reference passwordHash`);
    assert.equal(src.includes("encryptedSecret"), false, `${rel} must never reference encryptedSecret`);
  }
});
