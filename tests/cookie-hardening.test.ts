import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { getSecureCookieOptions, isSecureConnection } from "../lib/auth/cookies";

async function runTests() {
  console.log("Running Cookie Hardening (SEC-08/10) tests...\n");

  const originalEnv = process.env.NODE_ENV;

  try {
    // Test 1: Production always enables Secure flag
    console.log("Test 1: Production environment forces secure: true");
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    assert.equal(isSecureConnection(), true);

    const httpReq = new NextRequest("http://localhost:3000/api/auth/login");
    assert.equal(isSecureConnection(httpReq), true);

    const prodOptions = getSecureCookieOptions(httpReq);
    assert.equal(prodOptions.secure, true);
    assert.equal(prodOptions.httpOnly, true);
    assert.equal(prodOptions.sameSite, "lax");
    assert.equal(prodOptions.path, "/");
    console.log("  PASSED: Production secure flag verified");

    // Test 2: Non-production over HTTPS via x-forwarded-proto enables Secure flag
    console.log("Test 2: HTTPS via x-forwarded-proto (staging/preview) enables secure: true");
    (process.env as Record<string, string | undefined>).NODE_ENV = "staging";

    const proxyReq = new NextRequest("http://staging.sst-erp.com/api/auth/login", {
      headers: { "x-forwarded-proto": "https" },
    });
    assert.equal(isSecureConnection(proxyReq), true);

    const stagingOptions = getSecureCookieOptions(proxyReq);
    assert.equal(stagingOptions.secure, true, "Staging over HTTPS reverse proxy must have secure: true");
    assert.equal(stagingOptions.httpOnly, true);
    assert.equal(stagingOptions.sameSite, "lax");
    console.log("  PASSED: Staging HTTPS proxy secure flag verified");

    // Test 3: Local HTTP development allows secure: false
    console.log("Test 3: Local HTTP development sets secure: false");
    (process.env as Record<string, string | undefined>).NODE_ENV = "development";

    const localReq = new NextRequest("http://localhost:3000/api/auth/login");
    assert.equal(isSecureConnection(localReq), false);

    const localOptions = getSecureCookieOptions(localReq);
    assert.equal(localOptions.secure, false, "Local HTTP development must allow non-secure cookies");
    console.log("  PASSED: Local HTTP development verified");

    // Test 4: Custom overrides (e.g. maxAge, custom path)
    console.log("Test 4: Custom overrides are merged properly");
    const customOptions = getSecureCookieOptions(proxyReq, {
      maxAge: 3600,
      path: "/admin",
    });
    assert.equal(customOptions.maxAge, 3600);
    assert.equal(customOptions.path, "/admin");
    assert.equal(customOptions.secure, true);
    assert.equal(customOptions.httpOnly, true);
    console.log("  PASSED: Options override verified");

    console.log("\nAll Cookie Hardening tests passed successfully!");
  } finally {
    (process.env as Record<string, string | undefined>).NODE_ENV = originalEnv;
  }
}

runTests().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
