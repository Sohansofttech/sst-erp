import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import {
  DEFAULT_FAST2SMS_OTP_EXPIRY,
  DEFAULT_FAST2SMS_OTP_ID,
  DEFAULT_FAST2SMS_OTP_LENGTH,
  Fast2SmsError,
  generateOtp,
  getFast2SmsOtpSettings,
  sendOtp,
} from "../lib/auth/fast2sms";
import { normalizeIndianMobile } from "../lib/auth/mobile";

const originalFetch = globalThis.fetch;
const originalEnvironment = {
  apiKey: process.env.FAST2SMS_API_KEY,
  otpId: process.env.FAST2SMS_OTP_ID,
  otpExpiry: process.env.FAST2SMS_OTP_EXPIRY,
  otpLength: process.env.FAST2SMS_OTP_LENGTH,
};

beforeEach(() => {
  process.env.FAST2SMS_API_KEY = "test-api-key";
  process.env.FAST2SMS_OTP_ID = "test-template";
  process.env.FAST2SMS_OTP_EXPIRY = "5";
  process.env.FAST2SMS_OTP_LENGTH = "6";
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  for (const [name, value] of [
    ["FAST2SMS_API_KEY", originalEnvironment.apiKey],
    ["FAST2SMS_OTP_ID", originalEnvironment.otpId],
    ["FAST2SMS_OTP_EXPIRY", originalEnvironment.otpExpiry],
    ["FAST2SMS_OTP_LENGTH", originalEnvironment.otpLength],
  ] as const) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

test("send uses the documented own-OTP contract and raw authorization key", async () => {
  let requestUrl = "";
  let requestMethod = "";
  let requestAuthorization = "";
  let requestBody: Record<string, unknown> = {};

  globalThis.fetch = (async (input, init) => {
    requestUrl = String(input);
    requestMethod = init?.method || "";
    requestAuthorization = new Headers(init?.headers).get("authorization") || "";
    requestBody = JSON.parse(String(init?.body));
    return new Response(JSON.stringify({ return: true, request_id: "provider-reference" }), { status: 200 });
  }) as typeof fetch;

  const response = await sendOtp("9876543210", "012345");

  assert.equal(requestUrl, "https://www.fast2sms.com/dev/otp/send");
  assert.equal(requestMethod, "POST");
  assert.equal(requestAuthorization, "test-api-key");
  assert.deepEqual(requestBody, {
    mobile: "9876543210",
    otp_id: "test-template",
    otp_expiry: 5,
    otp_length: 6,
    otp: "012345",
    variables_values: "012345",
  });
  assert.equal(response.request_id, "provider-reference");
});

test("OTP generation preserves the configured numeric length", () => {
  assert.match(generateOtp(6), /^\d{6}$/);
  assert.match(generateOtp(10), /^\d{10}$/);
});

test("Indian mobile normalization accepts local and +91 formats only", () => {
  assert.equal(normalizeIndianMobile("9876543210"), "9876543210");
  assert.equal(normalizeIndianMobile("+91 98765-43210"), "9876543210");
  assert.equal(normalizeIndianMobile("919876543210"), "9876543210");
  assert.equal(normalizeIndianMobile("abc9876543210"), null);
  assert.equal(normalizeIndianMobile("1234567890"), null);
});

test("send reports invalid authorization without exposing the API key", async () => {
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ return: false, message: "Invalid authorization key" }), { status: 200 })
  ) as typeof fetch;

  await assert.rejects(sendOtp("9876543210", "012345"), (error: unknown) => {
    assert.ok(error instanceof Fast2SmsError);
    assert.equal(error.code, "INVALID_AUTHORIZATION");
    assert.match(error.message, /active Fast2SMS API key/);
    assert.doesNotMatch(error.message, /test-api-key/);
    return true;
  });
});

test("send identifies an invalid Smart OTP template", async () => {
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ return: false, message: "Invalid OTP ID" }), { status: 200 })
  ) as typeof fetch;

  await assert.rejects(sendOtp("9876543210", "012345"), (error: unknown) => {
    assert.ok(error instanceof Fast2SmsError);
    assert.equal(error.code, "INVALID_OTP_ID");
    assert.match(error.message, /FAST2SMS_OTP_ID/);
    return true;
  });
});

test("send rejects OTP expiry and length outside the provider limits", async () => {
  let fetchCalled = false;
  globalThis.fetch = (async () => {
    fetchCalled = true;
    return new Response(JSON.stringify({ return: true }), { status: 200 });
  }) as typeof fetch;

  process.env.FAST2SMS_OTP_EXPIRY = "10081";
  await assert.rejects(sendOtp("9876543210", "012345"), (error: unknown) => {
    assert.ok(error instanceof Fast2SmsError);
    assert.equal(error.code, "REQUEST_FAILED");
    return true;
  });

  process.env.FAST2SMS_OTP_EXPIRY = "5";
  process.env.FAST2SMS_OTP_LENGTH = "3";
  await assert.rejects(sendOtp("9876543210", "012345"), (error: unknown) => {
    assert.ok(error instanceof Fast2SmsError);
    assert.equal(error.code, "REQUEST_FAILED");
    return true;
  });
  assert.equal(fetchCalled, false);
});

