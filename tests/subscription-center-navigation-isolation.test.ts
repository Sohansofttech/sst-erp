import assert from "node:assert/strict";
import crypto, { createHmac } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { NextRequest } from "next/server";
import db from "../lib/db";
import { AUTH_COOKIE_NAME, computePasswordSignature, signToken } from "../lib/auth/jwt";
import { BILLING_SESSION_COOKIE_NAME } from "../lib/auth/billing-session";
import { getSession } from "../lib/auth/session";
import { GET as adminSubscriptionGet } from "../app/api/admin/subscription/route";
import { GET as portalSubscriptionGet } from "../app/api/subscription/route";
import { GET as billingHistoryGet } from "../app/api/admin/subscriptions/history/route";
import { POST as subscriptionOrderPost } from "../app/api/admin/subscriptions/order/route";
import { POST as subscriptionVerifyPost } from "../app/api/admin/subscriptions/verify/route";
import { POST as authMeLogoutPost } from "../app/api/auth/me/route";
import { POST as billingHandoffIssuePost } from "../app/api/subscription/handoff/route";
import { POST as billingHandoffConsumePost } from "../app/api/subscription/handoff/consume/route";
import { createRequire } from "node:module";
import {
  getInstitutionBillingData,
  getInstitutionBillingInvoices,
} from "../lib/subscriptions/institution-billing-data";
import { getInvoiceRegister } from "../lib/subscriptions/management-data";

const nodeRequire = createRequire(__filename);

async function loadPortalData() {
  const Module = nodeRequire("node:module");
  const origLoad = Module._load;
  Module._load = function patchedLoad(request: string, parent: unknown, isMain: boolean) {
    if (request === "next/server") {
      const actual = origLoad.call(this, request, parent, isMain);
      return { ...actual, connection: async () => undefined };
    }
    if (request === "next/navigation") {
      return {
        redirect: (url: string) => {
          throw new Error(`NEXT_REDIRECT:${url}`);
        },
        notFound: () => {
          throw new Error("NEXT_NOT_FOUND");
        },
      };
    }
    return origLoad.call(this, request, parent, isMain);
  };
  try {
    return await import("../lib/subscriptions/portal-data");
  } finally {
    Module._load = origLoad;
  }
}
import { countInstitutionStudents } from "../lib/billing/student-usage";
import {
  assertStudentRegistrationCapacity,
  StudentCapacityError,
} from "../lib/billing/student-capacity";
import { applySubscriptionPurchase } from "../lib/billing/subscription-settlement";

function readWorkspaceFile(relPath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relPath), "utf8");
}

