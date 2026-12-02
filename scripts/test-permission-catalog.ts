import assert from "node:assert/strict";
import db from "../lib/db";
import { resolveUserPermissionsFromDb } from "../lib/security/rbac-server";
import {
  getRolePermissionIds,
  groupPermissionCatalog,
} from "../lib/security/permission-catalog";
import {
  canAccessAdminPage,
  getDefaultPermissionsForRole,
  PERMISSIONS,
  resolveEffectivePermissions,
} from "../lib/security/rbac";

const importPermissionId = "44444444-4444-4444-8444-444444444444";
const studentsReadId = "55555555-5555-4555-8555-555555555555";
const feesReadId = "66666666-6666-4666-8666-666666666666";

const rolePermissionIds = getRolePermissionIds([
  { permissionId: importPermissionId, permission: { id: importPermissionId, code: "students:import" } },
  { permission: { id: studentsReadId, code: "students:read" } },
  { id: "students:import", code: "students:import" },
  { permissionId: "not-a-uuid", permission: { code: "students:import" } },
]);

assert.deepEqual(rolePermissionIds, [importPermissionId, studentsReadId]);

const categories = groupPermissionCatalog([
  {
    id: importPermissionId,
    code: "students:import",
    name: "Bulk Student Import",
    description: "Import validated student files.",
  },
  {
    id: studentsReadId,
    code: "students:read",
    name: "Read Students",
    description: "Read student records.",
  },
  {
    id: feesReadId,
    code: "fees:read",
    name: "Read Fees",
    description: "Read fee records.",
  },
  { id: "students:fake-id", code: "students:write", name: "Invalid", description: "Ignored." },
]);

const studentCategory = categories.find((category) => category.id === "students");
const financeCategory = categories.find((category) => category.id === "finance");
assert.ok(studentCategory);
assert.ok(financeCategory);
assert.equal(studentCategory.permissions.length, 2);
assert.equal(studentCategory.permissions[0].id, importPermissionId);
assert.equal(studentCategory.permissions.some((permission) => permission.id === "students:import"), false);
assert.equal(financeCategory.permissions[0].id, feesReadId);

const officerEffective = resolveEffectivePermissions("ADMISSIONS_OFFICER", [
  {
    roleCode: "ADMISSIONS_OFFICER",
    explicitPermissions: [
      PERMISSIONS.ADMISSIONS_READ,
      PERMISSIONS.ADMISSIONS_WRITE,
      PERMISSIONS.STUDENTS_IMPORT,
    ],
  },
  {
    roleCode: "ADMISSIONS_OFFICER",
    explicitPermissions: [PERMISSIONS.ADMISSIONS_READ],
  },
]);
assert.equal(officerEffective.permissions.includes(PERMISSIONS.STUDENTS_IMPORT), true);
assert.equal(
  canAccessAdminPage("ADMISSIONS_OFFICER", officerEffective.permissions, "/admin/students/import"),
  true,
);

const restrictedOfficer = resolveEffectivePermissions("ADMISSIONS_OFFICER", [
  { roleCode: "ADMISSIONS_OFFICER", explicitPermissions: [PERMISSIONS.ADMISSIONS_READ] },
]);
assert.equal(restrictedOfficer.permissions.includes(PERMISSIONS.STUDENTS_IMPORT), false);
assert.equal(
  canAccessAdminPage("ADMISSIONS_OFFICER", restrictedOfficer.permissions, "/admin/students/import"),
  false,
);

const accountantDefaults = getDefaultPermissionsForRole("ACCOUNTANT");
assert.equal(accountantDefaults.includes(PERMISSIONS.STUDENTS_IMPORT), false);
assert.equal(canAccessAdminPage("ACCOUNTANT", accountantDefaults, "/admin/students/import"), false);

const institutionAdmin = resolveEffectivePermissions("INSTITUTION_ADMIN");
assert.deepEqual(institutionAdmin.permissions, [PERMISSIONS.ADMIN_ALL]);
assert.equal(
  canAccessAdminPage("INSTITUTION_ADMIN", institutionAdmin.permissions, "/admin/students/import"),
  true,
);

async function verifyDatabaseAssignmentsAndLazyStorage() {
const originalFindMany = db.userRoleAssignment.findMany;
const testInstitutionId = "11111111-1111-4111-8111-111111111111";
let testAssignments: Array<{ role: { code: string; permissions: Array<{ permission: { code: string } }> } }> = [
  {
    role: {
      code: "ADMISSIONS_OFFICER",
      permissions: [{ permission: { code: PERMISSIONS.STUDENTS_IMPORT } }],
    },
  },
];
(db.userRoleAssignment as any).findMany = async () => testAssignments;

try {
  const assignedOfficer = await resolveUserPermissionsFromDb(
    "test-admissions-officer",
    testInstitutionId,
    "ADMISSIONS_OFFICER",
  );
  assert.equal(assignedOfficer.permissions.includes(PERMISSIONS.STUDENTS_IMPORT), true);

  testAssignments = [
    {
      role: {
        code: "ACCOUNTANT",
        permissions: [{ permission: { code: PERMISSIONS.FEES_READ } }],
      },
    },
  ];
  const assignedAccountant = await resolveUserPermissionsFromDb(
    "test-accountant",
    testInstitutionId,
    "ACCOUNTANT",
  );
  assert.equal(assignedAccountant.permissions.includes(PERMISSIONS.STUDENTS_IMPORT), false);

  const assignedInstitutionAdmin = await resolveUserPermissionsFromDb(
    "test-institution-admin",
    testInstitutionId,
    "INSTITUTION_ADMIN",
  );
  assert.deepEqual(assignedInstitutionAdmin.permissions, [PERMISSIONS.ADMIN_ALL]);
} finally {
  (db.userRoleAssignment as any).findMany = originalFindMany;
}

const previousSupabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const previousSupabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
try {
  const { getSupabaseStorage } = await import("../lib/supabase/storage");
  assert.throws(
    () => getSupabaseStorage(),
    /Supabase Storage is not configured/,
    "Storage configuration should be validated at call time with a clear error.",
  );
} finally {
  if (previousSupabaseUrl !== undefined) process.env.NEXT_PUBLIC_SUPABASE_URL = previousSupabaseUrl;
  if (previousSupabaseKey !== undefined) process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = previousSupabaseKey;
}

console.log("Permission UUID mapping, DB role assignment, role access, and lazy storage checks passed.");
}

verifyDatabaseAssignmentsAndLazyStorage().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
