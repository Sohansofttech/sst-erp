import assert from "node:assert/strict";
import { isInternalDatabaseError, apiErrorResponse } from "../lib/api/response";
import { UnauthorizedError, ForbiddenError } from "../lib/auth/errors";

async function runTests() {
  console.log("Running API Error Standardization (API-02) tests...\n");

  // Test 1: Identify internal database errors
  console.log("Test 1: isInternalDatabaseError accurately identifies database leaks");
  const prismaError = new Error("Invalid `db.user.findMany()` invocation. Table 'users' does not exist.");
  (prismaError as any).name = "PrismaClientKnownRequestError";
  (prismaError as any).code = "P2021";

  const postgresError = new Error('relation "students" does not exist at character 15');
  const connectionError = new Error("Connection terminated unexpectedly. pool timeout.");
  const safeClientError = new Error("Student roll number is already in use.");

  assert.equal(isInternalDatabaseError(prismaError), true);
  assert.equal(isInternalDatabaseError(postgresError), true);
  assert.equal(isInternalDatabaseError(connectionError), true);
  assert.equal(isInternalDatabaseError(safeClientError), false);
  console.log("  PASSED: Database leak detection verified");

  // Test 2: apiErrorResponse masks database leaks with generic fallback
  console.log("Test 2: apiErrorResponse masks internal database error");
  const maskedRes = apiErrorResponse(prismaError, "Failed to load records. Please try again.");
  assert.equal(maskedRes.status, 500);

  const maskedBody = await maskedRes.json();
  assert.equal(maskedBody.success, false);
  assert.equal(maskedBody.error, "Failed to load records. Please try again.");
  assert.equal(maskedBody.error.includes("Prisma"), false, "Internal Prisma details must NOT leak");
  assert.equal(maskedBody.error.includes("Table"), false, "Internal table names must NOT leak");
  console.log("  PASSED: Database error masked successfully");

  // Test 3: apiErrorResponse preserves client errors (401, 403, 400)
  console.log("Test 3: apiErrorResponse preserves safe client-facing errors");
  const unauthRes = apiErrorResponse(new UnauthorizedError("Please log in to continue"));
  assert.equal(unauthRes.status, 401);
  const unauthBody = await unauthRes.json();
  assert.equal(unauthBody.error, "Please log in to continue");

  const forbiddenRes = apiErrorResponse(new ForbiddenError("Access denied to requested resource"));
  assert.equal(forbiddenRes.status, 403);
  const forbiddenBody = await forbiddenRes.json();
  assert.equal(forbiddenBody.error, "Access denied to requested resource");

  const badReqError = new Error("Missing required field 'studentId'");
  (badReqError as any).statusCode = 400;
  const badReqRes = apiErrorResponse(badReqError);
  assert.equal(badReqRes.status, 400);
  const badReqBody = await badReqRes.json();
  assert.equal(badReqBody.error, "Missing required field 'studentId'");
  console.log("  PASSED: Safe client errors preserved with correct HTTP status codes");

  console.log("\nAll API Error Standardization (API-02) tests passed successfully!");
}

runTests().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