async function makeSignedRequest(
  sessionPayload: {
    id: string;
    userId: string;
    email: string;
    name: string;
    role: string;
    institutionId: string;
    institutionName?: string;
    passwordSig: string;
  },
  url: string,
  options: {
    method?: string;
    body?: unknown;
    headers?: Record<string, string>;
    cookies?: Record<string, string>;
    useBearer?: boolean;
  } = {}
) {
  const token = await signToken(sessionPayload as never);
  const headers = new Headers(options.headers || {});
  if (options.useBearer !== false) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  const cookieParts = [`${AUTH_COOKIE_NAME}=${token}`];
  for (const [k, v] of Object.entries(options.cookies || {})) {
    cookieParts.push(`${k}=${encodeURIComponent(v)}`);
  }
  headers.set("cookie", cookieParts.join("; "));
  headers.set("origin", "http://localhost:3000");
  headers.set("host", "localhost:3000");
  if (options.body !== undefined) {
    headers.set("content-type", "application/json");
  }
  return new NextRequest(new URL(url, "http://localhost:3000"), {
    method: options.method || (options.body !== undefined ? "POST" : "GET"),
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
}

async function seedTenant(
  tag: string,
  instType: "SCHOOL" | "COLLEGE" | "ACADEMY",
  planConfig: {
    price: number;
    billingCycle?: "MONTHLY" | "YEARLY" | "CUSTOM";
    studentLimit: number | null;
    storageLimitMb: bigint;
    subStatus?: "ACTIVE" | "TRIALING" | "EXPIRED";
    endsAt?: Date | null;
  }
) {
  const institutionId = crypto.randomUUID();
  const userId = crypto.randomUUID();
  const platformUserId = crypto.randomUUID();
  const roleId = crypto.randomUUID();
  const planId = crypto.randomUUID();
  const subscriptionId = crypto.randomUUID();
  const invoiceId = crypto.randomUUID();
  const paymentId = crypto.randomUUID();

  const nonce = `${tag}-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const code = `SUBT${tag}${Date.now().toString().slice(-4)}${Math.floor(Math.random() * 100)}`;
  const slug = `subt-${nonce.toLowerCase()}`;
  const email = `subt.${nonce.toLowerCase()}@synth.local`;
  const passwordHash = `$2b$10$${crypto.randomBytes(24).toString("hex").slice(0, 53)}`;
  const billingCycle = planConfig.billingCycle ?? "MONTHLY";

  const createdPlanIds: string[] = [planId];

  const cleanup = async () => {
    await db.subscriptionCheckoutRequest.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.subscriptionEvent
      .deleteMany({ where: { subscription: { institutionId } } })
      .catch(() => {});
    await db.payment
      .deleteMany({ where: { invoice: { institutionId } } })
      .catch(() => {});
    await db.invoice.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.student.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.user.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.membershipRole.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.institutionMembership.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.role.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.institutionSubscription.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.platformUser.deleteMany({ where: { id: platformUserId } }).catch(() => {});
    await db.platformInstitution.deleteMany({ where: { id: institutionId } }).catch(() => {});
    await db.institution.deleteMany({ where: { id: institutionId } }).catch(() => {});
    for (const pid of createdPlanIds) {
      await db.subscriptionPlan.deleteMany({ where: { id: pid } }).catch(() => {});
    }
  };

  try {
    await db.institution.create({
      data: {
        id: institutionId,
        name: `Synth Sub Inst ${tag}`,
        code,
        slug,
        type: instType,
        status: "ACTIVE",
      },
    });

    await db.platformInstitution.create({
      data: {
        id: institutionId,
        name: `Synth Sub Inst ${tag}`,
        code,
        slug,
        type: instType,
        status: "ACTIVE",
      },
    });

    const plan = await db.subscriptionPlan.create({
      data: {
        id: planId,
        code: `PLAN_${tag}_${Date.now()}`.toUpperCase().slice(0, 36),
        name: `Plan ${tag} ${instType}`,
        description: `Plan for ${tag}`,
        billingCycle,
        customCycleDays: billingCycle === "CUSTOM" ? 14 : null,
        price: planConfig.price,
        currency: "INR",
        studentLimit: planConfig.studentLimit,
        storageLimitMb: planConfig.storageLimitMb,
        institutionTypes: [instType],
        isActive: true,
      },
    });

    const now = Date.now();
    const startsAt = new Date(now - 5 * 86400000);
    const endsAt =
      planConfig.endsAt !== undefined
        ? planConfig.endsAt
        : new Date(now + 25 * 86400000);

    const subscription = await db.institutionSubscription.create({
      data: {
        id: subscriptionId,
        institutionId,
        planId: plan.id,
        status: planConfig.subStatus ?? "ACTIVE",
        startsAt,
        endsAt,
      },
    });

    const invoiceNumber = `INV-${tag}-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    await db.invoice.create({
      data: {
        id: invoiceId,
        invoiceNumber,
        institutionId,
        subscriptionId: subscription.id,
        description: `${plan.name} charge`,
        currency: "INR",
        subtotal: planConfig.price,
        tax: 0,
        total: planConfig.price,
        status: "PAID",
        issuedAt: startsAt,
        paidAt: startsAt,
      },
    });

    const orderId = `order_${tag}${Date.now().toString().slice(-8)}`;
    const providerRef = `pay_${tag}${Date.now().toString().slice(-8)}`;
    await db.payment.create({
      data: {
        id: paymentId,
        invoiceId,
        amount: planConfig.price,
        currency: "INR",
        provider: "RAZORPAY_TEST",
        providerOrderId: orderId,
        providerReference: providerRef,
        status: "SUCCEEDED",
        paidAt: startsAt,
      },
    });

    const adminUser = await db.user.create({
      data: {
        id: userId,
        institution: { connect: { id: institutionId } },
        email,
        passwordHash,
        fullName: `Sub Admin ${tag}`,
        role: "INSTITUTION_ADMIN",
        isActive: true,
        status: "ACTIVE",
      },
    });

    await db.platformUser.create({
      data: {
        id: platformUserId,
        email,
        name: `Sub Admin ${tag}`,
        status: "ACTIVE",
      },
    });

    await db.role.create({
      data: {
        id: roleId,
        institutionId,
        name: "Institution Admin",
        code: "INSTITUTION_ADMIN",
      },
    });

    const membership = await db.institutionMembership.create({
      data: {
        institutionId,
        userId: platformUserId,
        status: "ACTIVE",
      },
    });

    await db.membershipRole.create({
      data: {
        institutionId,
        membershipId: membership.id,
        roleId,
      },
    });

    return {
      institutionId,
      institutionName: `Synth Sub Inst ${tag}`,
      plan,
      subscription,
      invoiceId,
      invoiceNumber,
      paymentId,
      orderId,
      providerRef,
      createdPlanIds,
      sessionPayload: {
        id: adminUser.id,
        userId: adminUser.id,
        email: adminUser.email,
        name: adminUser.fullName || `Sub Admin ${tag}`,
        role: "INSTITUTION_ADMIN",
        institutionId,
        institutionName: `Synth Sub Inst ${tag}`,
        passwordSig: computePasswordSignature(passwordHash),
      },
      cleanup,
    };
  } catch (err) {
    await cleanup();
    throw err;
  }
}

async function seedStudentForTenant(institutionId: string, tag: string) {
  const userId = crypto.randomUUID();
  const studentId = crypto.randomUUID();
  const nonce = `${tag}-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  await db.user.create({
    data: {
      id: userId,
      institutionId,
      email: `stud.${nonce.toLowerCase()}@synth.local`,
      passwordHash: `$2b$10$${crypto.randomBytes(24).toString("hex").slice(0, 53)}`,
      fullName: `Student ${nonce}`,
      role: "STUDENT",
      isActive: true,
      status: "ACTIVE",
    },
  });
  await db.student.create({
    data: {
      id: studentId,
      userId,
      institutionId,
      rollNumber: `ROLL-${nonce}`.slice(0, 32),
      admissionNumber: `ADM-${nonce}`.slice(0, 32),
      firstName: "Synth",
      lastName: tag,
      fullName: `Student ${nonce}`,
    },
  });
  return studentId;
}

test("NAV-1: Institution Admin Subscription Center entry points open in a protected new tab without hijacking unrelated links", () => {
  const sidebar = readWorkspaceFile("components/layout/AdminSidebar.tsx");
  assert.match(
    sidebar,
    /href:\s*"\/admin\/subscriptions",\s*label:\s*"Subscription Center",\s*icon:\s*CreditCard,\s*openInNewTab:\s*true/,
  );
  assert.match(
    sidebar,
    /target=\{opensNewTab \? "_blank" : undefined\}[\s\S]*?rel=\{opensNewTab \? "noopener noreferrer" : undefined\}/,
  );
  // Ensure unrelated sidebar links do not open in new tabs (Roles & Permissions / Audit Logs stay same-tab)
  assert.doesNotMatch(
    sidebar,
    /href:\s*"\/admin\/audit-logs"[^}]*openInNewTab:\s*true/,
  );

  const banner = readWorkspaceFile("components/admin/TrialSubscriptionBanner.tsx");
  const bannerLinks = banner.match(/<Link[\s\S]*?href="\/admin\/subscriptions"[\s\S]*?>/g) ?? [];
  assert.equal(bannerLinks.length, 4, "All 4 TrialSubscriptionBanner CTAs should be checked");
  for (const linkTag of bannerLinks) {
    assert.match(linkTag, /target="_blank"/);
    assert.match(linkTag, /rel="noopener noreferrer"/);
  }

  const divisionsPage = readWorkspaceFile("app/admin/divisions/page.tsx");
  assert.match(
    divisionsPage,
    /<Link\s+href="\/admin\/subscriptions"\s+target="_blank"\s+rel="noopener noreferrer"/,
  );

  const notifications = readWorkspaceFile("components/shared/NotificationDropdown.tsx");
  assert.match(
    notifications,
    /target=\{\s*item\.actionUrl === "\/admin\/subscriptions" \|\|\s*item\.actionUrl\.startsWith\("\/subscriptions"\)\s*\?\s*"_blank"\s*:\s*undefined\s*\}/,
  );
  assert.match(
    notifications,
    /rel=\{\s*item\.actionUrl === "\/admin\/subscriptions" \|\|\s*item\.actionUrl\.startsWith\("\/subscriptions"\)\s*\?\s*"noopener noreferrer"\s*:\s*undefined\s*\}/,
  );

  const instSubscriptions = readWorkspaceFile("components/admin/InstitutionSubscriptions.tsx");
  assert.match(instSubscriptions, /<form\s+action="\/subscriptions\/plans"/);
  assert.doesNotMatch(instSubscriptions, /<form\s+action="\/subscriptions"\s/);
});

test("NAV-2 & AUTH: Handoff preserves authenticated session to /subscriptions/plans and logout/switch clears billing cookie across tabs", async () => {
  const tenantA = await seedTenant("NAVA", "COLLEGE", { price: 1999, studentLimit: 500, storageLimitMb: BigInt(10240) });
  const tenantB = await seedTenant("NAVB", "SCHOOL", { price: 999, studentLimit: 200, storageLimitMb: BigInt(5120) });

  try {
    const issueRes = await billingHandoffIssuePost(
      await makeSignedRequest(tenantA.sessionPayload, "http://localhost:3000/api/subscription/handoff", {
        method: "POST",
        body: {},
      }),
    );
    assert.equal(issueRes.status, 200);
    const issueJson = await issueRes.json();
    const redirectUrl = new URL(issueJson.data.redirectUrl);
    const handoffToken = new URLSearchParams(redirectUrl.hash.slice(1)).get("handoff");
    assert.ok(handoffToken);

    const consumeRes = await billingHandoffConsumePost(
      await makeSignedRequest(tenantA.sessionPayload, "http://localhost:3000/api/subscription/handoff/consume", {
        method: "POST",
        body: { token: handoffToken },
      }),
    );
    assert.equal(consumeRes.status, 200);
    const consumeJson = await consumeRes.json();
    assert.equal(consumeJson.data.redirectUrl, "/subscriptions/plans");
    const billingCookieA = consumeRes.cookies.get(BILLING_SESSION_COOKIE_NAME)?.value;
    assert.ok(billingCookieA, "handoff consume must issue erp_billing_session cookie");

    // Simulate switching ERP login to Institution B in original tab while stale billing cookie A still exists
    const tokenB = await signToken(tenantB.sessionPayload as never);
    const reqSwitched = new NextRequest("http://localhost:3000/subscriptions/plans", {
      headers: new Headers({
        cookie: `${BILLING_SESSION_COOKIE_NAME}=${encodeURIComponent(billingCookieA)}; ${AUTH_COOKIE_NAME}=${encodeURIComponent(tokenB)}`,
      }),
    });
    const resolvedOnPlans = await getSession(reqSwitched);
    assert.equal(
      resolvedOnPlans?.institutionId,
      tenantB.institutionId,
      "Stale billing session cookie must never override newly signed-in Institution B",
    );

    // ERP logout clears BOTH ERP session cookies and billing session cookie
    const logoutRes = await authMeLogoutPost();
    assert.equal(logoutRes.status, 200);
    assert.equal(logoutRes.cookies.get(BILLING_SESSION_COOKIE_NAME)?.value, "");
    assert.equal(logoutRes.cookies.get(AUTH_COOKIE_NAME)?.value, "");
    assert.equal(logoutRes.cookies.get("sst_session")?.value, "");

    const loginSrc = readWorkspaceFile("app/api/auth/login/route.ts");
    assert.match(loginSrc, /name:\s*BILLING_SESSION_COOKIE_NAME[\s\S]*?expires:\s*new Date\(0\)/);
  } finally {
    await tenantA.cleanup();
    await tenantB.cleanup();
  }
});

test("MULTI-TENANT ISOLATION (A, B, C): Subscriptions, plans, student capacity, invoices, payments, renewals, spoofing, and cache headers", async (t) => {
  const savedKeys = {
    RAZORPAY_KEY_ID: process.env.RAZORPAY_KEY_ID,
    RAZORPAY_KEY_SECRET: process.env.RAZORPAY_KEY_SECRET,
    RAZORPAY_WEBHOOK_SECRET: process.env.RAZORPAY_WEBHOOK_SECRET,
    RAZORPAY_SUBSCRIPTION_MODE: process.env.RAZORPAY_SUBSCRIPTION_MODE,
  };
  t.after(() => {
    for (const [k, v] of Object.entries(savedKeys)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });
  process.env.RAZORPAY_KEY_ID = "rzp_test_isolation";
  process.env.RAZORPAY_KEY_SECRET = "test_secret_isolation";
  process.env.RAZORPAY_WEBHOOK_SECRET = "test_webhook_isolation";
  process.env.RAZORPAY_SUBSCRIPTION_MODE = "test";

  const tenantA = await seedTenant("ISOA", "SCHOOL", {
    price: 1500,
    billingCycle: "MONTHLY",
    studentLimit: 1,
    storageLimitMb: BigInt(2048),
  });
  const tenantB = await seedTenant("ISOB", "COLLEGE", {
    price: 4999,
    billingCycle: "YEARLY",
    studentLimit: 5,
    storageLimitMb: BigInt(10240),
  });
  const tenantC = await seedTenant("ISOC", "ACADEMY", {
    price: 0,
    billingCycle: "CUSTOM",
    studentLimit: 25,
    storageLimitMb: BigInt(4096),
  });

  try {
    // Seed 1 student in A (at capacity 1/1), 2 students in B (2/5), 0 students in C (0/25)
    await seedStudentForTenant(tenantA.institutionId, "A1");
    await seedStudentForTenant(tenantB.institutionId, "B1");
    await seedStudentForTenant(tenantB.institutionId, "B2");

    // 1 & 2: Institution A, B, C each see strictly their own institution name, plan, billing, capacity
    const billingA = await getInstitutionBillingData(tenantA.institutionId);
    const billingB = await getInstitutionBillingData(tenantB.institutionId);
    const billingC = await getInstitutionBillingData(tenantC.institutionId);

    assert.equal(billingA?.institutionName, tenantA.institutionName);
    assert.equal(billingA?.usage.activePlanName, tenantA.plan.name);
    assert.equal(billingA?.usage.registeredStudents, 1);
    assert.equal(billingA?.usage.studentLimit, 1);
    assert.equal(billingA?.usage.storageLimitMb, "2048");

    assert.equal(billingB?.institutionName, tenantB.institutionName);
    assert.equal(billingB?.usage.activePlanName, tenantB.plan.name);
    assert.equal(billingB?.usage.registeredStudents, 2);
    assert.equal(billingB?.usage.studentLimit, 5);
    assert.equal(billingB?.usage.storageLimitMb, "10240");

    assert.equal(billingC?.institutionName, tenantC.institutionName);
    assert.equal(billingC?.usage.registeredStudents, 0);
    assert.equal(billingC?.usage.studentLimit, 25);

    const { getPortalInstitutionList, getPortalOverview, getPortalPaymentList } = await loadPortalData();

    // Overview & Institution register scoped cleanly
    const overviewA = await getPortalOverview({ role: "INSTITUTION_ADMIN", institutionId: tenantA.institutionId });
    assert.equal(overviewA.institution?.id, tenantA.institutionId);
    assert.equal(overviewA.institution?.students, 1);
    assert.equal(overviewA.institution?.remainingCapacity, 0);
    const listB = await getPortalInstitutionList({ role: "INSTITUTION_ADMIN", institutionId: tenantB.institutionId });
    assert.equal(listB.records.length, 1);
    assert.equal(listB.records[0]?.id, tenantB.institutionId);
    assert.equal(listB.records[0]?.students, 2);
    assert.equal(listB.records[0]?.remainingCapacity, 3);

    // 7: Student capacity isolation: Tenant A at 1/1 rejects new registration, Tenant B at 2/5 allows!
    assert.equal(await countInstitutionStudents(db, tenantA.institutionId), 1);
    assert.equal(await countInstitutionStudents(db, tenantB.institutionId), 2);
    await assert.rejects(
      () => db.$transaction((tx) => assertStudentRegistrationCapacity(tx, tenantA.institutionId)),
      (err: unknown) => err instanceof StudentCapacityError && err.statusCode === 409,
    );
    const capB = await db.$transaction((tx) => assertStudentRegistrationCapacity(tx, tenantB.institutionId));
    assert.deepEqual(capB, { registeredStudents: 2, studentLimit: 5 });

    // 3: Invoice & receipt isolation
    const invoicesA = await getInstitutionBillingInvoices(tenantA.institutionId);
    assert.equal(invoicesA.length, 1);
    assert.equal(invoicesA[0]?.id, tenantA.invoiceId);
    const registerA = await getInvoiceRegister(tenantA.institutionId, 1, undefined, 1, db);
    assert.ok(registerA.invoices.every((inv) => inv.institutionName === tenantA.institutionName));
    assert.equal(registerA.invoices.some((inv) => inv.id === tenantB.invoiceId), false);
    const crossInvoiceLookup = await db.invoice.findFirst({
      where: { id: tenantB.invoiceId, institutionId: tenantA.institutionId },
      select: { id: true },
    });
    assert.equal(crossInvoiceLookup, null);

    // 4: Payment history isolation
    const paymentsA = await getPortalPaymentList({ role: "INSTITUTION_ADMIN", institutionId: tenantA.institutionId });
    assert.equal(paymentsA.records.length, 1);
    assert.equal(paymentsA.records[0]?.id, tenantA.paymentId);
    assert.equal(paymentsA.records.some((p) => p.id === tenantB.paymentId), false);

    const historyResA = await billingHistoryGet(
      await makeSignedRequest(tenantA.sessionPayload, "http://localhost:3000/api/admin/subscriptions/history"),
    );
    assert.equal(historyResA.status, 200);
    assert.match(historyResA.headers.get("cache-control") || "", /private,\s*no-store/);
    const historyJsonA = await historyResA.json();
    assert.equal(historyJsonA.data.invoices.length, 1);
    assert.equal(historyJsonA.data.invoices[0]?.id, tenantA.invoiceId);

    // 6 & 10: Cross-institution spoofing (?institutionId=B / x-institution-id=B) + private no-store cache headers
    const adminSubOwn = await adminSubscriptionGet(
      await makeSignedRequest(tenantA.sessionPayload, "http://localhost:3000/api/admin/subscription"),
    );
    assert.equal(adminSubOwn.status, 200);
    assert.match(adminSubOwn.headers.get("cache-control") || "", /private,\s*no-store/);
    assert.equal((await adminSubOwn.json()).institutionId, tenantA.institutionId);

    const adminSubSpoof = await adminSubscriptionGet(
      await makeSignedRequest(
        tenantA.sessionPayload,
        `http://localhost:3000/api/admin/subscription?institutionId=${tenantB.institutionId}`,
      ),
    );
    assert.equal(adminSubSpoof.status, 403);

    const portalSubOwn = await portalSubscriptionGet(
      await makeSignedRequest(tenantB.sessionPayload, "http://localhost:3000/api/subscription"),
    );
    assert.equal(portalSubOwn.status, 200);
    assert.match(portalSubOwn.headers.get("cache-control") || "", /private,\s*no-store/);
    const portalSubOwnJson = await portalSubOwn.json();
    assert.equal(portalSubOwnJson.institutionId, tenantB.institutionId);
    assert.equal(portalSubOwnJson.institutionName, tenantB.institutionName);

    const portalSubSpoof = await portalSubscriptionGet(
      await makeSignedRequest(
        tenantA.sessionPayload,
        `http://localhost:3000/api/subscription?institutionId=${tenantB.institutionId}`,
      ),
    );
    assert.equal(portalSubSpoof.status, 403);

    // 5: Institution A cannot renew B's subscription or verify B's payment order
    const crossRenewRes = await subscriptionOrderPost(
      await makeSignedRequest(tenantA.sessionPayload, "http://localhost:3000/api/admin/subscriptions/order", {
        method: "POST",
        body: {
          planId: tenantA.plan.id,
          renewalSubscriptionId: tenantB.subscription.id,
          idempotencyKey: crypto.randomUUID(),
        },
      }),
    );
    assert.equal(crossRenewRes.status, 409);
    assert.equal((await crossRenewRes.json()).code, "SUBSCRIPTION_NOT_RENEWABLE");

    const badSig = createHmac("sha256", "test_secret_isolation")
      .update(`${tenantB.orderId}|${tenantB.providerRef}`)
      .digest("hex");
    const crossVerifyRes = await subscriptionVerifyPost(
      await makeSignedRequest(tenantA.sessionPayload, "http://localhost:3000/api/admin/subscriptions/verify", {
        method: "POST",
        body: {
          orderId: tenantB.orderId,
          paymentId: tenantB.providerRef,
          signature: badSig,
        },
      }),
    );
    assert.equal(crossVerifyRes.status, 404);

    // 8 & 9: Free-plan purchase + own renewal affect ONLY the target institution
    const freeSchoolPlan = await db.subscriptionPlan.create({
      data: {
        id: crypto.randomUUID(),
        code: `FREE_SCH_${Date.now()}`.slice(0, 36),
        name: "Free School Plan",
        billingCycle: "MONTHLY",
        price: 0,
        currency: "INR",
        studentLimit: 50,
        institutionTypes: ["SCHOOL"],
        isActive: true,
      },
    });
    tenantA.createdPlanIds.push(freeSchoolPlan.id);

    const bEndsBefore = (await db.institutionSubscription.findUnique({ where: { id: tenantB.subscription.id } }))?.endsAt?.getTime();
    const orderFreeRes = await subscriptionOrderPost(
      await makeSignedRequest(tenantA.sessionPayload, "http://localhost:3000/api/admin/subscriptions/order", {
        method: "POST",
        body: {
          planId: freeSchoolPlan.id,
          idempotencyKey: crypto.randomUUID(),
        },
      }),
    );
    assert.equal(orderFreeRes.status, 200);
    const orderFreeJson = await orderFreeRes.json();
    assert.equal(orderFreeJson.data.free, true);

    // Confirm tenant A got the new subscription and tenant B's subscription/end date stayed untouched
    const subsA = await db.institutionSubscription.findMany({ where: { institutionId: tenantA.institutionId } });
    assert.equal(subsA.some((s) => s.id === orderFreeJson.data.subscriptionId && s.planId === freeSchoolPlan.id), true);
    const bEndsAfter = (await db.institutionSubscription.findUnique({ where: { id: tenantB.subscription.id } }))?.endsAt?.getTime();
    assert.equal(bEndsAfter, bEndsBefore);

    // Own renewal on A extends only A's subscription, leaving B & C unchanged
    const aSubBefore = await db.institutionSubscription.findUnique({ where: { id: tenantA.subscription.id } });
    const cSubBefore = await db.institutionSubscription.findUnique({ where: { id: tenantC.subscription.id } });
    const renewInvId = crypto.randomUUID();
    await db.invoice.create({
      data: {
        id: renewInvId,
        invoiceNumber: `INV-RENEW-${Date.now()}`,
        institutionId: tenantA.institutionId,
        subscriptionId: tenantA.subscription.id,
        description: "Renewal",
        currency: "INR",
        subtotal: 0,
        tax: 0,
        total: 0,
        status: "PAID",
        issuedAt: new Date(),
        paidAt: new Date(),
      },
    });
    // Temporarily cancel the extra free sub on A so renewal doesn't hit period overlap on A's active stack
    await db.institutionSubscription.update({
      where: { id: orderFreeJson.data.subscriptionId },
      data: { status: "CANCELED" },
    });
    await db.$transaction((tx) =>
      applySubscriptionPurchase(tx, {
        institutionId: tenantA.institutionId,
        invoiceId: renewInvId,
        planId: tenantA.plan.id,
        renewalSubscriptionId: tenantA.subscription.id,
        cycle: { billingCycle: tenantA.plan.billingCycle, customCycleDays: tenantA.plan.customCycleDays },
        paymentId: null,
        paidAt: new Date(),
      }),
    );
    const aSubAfter = await db.institutionSubscription.findUnique({ where: { id: tenantA.subscription.id } });
    const cSubAfter = await db.institutionSubscription.findUnique({ where: { id: tenantC.subscription.id } });
    assert.ok((aSubAfter?.endsAt?.getTime() ?? 0) > (aSubBefore?.endsAt?.getTime() ?? 0));
    assert.equal(cSubAfter?.endsAt?.getTime(), cSubBefore?.endsAt?.getTime());
  } finally {
    await tenantA.cleanup();
    await tenantB.cleanup();
    await tenantC.cleanup();
  }
});
