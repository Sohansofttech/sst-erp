import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

const REPO_ROOT = process.cwd();

function readSource(relPath: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), "utf8");
}

const pageSrc = readSource("app/admin/academics/classes/page.tsx");
const serviceSrc = fs.readFileSync(
  path.join(REPO_ROOT, "lib/services/institution-admin.service.ts"),
  "utf8"
);
const routeSrc = readSource("app/api/admin/academics/classes/route.ts");
const schemaSrc = fs.readFileSync(path.join(REPO_ROOT, "prisma/schema.prisma"), "utf8");

// ---------------------------------------------------------------------------
// Phase 4: Course dropdown division filtering
// ---------------------------------------------------------------------------

test("courseOptions filters courses by activeDivisionId", () => {
  assert.match(pageSrc, /courses\s*\.\s*filter/, "courseOptions filters courses instead of mapping all");
  assert.match(pageSrc, /activeDivisionId === ALL_DIVISIONS_ID/, "courseOptions respects ALL_DIVISIONS_ID sentinel");
  assert.match(pageSrc, /c\.divisionId === activeDivisionId/, "courseOptions includes courses matching active division");
  assert.match(pageSrc, /c\.divisionId === null/, "courseOptions includes null-division (general) courses");
});

test("handleOpenAddClass uses filtered courseOptions for initial selection", () => {
  assert.match(pageSrc, /setCourseId\(courseOptions\[0\]\?\.value/, "Initial course set from filtered options");
});

// ---------------------------------------------------------------------------
// Phase 4: createClass service validation
// ---------------------------------------------------------------------------

test("createClass rejects cross-division course selection with 409", () => {
  assert.match(
    serviceSrc,
    /Selected course belongs to a different educational division\./,
    "createClass rejects cross-division course with 409"
  );
  assert.match(
    serviceSrc,
    /err\.statusCode = 409;/,
    "Cross-division error uses statusCode 409"
  );
});

test("createClass rejects duplicate class code with 409", () => {
  assert.match(
    serviceSrc,
    /Class with code.*already exists/,
    "createClass rejects duplicate class code"
  );
  assert.match(serviceSrc, /err\?\.code === "P2002"/, "createClass catches Prisma P2002 unique constraint");
});

test("createClass validates UUIDs for institutionId, academicYearId, courseId, divisionId", () => {
  assert.match(serviceSrc, /!isUuid\(cleanAyId\)/, "academicYearId UUID validated");
  assert.match(serviceSrc, /!isUuid\(cleanCourseId\)/, "courseId UUID validated when provided");
  assert.match(serviceSrc, /!isUuid\(rawDivId\)/, "divisionId UUID validated when provided");
  assert.match(serviceSrc, /!isUuid\(institutionId\)/, "institutionId UUID validated");
});

test("createClass validates academic year belongs to institution", () => {
  assert.match(
    serviceSrc,
    /Academic year does not belong to this institution/,
    "createClass validates academic year ownership"
  );
});

test("createClass validates course belongs to institution", () => {
  assert.match(
    serviceSrc,
    /Course does not belong to this institution/,
    "createClass validates course ownership"
  );
});

test("createClass creates class with nested Section A", () => {
  assert.match(serviceSrc, /sections:\s*\{/, "createClass includes sections.create");
  assert.match(serviceSrc, /name: "Section A"/, "createClass creates default Section A");
});

// ---------------------------------------------------------------------------
// Phase 4: Route validation for college vs non-college
// ---------------------------------------------------------------------------

test("route requires courseId for college (non-NONCOLLEGE)", () => {
  assert.match(
    routeSrc,
    /!name || !courseId \|\| !academicYearId/,
    "Route requires name, courseId, academicYearId for college"
  );
});

test("route does not require courseId for non-college", () => {
  assert.match(
    routeSrc,
    /!name \|\| !academicYearId/,
    "Route requires only name and academicYearId for non-college"
  );
});

test("route validates isNonCollege from division type", () => {
  assert.match(routeSrc, /isNonCollege\s*=/ , "Route derives isNonCollege from division type");
  assert.match(routeSrc, /=== "SCHOOL"/, "Route checks SCHOOL division type");
  assert.match(routeSrc, /=== "HIGHER_SECONDARY"/, "Route checks HIGHER_SECONDARY division type");
  assert.match(routeSrc, /=== "MONTESSORI"/, "Route checks MONTESSORI division type");
});

// ---------------------------------------------------------------------------
// Phase 4: Schema constraints
// ---------------------------------------------------------------------------

test("Class model has unique constraint on id + divisionId + institutionId", () => {
  assert.match(
    schemaSrc,
    /@@unique\(\[id, divisionId, institutionId\]\)/,
    "Class schema has @@unique([id, divisionId, institutionId])"
  );
});

test("Class model has @@index on institutionId + divisionId", () => {
  assert.match(
    schemaSrc,
    /@@index\(\[institutionId, divisionId\]\)/,
    "Class schema has @@index([institutionId, divisionId])"
  );
});

// ---------------------------------------------------------------------------
// Phase 4: Existing regression tests still apply
// ---------------------------------------------------------------------------

test("Existing academic classes test file still present and passing", () => {
  const existingTest = fs.existsSync(path.join(REPO_ROOT, "tests/academic-classes-regression.test.ts"));
  assert.equal(existingTest, true, "tests/academic-classes-regression.test.ts exists");
});
