import assert from "node:assert/strict";
import { isUuid } from "../lib/services/institution-admin.service";

async function runTests() {
  console.log("Running DB-03 UUID Consistency tests...\n");

  // Test 1: Valid UUID formats
  console.log("Test 1: Valid UUIDv4 / standard formats return true");
  const validUuids = [
    "c8a1b2c3-d4e5-4f6a-b7c8-d9e0f1a2b3c4",
    "00000000-0000-0000-0000-000000000000",
    "A8B1C2D3-E4F5-4A6B-8C9D-0E1F2A3B4C5D", // Uppercase
    "  c8a1b2c3-d4e5-4f6a-b7c8-d9e0f1a2b3c4  ", // Whitespace trimmed
  ];

  for (const id of validUuids) {
    assert.equal(isUuid(id), true, `Expected ${id} to be recognized as valid UUID`);
  }
  console.log("  PASSED: Valid UUIDs verified");

  // Test 2: Invalid formats and potential SQL injection / slug mismatch
  console.log("Test 2: Non-UUID values return false");
  const invalidValues = [
    "default_course",
    "course-btech-cse",
    "12345",
    "c8a1b2c3-d4e5-4f6a-b7c8",
    "c8a1b2c3-d4e5-4f6a-b7c8-d9e0f1a2b3c4-extra",
    "'; DROP TABLE students; --",
    "",
    null,
    undefined,
  ];

  for (const val of invalidValues) {
    assert.equal(isUuid(val as any), false, `Expected ${val} to be rejected as UUID`);
  }
  console.log("  PASSED: Invalid non-UUID strings rejected");

  console.log("\nAll DB-03 UUID Consistency tests passed successfully!");
}

runTests().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
