import assert from "node:assert/strict";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { validateMutationOrigin, isExemptCsrfRoute } from "../lib/security/csrf";

test("SEC-06: Safe HTTP methods (GET, HEAD, OPTIONS) are exempt from CSRF checks", () => {
  const getReq = new NextRequest("http://localhost:3000/api/admin/students", {
    method: "GET",
    headers: {
      origin: "https://evil-attacker.com",
      "sec-fetch-site": "cross-site",
    },
  });
  assert.equal(validateMutationOrigin(getReq).valid, true);

  const headReq = new NextRequest("http://localhost:3000/api/admin/students", {
    method: "HEAD",
    headers: { origin: "https://evil-attacker.com" },
  });
  assert.equal(validateMutationOrigin(headReq).valid, true);

  const optionsReq = new NextRequest("http://localhost:3000/api/admin/students", {
    method: "OPTIONS",
    headers: { origin: "https://evil-attacker.com" },
  });
  assert.equal(validateMutationOrigin(optionsReq).valid, true);
});

test("SEC-06: Same-origin mutation requests are permitted", () => {
  const postReq = new NextRequest("http://localhost:3000/api/admin/students", {
    method: "POST",
    headers: {
      host: "localhost:3000",
      origin: "http://localhost:3000",
      "sec-fetch-site": "same-origin",
    },
  });
  assert.equal(validateMutationOrigin(postReq).valid, true);

  const putReq = new NextRequest("http://localhost:3000/api/admin/students/123", {
    method: "PUT",
    headers: {
      host: "localhost:3000",
      referer: "http://localhost:3000/admin/students",
      "sec-fetch-site": "same-origin",
    },
  });
  assert.equal(validateMutationOrigin(putReq).valid, true);
});

test("SEC-06: Cross-origin unauthorized mutation requests are strictly rejected", () => {
  // 1. Cross-origin Origin header
  const crossOriginPost = new NextRequest("http://localhost:3000/api/admin/students", {
    method: "POST",
    headers: {
      host: "localhost:3000",
      origin: "https://evil-hacker-site.com",
      "sec-fetch-site": "cross-site",
    },
  });
  const resultOrigin = validateMutationOrigin(crossOriginPost);
  assert.equal(resultOrigin.valid, false);
  assert.ok(resultOrigin.reason?.includes("Untrusted cross-site mutation attempt") || resultOrigin.reason?.includes("Origin mismatch"));

  // 2. Cross-origin Referer header
  const crossRefererDelete = new NextRequest("http://localhost:3000/api/admin/students/123", {
    method: "DELETE",
    headers: {
      host: "localhost:3000",
      referer: "https://malicious-forum.com/thread",
    },
  });
  const resultReferer = validateMutationOrigin(crossRefererDelete);
  assert.equal(resultReferer.valid, false);
  assert.ok(resultReferer.reason?.includes("Referer mismatch"));

  // 3. sec-fetch-site: cross-site without origin/referer
  const crossSiteNoOrigin = new NextRequest("http://localhost:3000/api/admin/students", {
    method: "POST",
    headers: {
      host: "localhost:3000",
      "sec-fetch-site": "cross-site",
    },
  });
  const resultCrossSite = validateMutationOrigin(crossSiteNoOrigin);
  assert.equal(resultCrossSite.valid, false);
});

test("SEC-06: Payment webhooks and public auth endpoints are exempt from CSRF rejection", () => {
  assert.equal(isExemptCsrfRoute("/api/webhooks/razorpay"), true);
  assert.equal(isExemptCsrfRoute("/api/webhooks/payments"), true);
  assert.equal(isExemptCsrfRoute("/api/webhooks/payments/test-token"), true);
  assert.equal(isExemptCsrfRoute("/api/payments/razorpay/webhook"), true);
  assert.equal(isExemptCsrfRoute("/api/billing/webhook"), true);
  assert.equal(isExemptCsrfRoute("/api/auth/login"), true);
  assert.equal(isExemptCsrfRoute("/api/auth/logout"), true);
  assert.equal(isExemptCsrfRoute("/api/auth/otp/verify"), true);

  // Incoming Razorpay webhook POST from Razorpay server (cross-site)
  const webhookReq = new NextRequest("https://sst-erp.com/api/webhooks/razorpay", {
    method: "POST",
    headers: {
      host: "sst-erp.com",
      origin: "https://razorpay.com",
      "x-razorpay-signature": "verified_signature",
    },
  });
  assert.equal(validateMutationOrigin(webhookReq).valid, true);

  // Incoming public login request from external redirect / OAuth
  const loginReq = new NextRequest("https://sst-erp.com/api/auth/login", {
    method: "POST",
    headers: {
      host: "sst-erp.com",
      origin: "https://accounts.google.com",
    },
  });
  assert.equal(validateMutationOrigin(loginReq).valid, true);
});

test("SEC-06: Multi-tenant subdomains sharing the same base domain are permitted", () => {
  const tenantReq = new NextRequest("https://api.sst-erp.com/api/admin/courses", {
    method: "POST",
    headers: {
      host: "api.sst-erp.com",
      origin: "https://campus-demo.sst-erp.com",
      "sec-fetch-site": "same-site",
    },
  });
  assert.equal(validateMutationOrigin(tenantReq).valid, true);
});
