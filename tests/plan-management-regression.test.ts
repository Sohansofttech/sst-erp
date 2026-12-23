import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as planHelpers from "../lib/billing/subscription-plan";
import { isSubscriptionCurrentlyEffective, selectCurrentSubscription, type SubscriptionSelectionRecord } from "../lib/billing/subscription-selection";

const realRequire = createRequire(__filename);
const id = "550e8400-e29b-41d4-a716-446655440000";

function loadModule(path: string, stubs: Record<string, unknown>) {
  const source = readFileSync(path, "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const exports: Record<string, (...args: never[]) => Promise<unknown>> = {};
  runInNewContext(compiled, {
    exports,
    require: (name: string) => name in stubs ? stubs[name] : realRequire(name),
    console,
    BigInt,
  }, { filename: path });
  return exports;
}

function harness() {
  const writes: Record<string, unknown>[] = [];
  const subscriptionWrites: Record<string, unknown>[] = [];
  const subscriptionEvents: Record<string, unknown>[] = [];
  const platformAuditLogs: Record<string, unknown>[] = [];
  const subscriptionUpdateIds: string[] = [];
  let currentSubscription: Record<string, unknown> | null = null;
  let targetInstitutionId = id;
  let targetInstitutionCode = "PR101";
  let superAdminAuthorized = true;
  let failPlatformAuditWrite = false;
  let transactionCalls = 0;
  let cacheInvalidations = 0;
  let stored: Record<string, unknown> = {
    id, code: "BASIC", price: 100, currency: "INR", billingCycle: "MONTHLY", customCycleDays: null,
    studentLimit: 50, maxUsers: 7, storageLimitMb: null, archivedAt: null,
    _count: { subscriptions: 1 },
  };
  const tx = {
    $queryRaw: async () => [{ id: targetInstitutionId, code: targetInstitutionCode, archivedAt: null }],
    platformFeature: { count: async () => 0 },
    platformInstitution: { findUnique: async () => ({ id, name: "Institution", type: "SCHOOL" }) },
    platformSetting: { findUnique: async () => null },
    subscriptionPlan: {
      findUnique: async () => stored,
      findFirst: async ({ where }: { where?: { code?: { notIn?: string[] } } } = {}) =>
        where?.code?.notIn?.includes(String(stored.code)) ? null : stored,
      create: async ({ data }: { data: Record<string, unknown> }) => { writes.push(data); stored = { ...stored, ...data }; return { id }; },
      update: async ({ data }: { data: Record<string, unknown> }) => { writes.push(data); stored = { ...stored, ...data }; return { id }; },
    },
    institutionSubscription: {
      findFirst: async ({ where }: { where?: { id?: string | { not?: string } } } = {}) =>
        typeof where?.id === "string" ? currentSubscription : null,
      findUnique: async () => currentSubscription,
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => { subscriptionUpdateIds.push(where.id); subscriptionWrites.push(data); currentSubscription = { ...currentSubscription, ...data }; return currentSubscription; },
    },
    subscriptionEvent: { create: async ({ data }: { data: Record<string, unknown> }) => { subscriptionEvents.push(data); } },
    planFeature: { deleteMany: async () => {}, createMany: async () => {} },
    platformAuditLog: { create: async ({ data }: { data: Record<string, unknown> }) => { if (failPlatformAuditWrite) throw new Error("audit write failed"); platformAuditLogs.push(data); } },
  };
  const prisma = {
    $transaction: async (fn: (value: typeof tx) => Promise<unknown>) => {
      transactionCalls += 1;
      const originalSubscription = currentSubscription ? { ...currentSubscription } : null;
      const originalSubscriptionWriteCount = subscriptionWrites.length;
      const originalEventCount = subscriptionEvents.length;
      const originalAuditCount = platformAuditLogs.length;
      const originalUpdateIdCount = subscriptionUpdateIds.length;
      try {
        return await fn(tx);
      } catch (error) {
        currentSubscription = originalSubscription;
        subscriptionWrites.length = originalSubscriptionWriteCount;
        subscriptionEvents.length = originalEventCount;
        platformAuditLogs.length = originalAuditCount;
        subscriptionUpdateIds.length = originalUpdateIdCount;
        throw error;
      }
    },
    subscriptionPlan: { findUnique: async () => stored },
    institutionSubscription: { findUnique: async () => currentSubscription },
  };
  const common = {
    "@prisma/client": { Prisma: { PrismaClientKnownRequestError: class extends Error {}, TransactionIsolationLevel: { Serializable: "Serializable" } } },
    "next/cache": { revalidatePath: () => {} },
    "@/lib/super-admin/prisma": { prisma },
    "@/lib/super-admin/require-super-admin": { requireSuperAdmin: async () => { if (!superAdminAuthorized) throw new Error("Super Admin access is required."); return { id }; } },
    "@/lib/institution-type-config": {},
    "@/lib/subscriptions/plan-availability": {
      availablePlanCodeFilter: () => ({ code: { notIn: ["AIT2026", "AIT2027"] } }),
    },
    "@/lib/subscriptions/management-data": { invalidatePlanCatalogueCache: () => { cacheInvalidations += 1; } },
  };
  const management = loadModule("app/subscriptions/actions.ts", {
    ...common,
    "@/lib/billing/subscription-period": {},
    "@/lib/subscriptions/management-data": { hasStudentLimitColumn: async () => true },
  });
  const superAdmin = loadModule("app/super-admin/(protected)/[section]/actions.ts", {
    ...common,
    "@/lib/billing/subscription-plan": planHelpers,
    "@/app/subscriptions/actions": {
      manageInstitutionSubscription: async () => ({ success: false, message: "Paid plans must be renewed through the institution checkout after verified payment." }),
    },
  });
  return { writes, subscriptionWrites, subscriptionUpdateIds, subscriptionEvents, platformAuditLogs, management, superAdmin, getStored: () => stored, setStored: (value: Record<string, unknown>) => { stored = value; }, setCurrentSubscription: (value: Record<string, unknown>) => { currentSubscription = value; }, getCurrentSubscription: () => currentSubscription, setTargetInstitutionId: (value: string) => { targetInstitutionId = value; }, setTargetInstitutionCode: (value: string) => { targetInstitutionCode = value; }, setSuperAdminAuthorized: (value: boolean) => { superAdminAuthorized = value; }, setFailPlatformAuditWrite: (value: boolean) => { failPlatformAuditWrite = value; }, getTransactionCalls: () => transactionCalls, getCacheInvalidations: () => cacheInvalidations };
}

const input = {
  code: "BASIC", name: "Basic", description: "", price: 100, currency: "INR",
  billingCycle: "MONTHLY", customCycleDays: null, studentLimit: 50, storageLimitMb: null,
  institutionTypes: ["SCHOOL", "ACADEMY"], isActive: true, features: [], maxUsers: 123,
};

function form() {
  const data = new FormData();
  for (const [key, value] of Object.entries(input)) {
    if (key === "institutionTypes") for (const type of value as string[]) data.append(key, type);
    else if (value !== null && !Array.isArray(value)) data.set(key, String(value));
  }
  return data;
}

test("management create and edit persist student limit and types without writing legacy data", async () => {
  const h = harness();
  assert.equal((await h.management.saveSubscriptionPlan(input as never) as { success: boolean }).success, true);
  assert.equal(h.writes[0].studentLimit, 50);
  assert.deepEqual(Array.from(h.writes[0].institutionTypes as string[]), input.institutionTypes);
  assert.equal("maxUsers" in h.writes[0], false);
  assert.equal(h.getStored().maxUsers, 7);

  assert.equal((await h.management.saveSubscriptionPlan({ ...input, id } as never) as { success: boolean }).success, true);
  assert.equal("maxUsers" in h.writes[1], false);
  assert.equal(h.writes[1].studentLimit, 50);
  assert.deepEqual(Array.from(h.writes[1].institutionTypes as string[]), input.institutionTypes);
  assert.equal(h.getStored().maxUsers, 7);
  const denied = await h.management.saveSubscriptionPlan({ ...input, id, studentLimit: 51 } as never) as { success: boolean };
  assert.equal(denied.success, false);
  assert.equal(h.writes.length, 2);
  const invalid = await h.management.saveSubscriptionPlan({ ...input, institutionTypes: ["OTHER"] } as never) as { success: boolean };
  assert.equal(invalid.success, false);
});

test("institution subscription assignment rejects the internal test plan code", async () => {
  const h = harness();
  h.setStored({ ...h.getStored(), code: "AIT2026", name: "Aarohan Institute of Technology (TEST)" });

  const result = await h.management.manageInstitutionSubscription({
    institutionId: id,
    subscriptionId: null,
    action: "assign",
    planId: id,
  } as never) as { success?: boolean; message?: string };

  assert.equal(result.success, false);
  assert.match(result.message ?? "", /active plan/i);

  const formData = new FormData();
  formData.set("institutionId", id);
  formData.set("planId", id);
  await assert.rejects(h.superAdmin.createInstitutionSubscription(formData as never), /selected plan is not active/i);
});

test("detached historical subscriptions reject Super Admin lifecycle changes and renewals", async () => {
  const h = harness();
  h.setCurrentSubscription({ institutionId: null, status: "EXPIRED", plan: { code: "STANDARD" } });
  const statusForm = new FormData();
  statusForm.set("id", id);
  statusForm.set("status", "EXPIRED");
  await assert.rejects(h.superAdmin.setSubscriptionStatus(statusForm as never), /retained as historical billing data and cannot be changed/);
  statusForm.set("status", "ACTIVE");
  await assert.rejects(h.superAdmin.setSubscriptionStatus(statusForm as never), /retained as historical billing data and cannot be changed/);
  const renewForm = new FormData();
  renewForm.set("id", id);
  await assert.rejects(h.superAdmin.renewSubscription(renewForm as never), /Historical billing records cannot be renewed/);
  assert.equal(h.subscriptionWrites.length, 0, "detached billing history is never modified by lifecycle actions");
});

test("subscription extension persists the selected custom expiry and preserves the existing subscription row", async () => {
  const h = harness();
  h.setCurrentSubscription({
    id: "550e8400-e29b-41d4-a716-446655440001", institutionId: id, planId: id, status: "ACTIVE",
    startsAt: new Date("2026-12-01T00:00:00.000Z"), endsAt: new Date("2027-01-15T23:59:59.999Z"),
    plan: { id, code: "BASIC", name: "Basic", price: 100, billingCycle: "MONTHLY", customCycleDays: null },
  });
  const result = await h.management.manageInstitutionSubscription({
    institutionId: id, subscriptionId: "550e8400-e29b-41d4-a716-446655440001", action: "extend", endsAt: "2027-03-01",
  } as never) as { success: boolean; message: string };

  assert.equal(result.success, true);
  assert.equal(h.subscriptionWrites.length, 1);
  assert.equal((h.subscriptionWrites[0].endsAt as Date).toISOString(), "2027-03-01T23:59:59.999Z");
  assert.equal(h.subscriptionEvents.length, 1);
  assert.equal(h.subscriptionEvents[0].action, "EXTEND");
});

test("subscription extension rejects an expiry that does not extend the current period", async () => {
  const h = harness();
  h.setCurrentSubscription({
    id: "550e8400-e29b-41d4-a716-446655440001", institutionId: id, planId: id, status: "ACTIVE",
    startsAt: new Date("2026-12-01T00:00:00.000Z"), endsAt: new Date("2027-01-15T23:59:59.999Z"),
    plan: { id, code: "BASIC", name: "Basic", price: 100, billingCycle: "MONTHLY", customCycleDays: null },
  });
  const result = await h.management.manageInstitutionSubscription({
    institutionId: id, subscriptionId: "550e8400-e29b-41d4-a716-446655440001", action: "extend", endsAt: "2027-01-15",
  } as never) as { success: boolean; message: string };

  assert.equal(result.success, false);
  assert.match(result.message, /after the current subscription expiry/i);
  assert.equal(h.subscriptionWrites.length, 0);
  assert.equal(h.subscriptionEvents.length, 0);
});

const approvedInstitutionId = "9b16966d-b271-4578-a26b-ecd6a1be51b9";
const approvedTrialSubscriptionId = "3892b497-9961-48ee-b948-9cb2151d107e";

function approvedTrialForm(institutionId = approvedInstitutionId, subscriptionId = approvedTrialSubscriptionId) {
  const formData = new FormData();
  formData.set("institutionId", institutionId);
  formData.set("subscriptionId", subscriptionId);
  return formData;
}

function reactivateApprovedTrial(h: ReturnType<typeof harness>, formData: FormData) {
  const action = h.superAdmin.reactivateApprovedComplimentaryTrial as unknown as (
    previousState: { success: boolean; message: string },
    submittedData: FormData,
  ) => Promise<{ success: boolean; message: string }>;
  return action({ success: false, message: "" }, formData);
}

function renewWithFeedback(h: ReturnType<typeof harness>, formData: FormData) {
  const action = h.superAdmin.renewSubscriptionWithFeedback as unknown as (
    previousState: { success: boolean; message: string },
    submittedData: FormData,
  ) => Promise<{ success: boolean; message: string }>;
  return action({ success: false, message: "" }, formData);
}

function expiredApprovedTrial() {
  return {
    id: approvedTrialSubscriptionId,
    institutionId: approvedInstitutionId,
    status: "EXPIRED",
    startsAt: new Date("2026-12-01T16:54:58.535Z"),
    endsAt: new Date("2026-12-15T16:54:58.535Z"),
    cancelledAt: null,
    plan: { code: "TRIAL", price: 0, isActive: true, archivedAt: null },
  };
}

test("approved complimentary trial reactivation restores access and writes an actor-attributed audit", async () => {
  const h = harness();
  h.setTargetInstitutionId(approvedInstitutionId);
  h.setCurrentSubscription(expiredApprovedTrial());

  const result = await reactivateApprovedTrial(h, approvedTrialForm());

  assert.equal(result.success, true);
  assert.match(result.message, /31 January 2027/);
  assert.equal(h.subscriptionWrites.length, 1);
  assert.equal(h.subscriptionWrites[0].status, "TRIALING");
  assert.deepEqual(h.subscriptionUpdateIds, [approvedTrialSubscriptionId]);
  assert.equal((h.subscriptionWrites[0].endsAt as Date).toISOString(), "2027-01-31T18:29:59.999Z");
  assert.equal((h.subscriptionWrites[0].renewsAt as Date).toISOString(), "2027-01-31T18:29:59.999Z");
  assert.equal(h.subscriptionEvents.length, 1);
  assert.equal(h.subscriptionEvents[0].action, "COMPLIMENTARY_TRIAL_REACTIVATED");
  assert.equal(h.subscriptionEvents[0].actorId, id);
  assert.equal(h.platformAuditLogs.length, 1);
  assert.equal(h.platformAuditLogs[0].userId, id);
  assert.equal(h.platformAuditLogs[0].action, "COMPLIMENTARY_TRIAL_REACTIVATED");
  const metadata = h.platformAuditLogs[0].metadata as Record<string, unknown>;
  assert.equal(metadata.previousStatus, "EXPIRED");
  assert.equal(metadata.newStatus, "TRIALING");
  assert.equal(metadata.previousExpiry, "2026-12-15T16:54:58.535Z");
  assert.equal(metadata.newExpiry, "2027-01-31T18:29:59.999Z");
  assert.equal(metadata.actorId, id);
  assert.equal(metadata.reason, "Project owner approved complimentary trial extension through 31 January 2027.");
  assert.equal(typeof metadata.actionAt, "string");

  const activeTrial = h.getCurrentSubscription() as unknown as SubscriptionSelectionRecord;
  const pendingTestPlan: SubscriptionSelectionRecord = {
    id: "2d5e4327-dc94-4b2b-9a68-89f89ccacb49",
    institutionId: approvedInstitutionId,
    status: "PAST_DUE",
    startsAt: new Date("2026-12-22T00:00:00.000Z"),
    endsAt: null,
    createdAt: new Date("2026-12-22T11:25:45.779Z"),
    events: [{ id: "pending-event", action: "ASSIGNED_PENDING_PAYMENT", createdAt: new Date("2026-12-22T11:25:45.779Z") }],
  };
  const accessCheckAt = new Date("2026-12-23T12:00:00.000Z");
  const selected = selectCurrentSubscription([activeTrial, pendingTestPlan], approvedInstitutionId, accessCheckAt);
  assert.equal(selected?.id, approvedTrialSubscriptionId);
  assert.equal(isSubscriptionCurrentlyEffective(selected!, accessCheckAt), true);

  const duplicate = await reactivateApprovedTrial(h, approvedTrialForm());
  assert.equal(duplicate.success, false);
  assert.equal(h.subscriptionWrites.length, 1, "a second action cannot update the reactivated Trial again");
  assert.equal(h.subscriptionEvents.length, 1);
  assert.equal(h.platformAuditLogs.length, 1);
});

test("complimentary trial reactivation rejects an unauthenticated actor before opening a transaction", async () => {
  const h = harness();
  h.setSuperAdminAuthorized(false);
  await assert.rejects(reactivateApprovedTrial(h, approvedTrialForm()), /Super Admin access is required/i);
  assert.equal(h.getTransactionCalls(), 0);
  assert.equal(h.subscriptionWrites.length, 0);
  assert.equal(h.platformAuditLogs.length, 0);
});

test("complimentary trial reactivation rejects a different institution or subscription", async () => {
  const h = harness();
  const wrongInstitution = await reactivateApprovedTrial(h, approvedTrialForm("550e8400-e29b-41d4-a716-446655440099"));
  const wrongSubscription = await reactivateApprovedTrial(h, approvedTrialForm(approvedInstitutionId, "550e8400-e29b-41d4-a716-446655440098"));
  assert.equal(wrongInstitution.success, false);
  assert.equal(wrongSubscription.success, false);
  assert.equal(h.getTransactionCalls(), 0);
  assert.equal(h.subscriptionWrites.length, 0);
});

test("complimentary trial reactivation stops when the locked institution code does not match PR101", async () => {
  const h = harness();
  h.setTargetInstitutionId(approvedInstitutionId);
  h.setTargetInstitutionCode("OTHER");
  h.setCurrentSubscription(expiredApprovedTrial());

  const result = await reactivateApprovedTrial(h, approvedTrialForm());

  assert.equal(result.success, false);
  assert.match(result.message, /not found as an active platform institution/i);
  assert.equal(h.subscriptionWrites.length, 0);
  assert.equal(h.subscriptionEvents.length, 0);
  assert.equal(h.platformAuditLogs.length, 0);
});

test("complimentary trial reactivation leaves the unpaid Test plan unchanged", async () => {
  const h = harness();
  h.setTargetInstitutionId(approvedInstitutionId);
  const unpaidTest = {
    id: approvedTrialSubscriptionId,
    institutionId: approvedInstitutionId,
    status: "PAST_DUE",
    startsAt: new Date("2026-12-22T00:00:00.000Z"),
    endsAt: null,
    cancelledAt: null,
    plan: { code: "CSST", price: 2999, isActive: true, archivedAt: null },
  };
  h.setCurrentSubscription(unpaidTest);

  const result = await reactivateApprovedTrial(h, approvedTrialForm());

  assert.equal(result.success, false);
  assert.deepEqual(h.getCurrentSubscription(), unpaidTest);
  assert.equal(h.subscriptionWrites.length, 0);
  assert.equal(h.subscriptionEvents.length, 0);
  assert.equal(h.platformAuditLogs.length, 0);
});

test("complimentary trial reactivation rolls back if the platform audit entry cannot be written", async () => {
  const h = harness();
  h.setTargetInstitutionId(approvedInstitutionId);
  const expiredTrial = expiredApprovedTrial();
  h.setCurrentSubscription(expiredTrial);
  h.setFailPlatformAuditWrite(true);

  const result = await reactivateApprovedTrial(h, approvedTrialForm());

  assert.equal(result.success, false);
  assert.deepEqual(h.getCurrentSubscription(), expiredTrial);
  assert.equal(h.subscriptionWrites.length, 0);
  assert.equal(h.subscriptionEvents.length, 0);
  assert.equal(h.platformAuditLogs.length, 0);
});

test("renewal feedback returns an expected paid-plan validation message instead of throwing", async () => {
  const h = harness();
  h.setCurrentSubscription({
    id: approvedTrialSubscriptionId,
    institutionId: approvedInstitutionId,
    status: "PAST_DUE",
    plan: { code: "CSST" },
  });
  const formData = new FormData();
  formData.set("id", approvedTrialSubscriptionId);

  const result = await renewWithFeedback(h, formData);

  assert.equal(result.success, false);
  assert.match(result.message, /paid plans must be renewed through the institution checkout after verified payment/i);
});

test("Billing row uses the dedicated Trial action and no longer binds Trial reactivation to Renew", () => {
  const billingPage = readFileSync("app/super-admin/(protected)/[section]/page.tsx", "utf8");
  const trialAction = readFileSync("components/super-admin/approved-trial-reactivation-action.tsx", "utf8");
  const renewalAction = readFileSync("components/super-admin/subscription-renewal-action.tsx", "utf8");
  assert.match(billingPage, /row\.__reactivateApprovedTrial === "true" \? <ApprovedTrialReactivationAction/);
  assert.doesNotMatch(billingPage, /<form action=\{renewSubscription\}/);
  assert.match(trialAction, /useActionState\(reactivateApprovedComplimentaryTrial/);
  assert.doesNotMatch(trialAction, /renewSubscription/);
  assert.match(renewalAction, /useActionState\(renewSubscriptionWithFeedback/);
});

test("super admin forms persist student limit and types without rewriting legacy values", async () => {
  const h = harness();
  await h.superAdmin.createPlan(form() as never);
  assert.equal(h.writes[0].studentLimit, 50);
  assert.deepEqual(Array.from(h.writes[0].institutionTypes as string[]), input.institutionTypes);
  assert.equal("maxUsers" in h.writes[0], false);
  const update = form();
  update.set("id", id);
  await h.superAdmin.updatePlan(update as never);
  assert.equal("maxUsers" in h.writes[1], false);
  assert.equal(h.writes[1].studentLimit, 50);
  assert.deepEqual(Array.from(h.writes[1].institutionTypes as string[]), input.institutionTypes);
  assert.equal(h.getStored().maxUsers, 7);
  update.set("studentLimit", "51");
  await assert.rejects(h.superAdmin.updatePlan(update as never), /existing subscription terms/);
  assert.equal(h.writes.length, 2);
});

test("plan availability changes invalidate the Subscription Center catalogue cache", async () => {
  const h = harness();
  const formData = new FormData();
  formData.set("id", id);
  formData.set("active", "false");
  await h.superAdmin.setPlanActive(formData as never);
  assert.equal(h.getCacheInvalidations(), 1);
  assert.equal(h.getStored().isActive, false);
});

test("plan API forwards compatible types and rejects invalid types", async () => {
  let forwarded: Record<string, unknown> | undefined;
  const route = loadModule("app/api/subscription/plans/route.ts", {
    "next/server": { NextResponse: { json: (body: unknown, init?: { status: number }) => ({ body, status: init?.status }) } },
    "@/lib/super-admin/require-super-admin": { requireSuperAdmin: async () => ({ id }) },
    "@/lib/subscriptions/management-data": {},
    "@/lib/subscriptions/api-auth": {},
    "@/app/subscriptions/actions": { saveSubscriptionPlan: async (body: Record<string, unknown>) => { forwarded = body; return { success: true }; } },
  });
  const request = (body: unknown) => ({ json: async () => body });
  await route.POST(request(input) as never);
  assert.equal(forwarded?.studentLimit, 50);
  assert.deepEqual(Array.from(forwarded?.institutionTypes as string[]), input.institutionTypes);
  assert.equal("maxUsers" in forwarded!, false);
  await route.POST(request({ ...input, institutionTypes: undefined }) as never);
  assert.deepEqual(Array.from(forwarded?.institutionTypes as string[]), []);
  const response = await route.POST(request({ ...input, institutionTypes: ["OTHER"] }) as never) as { status: number };
  assert.equal(response.status, 400);
});

test("plan interfaces and displays do not expose the legacy user limit", () => {
  for (const file of [
    "app/super-admin/(protected)/[section]/page.tsx", "components/subscriptions/Management.tsx",
    "components/subscriptions/SubscriptionSection.tsx", "components/admin/InstitutionSubscriptions.tsx",
    "app/subscription/page.tsx", "lib/subscriptions/management-data.ts",
  ]) {
    assert.doesNotMatch(readFileSync(file, "utf8"), /maxUsers|legacy user limit|maximum users/i, file);
  }
});
