import assert from "node:assert/strict";
import Module from "node:module";
import { test } from "node:test";

test("SMTP initialization failure cannot be reported as a sent invitation or leak provider errors", async () => {
  const originalLoad = Reflect.get(Module, "_load");
  const originalError = console.error;
  const originalWarn = console.warn;
  const logs: string[] = [];
  const keys = ["RESEND_API_KEY", "SMTP_HOST", "EMAIL_FROM", "INSTITUTION_INVITATION_FROM_EMAIL"] as const;
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  let testTransportCreated = false;
  Reflect.set(Module, "_load", function (this: unknown, request: string, ...args: unknown[]) {
    if (request === "nodemailer") return { __esModule: true, default: {
      createTransport: () => { throw new Error("sensitive provider detail"); },
      createTestAccount: () => { testTransportCreated = true; throw new Error("unexpected test transport"); },
    } };
    if (request === "./email-config.service") return {
      CENTRAL_SOHAN_SOFTECH_SENDER: "sender@example.test",
      recordEmailDeliveryLog: async () => {},
    };
    return Reflect.apply(originalLoad, this, [request, ...args]);
  });

  console.error = (...args: unknown[]) => { logs.push(args.join(" ")); };
  console.warn = (...args: unknown[]) => { logs.push(args.join(" ")); };
  delete process.env.RESEND_API_KEY;
  process.env.SMTP_HOST = "smtp.example.test";
  process.env.EMAIL_FROM = "sender@example.test";

  try {
    const { sendInstitutionInvitationEmail } = await import("../lib/email/send-institution-email");
    const result = await sendInstitutionInvitationEmail({
      to: "admin@example.test",
      institutionName: "Example",
      institutionCode: "EX",
      administratorName: "Admin",
      activationUrl: "https://example.test/institution/activate?token=example",
      expiresAt: new Date("2030-01-01"),
    });
    assert.equal(result.sent, false);
    assert.equal(testTransportCreated, false);
    assert.doesNotMatch(logs.join(" "), /sensitive provider detail|token=example/);
  } finally {
    Reflect.set(Module, "_load", originalLoad);
    console.error = originalError;
    console.warn = originalWarn;
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});

test("Resend sender rejection produces actionable feedback without exposing provider details", async () => {
  const previousKey = process.env.RESEND_API_KEY;
  const previousSender = process.env.EMAIL_FROM;
  const originalFetch = globalThis.fetch;
  const originalError = console.error;
  const logs: string[] = [];
  process.env.RESEND_API_KEY = "test-key";
  process.env.EMAIL_FROM = "sender@example.test";
  globalThis.fetch = async () => new Response(
    JSON.stringify({ name: "validation_error", message: "sensitive provider detail" }),
    { status: 403, headers: { "content-type": "application/json" } },
  );
  console.error = (...args: unknown[]) => { logs.push(args.join(" ")); };
  try {
    const { sendInstitutionInvitationEmail } = await import("../lib/email/send-institution-email");
    const result = await sendInstitutionInvitationEmail({
      to: "admin@example.test",
      institutionName: "Example",
      institutionCode: "EX",
      administratorName: "Admin",
      activationUrl: "http://localhost:3000/institution/activate?token=example",
      expiresAt: new Date("2030-01-01"),
    });
    assert.equal(result.sent, false);
    if (!result.sent) assert.match(result.reason, /verified sender domain/);
    assert.doesNotMatch(JSON.stringify({ result, logs }), /sensitive provider detail|token=example/);
  } finally {
    globalThis.fetch = originalFetch;
    console.error = originalError;
    if (previousKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = previousKey;
    if (previousSender === undefined) delete process.env.EMAIL_FROM;
    else process.env.EMAIL_FROM = previousSender;
  }
});
