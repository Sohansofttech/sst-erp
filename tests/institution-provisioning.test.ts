import assert from "node:assert/strict";
import { test } from "node:test";
import { provisionInstitutionAdmin } from "../lib/services/institution-provisioning.service";
import { sendInstitutionInvitationEmail } from "../lib/email/send-institution-email";
import { hashInvitationToken, invitationBaseUrl } from "../lib/services/institution-invitation.service";

type Dependencies = NonNullable<Parameters<typeof provisionInstitutionAdmin>[1]>;

function fixture() {
  const institution = { id: "institution-1", name: "Example", code: "EX", slug: "example", email: "admin@example.com", phone: null, status: "ACTIVE", archivedAt: null };
  let platformUser: { id: string } | null = null;
  let appUser: { id: string; institutionId: string; name: string; fullName: string; phone: null; passwordHash: string } | null = null;
  let membership: { id: string } | null = null;
  let role: { id: string } | null = null;
  let status = "PENDING";
  let invitationStatus = "";
  let sent = false;
  let sync = true;
  let mailCalls = 0;
  let failStatusWrite = false;
  let baseUrlFails = false;
  let invitationHash = "";
  let activationUrl = "";
  let recipient = "";
  let appUserCreateError: Error | null = null;
  const tx = {
    platformInstitution: {
      findUnique: async () => institution,
      update: async ({ data }: { data: { provisioningStatus?: string } }) => {
        if (failStatusWrite && data.provisioningStatus === "INVITED") throw new Error("status write failed");
        if (data.provisioningStatus) status = data.provisioningStatus;
      },
    },
    platformUser: {
      findFirst: async () => platformUser,
      create: async ({ data }: { data: { id: string } }) => { platformUser = { id: data.id }; },
      update: async () => {},
    },
    role: {
      findUnique: async () => role,
      create: async () => (role = { id: "role-1" }),
    },
    institutionMembership: {
      findFirst: async () => null,
      findUnique: async () => membership,
      create: async () => (membership = { id: "membership-1" }),
      update: async () => membership,
    },
    membershipRole: { upsert: async () => {} },
    user: {
      findFirst: async () => appUser,
      create: async ({ data }: { data: typeof appUser }) => {
        if (appUserCreateError) throw appUserCreateError;
        appUser = data;
      },
      update: async ({ data }: { data: Partial<NonNullable<typeof appUser>> }) => { appUser = { ...appUser!, ...data }; },
    },
    institutionAdminInvitation: {
      updateMany: async () => {},
      create: async ({ data }: { data: { tokenHash: string } }) => {
        invitationHash = data.tokenHash;
        return { id: "invitation-1" };
      },
      update: async ({ data }: { data: { status: string } }) => { invitationStatus = data.status; },
    },
    platformAuditLog: { create: async () => {} },
  };
  const dependencies = {
    prisma: { ...tx, $transaction: async (callback: (client: typeof tx) => Promise<void>) => callback(tx) },
    syncInstitutionToAppDb: async () => sync,
    sendInstitutionInvitationEmail: async (input: { to: string; activationUrl: string }) => {
      mailCalls++;
      recipient = input.to;
      activationUrl = input.activationUrl;
      return sent ? { sent: true as const } : { sent: false as const, reason: "Transport unavailable" };
    },
    invitationBaseUrl: () => {
      if (baseUrlFails) throw new Error("invalid URL");
      return "https://example.test";
    },
  } as unknown as Dependencies;
  return {
    dependencies,
    setSync: (value: boolean) => { sync = value; },
    setSent: (value: boolean) => { sent = value; },
    setFailStatusWrite: (value: boolean) => { failStatusWrite = value; },
    setBaseUrlFails: (value: boolean) => { baseUrlFails = value; },
    setAppUserCreateError: (value: Error) => { appUserCreateError = value; },
    getStatus: () => status,
    getInvitationStatus: () => invitationStatus,
    getAppUser: () => appUser,
    getMailCalls: () => mailCalls,
    getInvitationHash: () => invitationHash,
    getActivationUrl: () => activationUrl,
    getRecipient: () => recipient,
  };
}

test("sync failure records failed provisioning and does not create an account or send email", async () => {
  const f = fixture();
  f.setSync(false);
  const result = await provisionInstitutionAdmin({ institutionId: "institution-1" }, f.dependencies);
  assert.equal(result.success, false);
  assert.match(result.error!, /synchronized/);
  assert.equal(f.getStatus(), "FAILED");
  assert.equal(f.getAppUser(), null);
  assert.equal(f.getMailCalls(), 0);
});

test("provisioning failures identify their stage and safe database code without leaking details", async () => {
  const f = fixture();
  f.setAppUserCreateError(Object.assign(new Error("sensitive provider detail"), { code: "P2003" }));
  const errors: unknown[][] = [];
  const originalError = console.error;
  console.error = (...args: unknown[]) => { errors.push(args); };
  try {
    const result = await provisionInstitutionAdmin({ institutionId: "institution-1" }, f.dependencies);
    assert.equal(result.success, false);
    assert.match(result.error!, /creating the application administrator account/);
    assert.match(JSON.stringify(errors), /P2003/);
    assert.doesNotMatch(JSON.stringify(errors), /sensitive provider detail/);
    assert.equal(f.getMailCalls(), 0);
  } finally {
    console.error = originalError;
  }
});

