import assert from "node:assert/strict";
import * as adminService from "../lib/services/institution-admin.service";

async function runTests() {
  console.log("Running SEC-11 institution-admin service query refactoring tests...\n");

  // Test 1: Verify all key functions are properly exported and callable
  console.log("Test 1: Verify service exports");
  assert.equal(typeof adminService.getAdmissionMeta, "function", "getAdmissionMeta must be exported as a function");
  assert.equal(typeof adminService.convertAdmissionApplicationToStudent, "function", "convertAdmissionApplicationToStudent must be exported");
  assert.equal(typeof adminService.updateAdmissionApplication, "function", "updateAdmissionApplication must be exported");
  assert.equal(typeof adminService.verifyAdmissionDocuments, "function", "verifyAdmissionDocuments must be exported");
  assert.equal(typeof adminService.createCourse, "function", "createCourse must be exported");
  assert.equal(typeof adminService.createAcademicYear, "function", "createAcademicYear must be exported");
  assert.equal(typeof adminService.createTimetableSlot, "function", "createTimetableSlot must be exported");
  assert.equal(typeof adminService.vacateHostelBed, "function", "vacateHostelBed must be exported");
  assert.equal(typeof adminService.archiveOrDeleteStudent, "function", "archiveOrDeleteStudent must be exported");
  console.log("  PASSED: All service methods exported properly");

  // Test 2: Verify source code has 0 occurrences of unsafe raw SQL
  console.log("Test 2: Verify 0 occurrences of queryRawUnsafe / executeRawUnsafe in institution-admin.service.ts");
  const fs = await import("node:fs");
  const path = await import("node:path");
  const servicePath = path.resolve(__dirname, "../lib/services/institution-admin.service.ts");
  const content = fs.readFileSync(servicePath, "utf-8");

  const unsafeQueryMatches = content.match(/\$queryRawUnsafe/g);
  const unsafeExecMatches = content.match(/\$executeRawUnsafe/g);

  assert.equal(unsafeQueryMatches, null, "Found $queryRawUnsafe calls that should have been eliminated");
  assert.equal(unsafeExecMatches, null, "Found $executeRawUnsafe calls that should have been eliminated");
  console.log("  PASSED: Zero unsafe raw SQL methods in institution-admin.service.ts");

  console.log("\nAll SEC-11 tests passed successfully!");
}

runTests().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
