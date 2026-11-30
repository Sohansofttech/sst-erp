import assert from "node:assert/strict";
import { test } from "node:test";
import nextConfig from "../next.config";

const env = process.env as Record<string, string | undefined>;

test("SEC-12: next.config.ts configures HTTP security headers and CSP-Report-Only", async () => {
  assert.ok(typeof nextConfig.headers === "function", "next.config.ts must export an async headers() function");

  const headersConfig = await nextConfig.headers();
  assert.ok(Array.isArray(headersConfig) && headersConfig.length > 0, "headers() must return array of header routes");

  const globalRule = headersConfig.find((r) => r.source === "/:path*");
  assert.ok(globalRule, "Must have a global /:path* security header rule");

  const headerMap = new Map(globalRule.headers.map((h) => [h.key, h.value]));

  // Verify standard security headers
  assert.equal(headerMap.get("X-Content-Type-Options"), "nosniff");
  assert.equal(headerMap.get("X-Frame-Options"), "SAMEORIGIN");
  assert.equal(headerMap.get("Referrer-Policy"), "strict-origin-when-cross-origin");

  // Verify CSP Report-Only
  const csp = headerMap.get("Content-Security-Policy-Report-Only");
  assert.ok(csp, "Content-Security-Policy-Report-Only header must be present");
  assert.ok(csp.includes("checkout.razorpay.com"), "CSP must permit Razorpay checkout scripts");
  assert.ok(csp.includes("accounts.google.com"), "CSP must permit Google OAuth accounts");
  assert.ok(csp.includes("*.supabase.co"), "CSP must permit Supabase API connect-src");
  assert.ok(csp.includes("fonts.googleapis.com"), "CSP must permit Google Fonts");
});

test("SEC-12: HSTS header is included in production environment", async () => {
  const originalEnv = env.NODE_ENV;

  try {
    env.NODE_ENV = "production";
    assert.ok(typeof nextConfig.headers === "function");
    const headersConfig = await nextConfig.headers();
    const globalRule = headersConfig.find((r) => r.source === "/:path*");
    const headerMap = new Map(globalRule?.headers.map((h) => [h.key, h.value]));

    assert.ok(headerMap.has("Strict-Transport-Security"), "HSTS must be present in production");
    assert.ok(headerMap.get("Strict-Transport-Security")?.includes("max-age=31536000"));
  } finally {
    env.NODE_ENV = originalEnv;
  }
});
