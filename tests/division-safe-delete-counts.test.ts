import assert from "node:assert/strict";
import Module from "node:module";
import test from "node:test";

const countCalls: string[] = [];
const divisionQueries: any[] = [];
const fakeDb: any = {
  institutionDivision: {
    findFirst: async (args: any) => {
      divisionQueries.push(args);
      return { id: "division-1", institutionId: "institution-1", status: "ACTIVE", isDefault: true };
    },
  },
  student: { count: async () => { countCalls.push("students"); return 2; } },
  enrollment: { count: async () => { countCalls.push("enrollments"); return 0; } },
  feeInvoice: { count: async () => { countCalls.push("feeInvoices"); return 0; } },
  class: { count: async () => { countCalls.push("classes"); return 0; } },
  department: { count: async () => { countCalls.push("departments"); return 0; } },
  course: { count: async () => { countCalls.push("courses"); return 0; } },
  staffDivisionAssignment: { count: async () => { countCalls.push("staffAssignments"); return 0; } },
  divisionMembership: { count: async () => { countCalls.push("memberships"); return 0; } },
  studentEnrollmentHistory: { count: async () => { countCalls.push("enrollmentHistories"); return 0; } },
  $transaction: async (callback: (tx: any) => Promise<any>) => callback({
    institutionDivision: {
      update: async (args: any) => ({ id: args.where.id, ...args.data }),
      findFirst: async () => null,
    },
  }),
};

const originalLoad = Reflect.get(Module, "_load");
Reflect.set(Module, "_load", function (this: unknown, request: string, ...args: unknown[]) {
  if (request === "server-only") return {};
  if (request === "@/lib/db") return { __esModule: true, default: fakeDb };
  if (request === "@/lib/billing/division-entitlements") return {
    assertDivisionCreationCapacity: async () => {},
    assertDivisionTypeEntitled: async () => {},
    DivisionSubscriptionError: class extends Error {},
  };
  return Reflect.apply(originalLoad, this, [request, ...args]);
});

let deleteDivision: typeof import("../lib/services/division.service").deleteDivision;
test.before(async () => {
  ({ deleteDivision } = await import("../lib/services/division.service"));
});
test.after(() => Reflect.set(Module, "_load", originalLoad));

test("division safe deletion counts records without relation joins", async () => {
  const result = await deleteDivision("institution-1", "division-1", { forceArchive: true });
  assert.equal(result.action, "ARCHIVED");
  assert.equal(divisionQueries.length, 1);
  assert.equal("include" in divisionQueries[0], false);
  assert.deepEqual(countCalls.sort(), [
    "classes", "courses", "departments", "enrollmentHistories", "enrollments",
    "feeInvoices", "memberships", "staffAssignments", "students",
  ]);
  assert.match(result.message, /2 students/);
});
