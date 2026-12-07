import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import Module from "node:module";
import { NextRequest } from "next/server";

const originalLoad = (Module as any)._load;

function mockModules(mocks: Record<string, any>) {
  (Module as any)._load = function (request: string, parent: any, isMain: boolean) {
    if (Object.prototype.hasOwnProperty.call(mocks, request)) {
      return mocks[request];
    }
    return originalLoad.apply(this, arguments);
  };
  return () => {
    (Module as any)._load = originalLoad;
  };
}

test("teacher.service.ts sends student & parent notifications for Quiz, Study Material, Assignment, and IA", () => {
  const teacherSrc = fs.readFileSync(
    path.join(process.cwd(), "lib/services/teacher.service.ts"),
    "utf8"
  );
  assert.match(teacherSrc, /title:\s*`New Quiz: \$\{input\.title\}`/);
  assert.match(teacherSrc, /title:\s*`New Quiz: \$\{dbQuiz\.title\}`/);
  assert.match(teacherSrc, /title:\s*`New Study Material: \$\{input\.title\}`/);
  assert.match(teacherSrc, /title:\s*`New Assignment: \$\{input\.title\}`/);
  assert.match(teacherSrc, /title:\s*`New Internal Assessment: \$\{input\.title\}`/);
  assert.match(teacherSrc, /title:\s*`Internal Assessment Published: \$\{current\.title\}`/);
});

test("GET /api/shared/notifications maps Quiz, Assignment, Study Material, and IA notifications to exact student routes", async () => {
  const restore = mockModules({
    "@/lib/auth/session": {
      requireAuth: async () => ({
        userId: "u-stu-1",
        institutionId: "inst-1",
        role: "STUDENT",
      }),
      UnauthorizedError: class extends Error {},
      ForbiddenError: class extends Error {},
    },
    "@/lib/services/notification.service": {
      getUserNotifications: async () => [
        {
          id: "n-quiz",
          isRead: false,
          notification: {
            title: "New Quiz: Arithmetic Progressions Quick Check",
            message: "Quiz available",
            category: "ACADEMIC",
            createdAt: new Date("2026-12-07T00:00:00Z"),
          },
        },
        {
          id: "n-assign",
          isRead: false,
          notification: {
            title: "New Assignment: Lab 1",
            message: "Assignment posted",
            category: "ACADEMIC",
            createdAt: new Date("2026-12-07T00:00:00Z"),
          },
        },
        {
          id: "n-mat",
          isRead: false,
          notification: {
            title: "New Study Material: Unit 1 Notes",
            message: "Material uploaded",
            category: "ACADEMIC",
            createdAt: new Date("2026-12-07T00:00:00Z"),
          },
        },
        {
          id: "n-ia",
          isRead: false,
          notification: {
            title: "New Internal Assessment: IA-1",
            message: "IA scheduled",
            category: "ACADEMIC",
            createdAt: new Date("2026-12-07T00:00:00Z"),
          },
        },
      ],
      markNotificationAsRead: async () => {},
    },
  });

  try {
    const route = await import(`../app/api/shared/notifications/route?t=${Date.now()}`);
    const res = await route.GET(new NextRequest("http://localhost/api/shared/notifications"));
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.data[0].actionUrl, "/student/lms?tab=QUIZZES");
    assert.equal(json.data[1].actionUrl, "/student/lms?tab=ASSIGNMENTS");
    assert.equal(json.data[2].actionUrl, "/student/lms?tab=MATERIALS");
    assert.equal(json.data[3].actionUrl, "/student/assessments");
  } finally {
    restore();
  }
});

test("Student Dashboard API & UI expose Quizzes (Play Quiz), Study Materials, Assignments, and Internal Assessments", () => {
  const dashApiSrc = fs.readFileSync(
    path.join(process.cwd(), "app/api/student/dashboard/route.ts"),
    "utf8"
  );
  assert.match(dashApiSrc, /db\.quiz\.findMany/);
  assert.match(dashApiSrc, /db\.lmsCourseMaterial\.findMany/);
  assert.match(dashApiSrc, /db\.assessmentRecord\.findMany/);

  const dashUiSrc = fs.readFileSync(
    path.join(process.cwd(), "components/dashboard/StudentParentDashboard.tsx"),
    "utf8"
  );
  assert.match(dashUiSrc, /Quizzes & Practice Tests/);
  assert.match(dashUiSrc, /Play Quiz/);
  assert.match(dashUiSrc, /\/student\/lms\?tab=QUIZZES/);
  assert.match(dashUiSrc, /Study Materials \(LMS\)/);
  assert.match(dashUiSrc, /\/student\/lms\?tab=MATERIALS/);
  assert.match(dashUiSrc, /Internal Assessments/);
  assert.match(dashUiSrc, /\/student\/assessments/);

  const lmsPageSrc = fs.readFileSync(
    path.join(process.cwd(), "app/student/lms/page.tsx"),
    "utf8"
  );
  assert.match(lmsPageSrc, /URLSearchParams\(window\.location\.search\)\.get\("tab"\)/);
});
