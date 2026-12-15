import assert from "node:assert/strict";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { GET as getFaculty } from "../app/api/admin/timetable/faculty/route";
import {
  resolveFacultyDivision,
  type FacultyDepartmentMapping,
} from "../lib/timetable/faculty-scope";

const departments: FacultyDepartmentMapping[] = [
  { id: "department-a", name: "Computer Science", code: "CS", divisionId: "division-a" },
  { id: "department-b", name: "Commerce", code: "COM", divisionId: "division-b" },
];

test("institution-wide division list includes matching and unlinked teachers, not other-division teachers", () => {
  const linkedToDivision = resolveFacultyDivision(
    {
      teacherDepartment: "department-a",
      staffDivisionIds: [],
      userDivisionIds: [],
    },
    departments,
    "division-a",
    true
  );
  const linkedElsewhere = resolveFacultyDivision(
    {
      teacherDepartment: "COM",
      staffDivisionIds: [],
      userDivisionIds: [],
    },
    departments,
    "division-a",
    true
  );
  const conflictingLegacyDepartment = resolveFacultyDivision(
    {
      teacherDepartment: "department-a",
      staffDivisionIds: ["division-b"],
      userDivisionIds: [],
    },
    departments,
    "division-a",
    true
  );
  const unlinked = resolveFacultyDivision(
    {
      teacherDepartment: "General Academics",
      staffDivisionIds: [],
      userDivisionIds: [],
    },
    departments,
    "division-a",
    true
  );

  assert.deepEqual(linkedToDivision, {
    include: true,
    divisionLinked: true,
    departmentName: "Computer Science",
  });
  assert.equal(linkedElsewhere.include, false);
  assert.equal(conflictingLegacyDepartment.include, false);
  assert.equal(conflictingLegacyDepartment.divisionLinked, true);
  assert.deepEqual(unlinked, {
    include: true,
    divisionLinked: false,
    departmentName: "General Academics",
  });
});

test("division-scoped users do not receive unlinked or other-division faculty", () => {
  const unlinked = resolveFacultyDivision(
    { teacherDepartment: null, staffDivisionIds: [], userDivisionIds: [] },
    departments,
    "division-a",
    false
  );
  const linkedByStaff = resolveFacultyDivision(
    {
      teacherDepartment: null,
      staffDepartmentId: "department-a",
      staffDivisionIds: [],
      userDivisionIds: [],
    },
    departments,
    "division-a",
    false
  );

  assert.equal(unlinked.include, false);
  assert.deepEqual(linkedByStaff, {
    include: true,
    divisionLinked: true,
    departmentName: "Unassigned",
  });
});

test("ambiguous department-name mappings are not treated as verified division links", () => {
  const duplicateNames = [
    { id: "department-a", name: "Science", code: "SCI-A", divisionId: "division-a" },
    { id: "department-b", name: "Science", code: "SCI-B", divisionId: "division-b" },
  ];
  const resolution = resolveFacultyDivision(
    {
      teacherDepartment: "Science",
      staffDivisionIds: [],
      userDivisionIds: [],
    },
    duplicateNames,
    "division-a",
    true
  );

  assert.deepEqual(resolution, {
    include: true,
    divisionLinked: false,
    departmentName: "Science",
  });
});

test("faculty API rejects an unauthenticated request before querying faculty data", async () => {
  const response = await getFaculty(
    new NextRequest("http://localhost/api/admin/timetable/faculty")
  );
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), {
    success: false,
    error: "Authentication required. Please log in to access Institution Admin.",
  });
});
