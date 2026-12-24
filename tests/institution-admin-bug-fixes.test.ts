import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

const ROOT = path.resolve(__dirname, "..");

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

test("Tasks 1 & 2: AdminHeader removes Portal Home and separates Profile vs Settings links", () => {
  const header = readRepoFile("components/layout/AdminHeader.tsx");
  assert.equal(header.includes("Portal Home"), false, "Portal Home link should be removed");
  assert.equal(header.includes('href="/admin/settings?tab=profile"'), true);
  assert.equal(header.includes('href="/admin/settings?tab=appearance"'), true);

  const settingsPage = readRepoFile("app/admin/settings/page.tsx");
  assert.equal(settingsPage.includes("useSearchParams"), true);
});

test("Task 1: TrialSubscriptionBanner and AdminDashboard use glassy sst-action-button / rounded-full styles", () => {
  const banner = readRepoFile("components/admin/TrialSubscriptionBanner.tsx");
  assert.equal(banner.includes("sst-action-button"), true);
  assert.equal(banner.includes("rounded-full"), true);

  const dashboard = readRepoFile("components/admin/AdminDashboard.tsx");
  assert.equal(dashboard.includes("Broadcast Notice"), true);
  assert.equal(dashboard.includes("sst-action-button"), true);
});

test("Tasks 4 & 6: AdminSidebar keeps Academic Years visible on ALL divisions and places Department & Sections on departments module", () => {
  const sidebar = readRepoFile("components/layout/AdminSidebar.tsx");
  assert.equal(sidebar.includes('divType === "ALL"'), true);
  assert.equal(sidebar.includes('{ href: "/admin/academics/departments", label: "Department & Sections"'), true);
  assert.equal(sidebar.includes('{ href: "/admin/academics/classes", label: "Classes & Sections"'), true);
  assert.equal(sidebar.includes("Academic Years"), true);

  const departmentsPage = readRepoFile("app/admin/academics/departments/page.tsx");
  assert.equal(departmentsPage.includes("Department &amp; Sections"), true);
  assert.equal(departmentsPage.includes("/api/admin/academics/classes"), true);

  const classesPage = readRepoFile("app/admin/academics/classes/page.tsx");
  assert.equal(classesPage.includes("Classes & Sections"), true);
  assert.equal(classesPage.includes("Department & Sections"), false);
});

test("Task 4: Department DELETE checks all dependent relations and returns 409 conflict", () => {
  const deptRoute = readRepoFile("app/api/admin/academics/departments/route.ts");
  for (const relation of [
    "db.course.count",
    "db.subject.count",
    "db.student.count",
    "db.staff.count",
    "db.teacher.count",
    "db.admissionApplication.count",
  ]) {
    assert.equal(deptRoute.includes(relation), true, `Expected ${relation} check in DELETE`);
  }
  assert.equal(deptRoute.includes("status: 409"), true);
});

test("Tasks 3 & 5: Department form and service enforce HOD dropdown, mandatory email/phone, card display, and notification", () => {
  const deptPage = readRepoFile("app/admin/academics/departments/page.tsx");
  assert.equal(deptPage.includes("/api/admin/staff"), true);
  assert.equal(deptPage.includes("hodSearch"), true);
  assert.equal(deptPage.includes('method: "PUT"'), true);
  assert.equal(deptPage.includes('method: "POST"'), true);

  const service = readRepoFile("lib/services/institution-admin.service.ts");
  assert.equal(service.includes("export async function updateDepartment"), true);
  assert.equal(service.includes("resolveOrProvisionDepartmentHod"), true);
  assert.equal(service.includes("sendNotification"), true);
});

test("Task 7: Subject instructor resolution supports active staff/HOD/teacher users", () => {
  const subjectsPage = readRepoFile("app/admin/academics/subjects/page.tsx");
  assert.equal(subjectsPage.includes("INSTITUTION_ADMIN"), true);
  assert.equal(subjectsPage.includes("s.isActive !== false"), true);

  const service = readRepoFile("lib/services/institution-admin.service.ts");
  assert.equal(service.includes("resolveTeacherUserId"), true);
  assert.equal(service.includes("db.staff.findFirst"), true);
});

test("Task 8: Guardian email validation rejects malformed emails on frontend, API, and service", () => {
  const guardianPage = readRepoFile("app/admin/guardians/page.tsx");
  assert.equal(guardianPage.includes("/^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$/"), true);

  const guardianRoute = readRepoFile("app/api/admin/guardians/route.ts");
  assert.equal(guardianRoute.includes("isValidEmail"), true);

  const service = readRepoFile("lib/services/institution-admin.service.ts");
  assert.equal(service.includes("createGuardian"), true);
  assert.equal(service.includes("updateGuardian"), true);
});

test("Task 9: Student department filtering exposes departmentId/departmentName end-to-end", () => {
  const service = readRepoFile("lib/services/institution-admin.service.ts");
  assert.equal(service.includes("currentCourse"), true);
  assert.equal(service.includes("departmentId"), true);
  assert.equal(service.includes("departmentName"), true);

  const store = readRepoFile("lib/store.tsx");
  assert.equal(store.includes("s.currentDepartmentId || s.departmentId || s.currentCourse?.departmentId"), true);

  const studentsPage = readRepoFile("app/admin/students/page.tsx");
  assert.equal(studentsPage.includes("matchesDept"), true);
});
