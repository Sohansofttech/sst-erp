import assert from "node:assert/strict";
import fs from "node:fs";
import Module from "node:module";
import path from "node:path";
import { test } from "node:test";
import { NextRequest } from "next/server";

const INST_ID = "11111111-1111-4111-8111-111111111111";

function mockModules(mocks: Record<string, unknown>) {
  const originalLoad = Reflect.get(Module, "_load");
  Reflect.set(Module, "_load", function (this: unknown, request: string, ...args: unknown[]) {
    if (request === "server-only") return {};
    if (Object.prototype.hasOwnProperty.call(mocks, request)) {
      return mocks[request];
    }
    return Reflect.apply(originalLoad, this, [request, ...args]);
  });
  return () => Reflect.set(Module, "_load", originalLoad);
}

test("DB-030: report-cards and montessori/milestones GET queries pass bounded take=1000", async () => {
  const capturedTakes: number[] = [];

  const dbMock = {
    student: {
      findMany: async () => [
        {
          id: "stu-1",
          firstName: "Aarav",
          lastName: "K",
          fullName: "Aarav K",
          rollNumber: "R1",
          admissionNumber: "ADM1",
          currentDivisionId: null,
          currentDivision: null,
          enrollments: [],
        },
      ],
    },
    academicTerm: { findFirst: async () => null },
    subject: { findMany: async () => [] },
    assessmentRecord: {
      findMany: async (args: any) => {
        capturedTakes.push(args.take);
        return [];
      },
    },
    examResult: {
      findMany: async (args: any) => {
        capturedTakes.push(args.take);
        return [];
      },
    },
  };

  const restore = mockModules({
    "@/lib/db": { __esModule: true, default: dbMock, db: dbMock },
    "@/lib/security/division-context": {
      resolveDivisionContext: async () => ({
        institutionId: INST_ID,
        userId: "u-admin",
        userRole: "ADMIN",
        isInstitutionWideAdmin: true,
        activeDivisionId: undefined,
      }),
    },
    "@/lib/security/support-access": { requireReadReq: async () => {}, requireWriteReq: async () => {} },
  });

  try {
    const rcRoute = await import(`../app/api/admin/academics/report-cards/route?t=${Date.now()}`);
    const rcRes = await rcRoute.GET(new NextRequest("http://localhost/api/admin/academics/report-cards"));
    assert.equal(rcRes.status, 200);

    const msRoute = await import(`../app/api/admin/academics/montessori/milestones/route?t=${Date.now()}`);
    const msRes = await msRoute.GET(new NextRequest("http://localhost/api/admin/academics/montessori/milestones"));
    assert.equal(msRes.status, 200);

    assert.deepEqual(capturedTakes, [1000, 1000, 1000]);
  } finally {
    restore();
  }
});

test("DB-042: stale root audit docs carry SUPERSEDED banners pointing to Stage C and post-PR88 audits", () => {
  const indexReport = fs.readFileSync(path.join(process.cwd(), "DB_INDEX_AUDIT_REPORT.md"), "utf8");
  const perfAudit = fs.readFileSync(path.join(process.cwd(), "PERFORMANCE_AUDIT.md"), "utf8");
  assert.match(indexReport, /\[SUPERSEDED/);
  assert.match(indexReport, /PHASE3_STAGE_C_INDEX_OPTIMIZATION_AUDIT\.md/);
  assert.match(perfAudit, /\[SUPERSEDED/);
  assert.match(perfAudit, /PHASE3_STAGE_C_INDEX_OPTIMIZATION_AUDIT\.md/);
});