test("a failed provider response is rejected even when HTTP succeeds", async () => {
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ return: false, message: "Invalid OTP ID" }), { status: 200 })
  ) as typeof fetch;

  await assert.rejects(sendOtp("9876543210", "012345"), (error: unknown) => {
    assert.ok(error instanceof Fast2SmsError);
    assert.equal(error.code, "INVALID_OTP_ID");
    return true;
  });
});

test("provider diagnostics never expose the authorization key or OTP", async () => {
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        return: false,
        message: "Request failed for key test-api-key and OTP 012345",
      }),
      { status: 400 }
    )
  ) as typeof fetch;

  await assert.rejects(sendOtp("9876543210", "012345"), (error: unknown) => {
    assert.ok(error instanceof Fast2SmsError);
    assert.doesNotMatch(error.message, /test-api-key|012345/);
    assert.doesNotMatch(error.diagnostic || "", /test-api-key|012345/);
    return true;
  });
});

test("default settings use new template f39f43a682, expiry 15, length 6 and include generated OTP in variables_values", async () => {
  delete process.env.FAST2SMS_OTP_ID;
  delete process.env.FAST2SMS_OTP_EXPIRY;
  delete process.env.FAST2SMS_OTP_LENGTH;
  delete process.env.FAST2SMS_VARIABLES_VALUES;

  const settings = getFast2SmsOtpSettings();
  assert.equal(settings.otpId, DEFAULT_FAST2SMS_OTP_ID);
  assert.equal(settings.otpId, "f39f43a682");
  assert.equal(settings.otpExpiry, DEFAULT_FAST2SMS_OTP_EXPIRY);
  assert.equal(settings.otpExpiry, 15);
  assert.equal(settings.otpLength, DEFAULT_FAST2SMS_OTP_LENGTH);
  assert.equal(settings.otpLength, 6);

  let requestBody: Record<string, unknown> = {};
  globalThis.fetch = (async (_input, init) => {
    requestBody = JSON.parse(String(init?.body));
    return new Response(JSON.stringify({ return: true, request_id: "req-123" }), { status: 200 });
  }) as typeof fetch;

  await sendOtp("9876543210", "654321");

  assert.deepEqual(requestBody, {
    mobile: "9876543210",
    otp_id: "f39f43a682",
    otp_expiry: 15,
    otp_length: 6,
    otp: "654321",
    variables_values: "654321",
  });
});

test("sendOtp interpolates {otp} and {expiry} inside FAST2SMS_VARIABLES_VALUES", async () => {
  process.env.FAST2SMS_VARIABLES_VALUES = "{otp}|Sohan Soft Tech";

  let requestBody: Record<string, unknown> = {};
  globalThis.fetch = (async (_input, init) => {
    requestBody = JSON.parse(String(init?.body));
    return new Response(JSON.stringify({ return: true, request_id: "req-interp" }), { status: 200 });
  }) as typeof fetch;

  await sendOtp("9876543210", "123456");
  assert.equal(requestBody.variables_values, "123456|Sohan Soft Tech");

  process.env.FAST2SMS_VARIABLES_VALUES = "{otp}|{expiry}";
  await sendOtp("9876543210", "123456");
  assert.equal(requestBody.variables_values, "123456|5");
  delete process.env.FAST2SMS_VARIABLES_VALUES;
});

test("sendOtp respects explicit variables_values parameter", async () => {
  let requestBody: Record<string, unknown> = {};
  globalThis.fetch = (async (_input, init) => {
    requestBody = JSON.parse(String(init?.body));
    return new Response(JSON.stringify({ return: true, request_id: "req-456" }), { status: 200 });
  }) as typeof fetch;

  await sendOtp("9876543210", "123456", "val1|val2");
  assert.equal(requestBody.variables_values, "val1|val2");
});

test("sendOtp omits variables_values when FAST2SMS_VARIABLES_VALUES is omit", async () => {
  process.env.FAST2SMS_VARIABLES_VALUES = "omit";

  let requestBody: Record<string, unknown> = {};
  globalThis.fetch = (async (_input, init) => {
    requestBody = JSON.parse(String(init?.body));
    return new Response(JSON.stringify({ return: true, request_id: "req-omit" }), { status: 200 });
  }) as typeof fetch;

  await sendOtp("9876543210", "123456");
  assert.equal("variables_values" in requestBody, false);
  delete process.env.FAST2SMS_VARIABLES_VALUES;
});

test("authorization key can be provided via FAST2SMS_AUTH_KEY", async () => {
  delete process.env.FAST2SMS_API_KEY;
  process.env.FAST2SMS_AUTH_KEY = "auth-key-fallback";

  let capturedAuth = "";
  globalThis.fetch = (async (_input, init) => {
    capturedAuth = new Headers(init?.headers).get("authorization") || "";
    return new Response(JSON.stringify({ return: true }), { status: 200 });
  }) as typeof fetch;

  await sendOtp("9876543210", "123456");
  assert.equal(capturedAuth, "auth-key-fallback");
  delete process.env.FAST2SMS_AUTH_KEY;
});
