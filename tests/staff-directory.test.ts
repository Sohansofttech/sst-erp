import assert from "node:assert/strict";
import Module from "node:module";
import { test } from "node:test";
import type { StaffItem } from "@/types/institution";
import {
  getStaffSummaryCounts,
  matchesStaffDirectoryView,
  matchesStaffSummaryFilter,
} from "../lib/staff-directory";

function staff(status: StaffItem["status"], employmentType: StaffItem["employmentType"]): StaffItem {
  return {
    id: `${status}-${employmentType}`,
    employeeId: "EMP-001",
    firstName: "Test",
    lastName: "Member",
    fullName: "Test Member",
    email: "test@example.test",
    phone: "0000000000",
    designation: "Teacher",
    departmentId: "dept-1",
    departmentName: "Academics",
    employmentType,
    joiningDate: "2026-01-01",
    qualification: "Degree",
    assignedRoleId: "TEACHER",
    assignedRoleName: "Teacher",
    status,
    gender: "Other",
  };
}

test("staff summary counts and card filters use each record's stored status and employment type", () => {
  const records = [
    staff("Active", "Full-Time"),
    staff("On Leave", "Part-Time"),
    staff("Inactive", "Full-Time"),
    staff("Archived", "Unspecified"),
  ];

  assert.deepEqual(getStaffSummaryCounts(records), {
    total: 4,
    active: 1,
    fullTime: 2,
    onLeaveOrInactive: 2,
    deactivated: 1,
  });
  assert.equal(records.filter((item) => matchesStaffSummaryFilter(item, "FULL_TIME")).length, 2);
  assert.equal(records.filter((item) => matchesStaffSummaryFilter(item, "ON_LEAVE_INACTIVE")).length, 2);
});

test("staff directory views retain on-leave staff with active employees and separate deactivated records", () => {
  const active = staff("Active", "Full-Time");
  const onLeave = staff("On Leave", "Part-Time");
  const inactive = staff("Inactive", "Full-Time");
  const archived = staff("Archived", "Unspecified");

  assert.equal([active, onLeave, inactive, archived].filter((item) => matchesStaffDirectoryView(item, "active")).length, 2);
  assert.equal([active, onLeave, inactive, archived].filter((item) => matchesStaffDirectoryView(item, "deactivated")).length, 1);
  assert.equal([active, onLeave, inactive, archived].filter((item) => matchesStaffDirectoryView(item, "all")).length, 4);
});

test("optional staff profile lookup failures do not remove institution user directory records", async () => {
  const institutionId = "11111111-1111-4111-8111-111111111111";
  const userId = "22222222-2222-4222-8222-222222222222";
  let userQuery: any;
  const db = {
    user: {
      findMany: async (query: any) => {
        userQuery = query;
        return [{
          id: userId,
          institutionId,
          fullName: "Existing Teacher",
          email: "teacher@example.test",
          phone: "0000000000",
          role: "TEACHER",
          isActive: true,
          status: "ACTIVE",
          createdAt: new Date("2026-01-01T00:00:00.000Z"),
          teacherProfile: {
            id: "33333333-3333-4333-8333-333333333333",
            institutionId,
            userId,
            employeeId: "EMP-0001",
            designation: "Teacher",
            department: "Academics",
          },
        }];
      },
    },
    platformSetting: { findUnique: async () => null },
    userRoleAssignment: { findMany: async () => [] },
    staff: { findMany: async () => { throw new Error("Optional profile relation unavailable"); } },
  };
  const originalLoad = Reflect.get(Module, "_load");
  Reflect.set(Module, "_load", function (this: unknown, request: string, ...args: unknown[]) {
    if (request === "server-only") return {};
    if (request === "@/lib/db") return { __esModule: true, default: db, db };
    if (["./email.service", "./notification.service", "@/lib/auth/jwt", "@/lib/billing/user-capacity", "@/lib/billing/student-capacity", "@/lib/db/concurrency", "@/lib/fees/offline-collection", "@/lib/fees/day-boundary", "@/lib/fees/schema-capabilities", "./fee-receipt.service", "@/lib/services/fee-collection.service", "@/lib/student/profile-correction", "./feedback-storage", "./student-profile-update"].includes(request)) return {};
    return Reflect.apply(originalLoad, this, [request, ...args]);
  });

  try {
    const service = await import(`../lib/services/institution-admin.service?staff-retention-${Date.now()}`);
    const rows = await service.getStaff(institutionId, { includeArchived: true });

    assert.equal(rows.length, 1);
    assert.equal(rows[0].id, userId);
    assert.equal(rows[0].staff.fullName, "Existing Teacher");
    assert.equal(rows[0].staff.staffEmployeeId, "EMP-0001");
    assert.equal(userQuery.where.institutionId, institutionId);
    assert.deepEqual(userQuery.where.role.in, [
      "TEACHER", "ADMIN", "STAFF", "HOD", "ADMISSIONS_OFFICER", "ACCOUNTANT", "HOSTEL_WARDEN", "TRANSPORT_OFFICER",
    ]);
    assert.equal(Object.hasOwn(userQuery.select, "staff"), false);
    assert.equal(userQuery.select.teacherProfile, true);
  } finally {
    Reflect.set(Module, "_load", originalLoad);
  }
});
