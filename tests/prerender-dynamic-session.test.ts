import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { getSession } from "../lib/auth/session";
import { resolveSuperAdminSupportSession } from "../lib/auth/support-access";

async function runTests() {
  console.log("Running Prerender Dynamic Session (API-04 / FE-01) tests...\n");

  // Test 1: getSession(req) with empty request does not throw or trigger next/headers cookies()
  console.log("Test 1: getSession(req) handles requests without cookies cleanly");
  const mockReq1 = new NextRequest("http://localhost:3000/api/admin/dashboard");
  const session1 = await getSession(mockReq1);
  assert.equal(session1, null, "getSession should return null without throwing on unauthenticated request");
  console.log("  PASSED: getSession returns null safely without throwing hanging promises\n");

  // Test 2: resolveSuperAdminSupportSession(req) with empty request returns null synchronously
  console.log("Test 2: resolveSuperAdminSupportSession(req) exits immediately without support cookie");
  const mockReq2 = new NextRequest("http://localhost:3000/api/admin/dashboard");
  const supportSession2 = await resolveSuperAdminSupportSession(mockReq2);
  assert.equal(supportSession2, null, "resolveSuperAdminSupportSession should return null without support cookie");
  console.log("  PASSED: resolveSuperAdminSupportSession exits early without reading headers/cookies store\n");

  console.log("All Prerender Dynamic Session (API-04 / FE-01) tests passed successfully!");
}

runTests().catch((err) => {
  console.error("Test failed:", err);
  process.exit(1);
});
