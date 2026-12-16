import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ASSIGNABLE_PERMISSION_DEFINITIONS,
  isPermissionBackendEnforced,
} from "@/lib/security/permission-catalog";
import { PERMISSIONS } from "@/lib/security/rbac";

// Test that all 8 missing permission codes are registered in the catalog
const MISSING_PERMISSION_CODES = [
  "expense:read",
  "expense:write",
  "expense:approve",
  "expense:pay",
  "expense:archive",
  "expense:report",
  "fees:import",
  "security:gate:read",
];

test("PERM-CAT-01: all 8 missing permissions are registered in ASSIGNABLE_PERMISSION_DEFINITIONS", () => {
  const registeredCodes = new Set(
    ASSIGNABLE_PERMISSION_DEFINITIONS.map((def) => def.code.toLowerCase())
  );
  for (const code of MISSING_PERMISSION_CODES) {
    assert.equal(registeredCodes.has(code.toLowerCase()), true, `${code} should be registered`);
  }
});

test("PERM-CAT-02: all 8 missing permissions are backend-enforced", () => {
  for (const code of MISSING_PERMISSION_CODES) {
    assert.equal(isPermissionBackendEnforced(code), true, `${code} should be backend-enforced`);
  }
});

// Test that the 4 non-assignable permissions remain non-assignable
const NON_ASSIGNABLE_CODES = [
  "security:gate:write",
  "security:visitor:read",
  "security:visitor:write",
  "security:campus:read",
];

test("PERM-CAT-03: all 4 non-assignable permissions are NOT backend-enforced", () => {
  for (const code of NON_ASSIGNABLE_CODES) {
    assert.equal(isPermissionBackendEnforced(code), false, `${code} should not be backend-enforced`);
  }
});

// Test that PERMISSIONS constants match the expected codes
test("PERM-CAT-04: PERMISSIONS constants match expected permission codes", () => {
  assert.equal(PERMISSIONS.EXPENSE_READ, "expense:read");
  assert.equal(PERMISSIONS.EXPENSE_WRITE, "expense:write");
  assert.equal(PERMISSIONS.EXPENSE_APPROVE, "expense:approve");
  assert.equal(PERMISSIONS.EXPENSE_PAY, "expense:pay");
  assert.equal(PERMISSIONS.EXPENSE_ARCHIVE, "expense:archive");
  assert.equal(PERMISSIONS.EXPENSE_REPORT, "expense:report");
  assert.equal(PERMISSIONS.FEES_IMPORT, "fees:import");
  assert.equal(PERMISSIONS.SECURITY_GATE_READ, "security:gate:read");
  assert.equal(PERMISSIONS.SECURITY_GATE_WRITE, "security:gate:write");
  assert.equal(PERMISSIONS.SECURITY_VISITOR_READ, "security:visitor:read");
  assert.equal(PERMISSIONS.SECURITY_VISITOR_WRITE, "security:visitor:write");
  assert.equal(PERMISSIONS.SECURITY_CAMPUS_READ, "security:campus:read");
});

// Test that all permission codes are unique
test("PERM-CAT-05: all permission codes in ASSIGNABLE_PERMISSION_DEFINITIONS are unique", () => {
  const codes = ASSIGNABLE_PERMISSION_DEFINITIONS.map((def) => def.code.toLowerCase());
  const uniqueCodes = new Set(codes);
  assert.equal(uniqueCodes.size, codes.length, "permission codes must be unique");
});

// Test that each permission definition has all required fields
test("PERM-CAT-06: each permission definition has required fields", () => {
  for (const def of ASSIGNABLE_PERMISSION_DEFINITIONS) {
    assert.ok(typeof def.code === "string" && def.code.trim().length > 0, `${def.code}: code must be a non-empty string`);
    assert.ok(typeof def.name === "string" && def.name.trim().length > 0, `${def.code}: name must be a non-empty string`);
    assert.ok(
      typeof def.description === "string" && def.description.trim().length > 0,
      `${def.code}: description must be a non-empty string`
    );
    assert.ok(typeof def.categoryId === "string" && def.categoryId.trim().length > 0, `${def.code}: categoryId must be a non-empty string`);
  }
});