test("failed delivery can be retried without creating another account or resetting its password", async () => {
  const f = fixture();
  const first = await provisionInstitutionAdmin({ institutionId: "institution-1", adminPassword: "first-password" }, f.dependencies);
  assert.equal(first.success, false);
  assert.match(first.error!, /invitation delivery failed/);
  assert.equal(f.getStatus(), "FAILED");
  assert.equal(f.getInvitationStatus(), "FAILED");
  const user = f.getAppUser()!;
  const hash = user.passwordHash;
  f.setSent(true);
  const retry = await provisionInstitutionAdmin({ institutionId: "institution-1", adminPassword: "different-password", resend: true }, f.dependencies);
  assert.equal(retry.success, true);
  assert.equal(f.getStatus(), "INVITED");
  assert.equal(f.getInvitationStatus(), "SENT");
  assert.equal(f.getAppUser()!.id, user.id);
  assert.equal(f.getAppUser()!.passwordHash, hash);
  assert.equal(f.getMailCalls(), 2);
  const activationUrl = new URL(f.getActivationUrl());
  assert.equal(activationUrl.origin, "https://example.test");
  assert.equal(activationUrl.pathname, "/institution/activate");
  const token = activationUrl.searchParams.get("token");
  assert.ok(token);
  assert.equal(hashInvitationToken(token), f.getInvitationHash());
  assert.equal(f.getRecipient(), "admin@example.com");
});

test("invalid invitation URL reports failure without attempting email", async () => {
  const f = fixture();
  f.setBaseUrlFails(true);
  const result = await provisionInstitutionAdmin({ institutionId: "institution-1" }, f.dependencies);
  assert.equal(result.success, false);
  assert.equal(result.invitationSent, false);
  assert.equal(f.getInvitationStatus(), "FAILED");
  assert.equal(f.getMailCalls(), 0);
  assert.match(result.error!, /delivery failed/);
});

test("delivery is not reported successful if its status cannot be recorded", async () => {
  const f = fixture();
  f.setSent(true);
  f.setFailStatusWrite(true);
  const result = await provisionInstitutionAdmin({ institutionId: "institution-1" }, f.dependencies);
  assert.equal(result.success, false);
  assert.equal(f.getStatus(), "FAILED");
});

test("test email transports are not reported as delivered invitations", async () => {
  const input = {
    to: "admin@example.com",
    institutionName: "Example",
    institutionCode: "EX",
    administratorName: "Administrator",
    activationUrl: "https://example.test/activate",
    expiresAt: new Date("2030-01-01"),
  };
  for (const provider of ["simulated", "ethereal"]) {
    const result = await sendInstitutionInvitationEmail(input, async () => ({ success: true, status: "PROVIDER_ACCEPTED", provider }));
    assert.equal(result.sent, false);
  }
  const result = await sendInstitutionInvitationEmail(input, async () => ({ success: true, status: "PROVIDER_ACCEPTED", provider: "smtp" }));
  assert.equal(result.sent, true);
  const queued = await sendInstitutionInvitationEmail(input, async () => ({ success: true, status: "EMAIL_QUEUED", provider: "smtp" }));
  assert.equal(queued.sent, false);
  const failed = await sendInstitutionInvitationEmail(input, async () => ({ success: false, status: "DELIVERY_FAILED", error: "sensitive provider detail" }));
  assert.equal(failed.sent, false);
  if (!failed.sent) assert.doesNotMatch(failed.reason, /sensitive provider detail/);
  for (const [code, expected] of [["HTTP_401", /RESEND_API_KEY/], ["HTTP_403", /verified sender domain/], ["HTTP_429", /rate limit/]] as const) {
    const rejected = await sendInstitutionInvitationEmail(input, async () => ({ success: false, status: "DELIVERY_FAILED", code }));
    assert.equal(rejected.sent, false);
    if (!rejected.sent) assert.match(rejected.reason, expected);
  }
});

test("production invitation URLs must use a public HTTPS origin", () => {
  const previous = {
    nodeEnv: process.env.NODE_ENV,
    app: process.env.NEXT_PUBLIC_APP_URL,
    site: process.env.NEXT_PUBLIC_SITE_URL,
    base: process.env.APP_BASE_URL,
  };
  try {
    Reflect.set(process.env, "NODE_ENV", "production");
    delete process.env.NEXT_PUBLIC_APP_URL;
    delete process.env.APP_BASE_URL;
    process.env.NEXT_PUBLIC_SITE_URL = "http://localhost:3000";
    assert.throws(() => invitationBaseUrl(), /public HTTPS/);
    process.env.NEXT_PUBLIC_SITE_URL = "https://local.localhost";
    assert.throws(() => invitationBaseUrl(), /public HTTPS/);
    process.env.NEXT_PUBLIC_SITE_URL = "https://example.test";
    assert.equal(invitationBaseUrl(), "https://example.test");
  } finally {
    for (const [key, value] of Object.entries({
      NODE_ENV: previous.nodeEnv,
      NEXT_PUBLIC_APP_URL: previous.app,
      NEXT_PUBLIC_SITE_URL: previous.site,
      APP_BASE_URL: previous.base,
    })) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
