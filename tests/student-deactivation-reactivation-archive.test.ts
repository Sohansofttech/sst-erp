import assert from "node:assert/strict";
import { test } from "node:test";
import "./helpers/server-only-shim";

// ---------------------------------------------------------------------------
// Test infrastructure: mock global.prisma so the db Proxy delegates to it
// ---------------------------------------------------------------------------

let origGlobalPrisma: any = undefined;
let calls: any[] = [];

function setMockPrisma(impl: {
  studentFindFirst?: any;
  studentFindMany?: any;
  studentUpdateMany?: any;
  studentUpdateCount?: number;
  userUpdateMany?: any;
  userFindUnique?: any;
  platformSettingFindUnique?: any;
  platformSettingUpsert?: any;
  transaction?: any;
  attendanceRecordCount?: any;
  feePaymentCount?: any;
  feeInvoiceCount?: any;
  examResultCount?: any;
  enrollmentCount?: any;
  assessmentRecordCount?: any;
}) {
  // Track the last updateMany data so tx-level findFirst can return updated values
  let lastStudentUpdateData: any = null;
  let lastUserUpdateData: any = null;

  const txImpl: any = {
    student: {
      updateMany: async (args: any) => {
        calls.push({ tx_studentUpdateMany: args });
        lastStudentUpdateData = args.data;
        return { count: impl.studentUpdateCount ?? 1 };
      },
      findFirst: async (args: any) => {
        if (lastStudentUpdateData && lastStudentUpdateData.status) {
          return { id: args.where.id, institutionId: args.where.institutionId, status: lastStudentUpdateData.status };
        }
        return impl.studentFindFirst ?? (async () => null);
      },
    },
    user: {
      updateMany: async (args: any) => {
        calls.push({ tx_userUpdateMany: args });
        lastUserUpdateData = args.data;
        return { count: 1 };
      },
      findUnique: impl.userFindUnique ?? (async () => null),
    },
    platformSetting: {
      findUnique: async (args: any) => {
        calls.push({ tx_platformSettingFindUnique: args });
        return impl.platformSettingFindUnique ? impl.platformSettingFindUnique(args) : null;
      },
      upsert: async (args: any) => {
        calls.push({ platformSettingUpsert: args });
        return {};
      },
    },
    attendanceRecord: {
      count: impl.attendanceRecordCount ?? (async () => 0),
    },
    feePayment: {
      count: impl.feePaymentCount ?? (async () => 0),
    },
    feeInvoice: {
      count: impl.feeInvoiceCount ?? (async () => 0),
    },
    examResult: {
      count: impl.examResultCount ?? (async () => 0),
    },
    enrollment: {
      count: impl.enrollmentCount ?? (async () => 0),
    },
    assessmentRecord: {
      count: impl.assessmentRecordCount ?? (async () => 0),
    },
    $executeRaw: async (strings: TemplateStringsArray, ...values: any[]) => {
      calls.push({ auditInsert: { sql: Array.from(strings).join("?"), values } });
      return {};
    },
  };

  calls = [];

  const mockPrisma = new Proxy({}, {
    get(_target, prop: string) {
      if (prop === "student") {
        return {
          findFirst: impl.studentFindFirst ?? (async () => null),
          findMany: impl.studentFindMany ?? (async () => []),
          updateMany: async (args: any) => {
            calls.push({ studentUpdateMany: args });
            lastStudentUpdateData = args.data;
            return { count: 1 };
          },
        };
      }
      if (prop === "user") {
        return {
          updateMany: async (args: any) => {
            calls.push({ userUpdateMany: args });
            lastUserUpdateData = args.data;
            return { count: 1 };
          },
          findUnique: impl.userFindUnique ?? (async () => null),
        };
      }
      if (prop === "platformSetting") {
        return {
          findUnique: async (args: any) => {
            calls.push({ platformSettingFindUnique: args });
            return impl.platformSettingFindUnique ? impl.platformSettingFindUnique(args) : null;
          },
          upsert: async (args: any) => {
            calls.push({ platformSettingUpsert: args });
            return {};
          },
        };
      }
      if (prop === "attendanceRecord") {
        return { count: impl.attendanceRecordCount ?? (async () => 0) };
      }
      if (prop === "feePayment") {
        return { count: impl.feePaymentCount ?? (async () => 0) };
      }
      if (prop === "feeInvoice") {
        return { count: impl.feeInvoiceCount ?? (async () => 0) };
      }
      if (prop === "examResult") {
        return { count: impl.examResultCount ?? (async () => 0) };
      }
      if (prop === "enrollment") {
        return { count: impl.enrollmentCount ?? (async () => 0) };
      }
      if (prop === "assessmentRecord") {
        return { count: impl.assessmentRecordCount ?? (async () => 0) };
      }
      if (prop === "$transaction") {
        return impl.transaction ?? (async (cb: any) => {
          calls.push({ tx_started: true });
          const result = await cb(txImpl);
          calls.push({ tx_completed: true });
          return result;
        });
      }
      if (prop === "$executeRaw") {
        return async (strings: TemplateStringsArray, ...values: any[]) => {
          calls.push({ auditInsert: { sql: Array.from(strings).join("?"), values } });
          return {};
        };
      }
      return undefined;
    },
  });

  origGlobalPrisma = (globalThis as any).prisma;
  (globalThis as any).prisma = mockPrisma;

  return {
    restore: () => {
      (globalThis as any).prisma = origGlobalPrisma;
      calls = [];
      lastStudentUpdateData = null;
      lastUserUpdateData = null;
    },
    getCalls: () => calls,
  };
}

const INST = "11111111-1111-1111-8111-111111111111";
const STUDENT_ID = "stu-001";
const USER_ID = "user-001";

async function assertLifecycleTransitionRejected(
  action: "DEACTIVATE" | "REACTIVATE",
  status: string
) {
  const { restore, getCalls } = setMockPrisma({
    studentFindFirst: async () => ({
      id: STUDENT_ID,
      institutionId: INST,
      status,
      userId: USER_ID,
    }),
  });

  try {
    const service = await import("../lib/services/institution-admin.service");
    const operation = action === "DEACTIVATE"
      ? service.deactivateStudent(INST, STUDENT_ID)
      : service.reactivateStudent(INST, STUDENT_ID);

    await assert.rejects(operation, (error: any) => {
      assert.equal(error.statusCode, 409);
      assert.match(error.message, new RegExp(`Only ${action === "DEACTIVATE" ? "ACTIVE" : "INACTIVE"} students`));
      return true;
    });
    assert.equal(getCalls().some((call: any) => call.tx_started), false, "ineligible transition must not start a transaction");
  } finally {
    restore();
  }
}

test("legacy archived database statuses map into the Inactive directory", async () => {
  const { mapDbStudentLifecycleStatus } = await import("../lib/student-lifecycle");
  assert.equal(mapDbStudentLifecycleStatus("INACTIVE"), "Inactive");
  assert.equal(mapDbStudentLifecycleStatus("ARCHIVED"), "Inactive");
});

// ---------------------------------------------------------------------------
// buildStudentListWhere tests (pure function, no DB needed)
// ---------------------------------------------------------------------------

test("buildStudentListWhere returns ACTIVE-only filter by default", async () => {
  const { buildStudentListWhere } = await import("../lib/services/institution-admin.service");
  const where = buildStudentListWhere(INST);
  assert.equal(where.status, "ACTIVE");
  assert.equal(where.institutionId, INST);
});

test("buildStudentListWhere returns no status filter for ALL", async () => {
  const { buildStudentListWhere } = await import("../lib/services/institution-admin.service");
  const where = buildStudentListWhere(INST, { status: "ALL" });
  assert.equal(Object.hasOwn(where, "status"), false);
  assert.equal(where.institutionId, INST);
});

test("buildStudentListWhere returns no status filter for the Inactive directory's ALL query", async () => {
  const { buildStudentListWhere } = await import("../lib/services/institution-admin.service");
  const where = buildStudentListWhere(INST, { status: "ALL" });
  assert.equal(Object.hasOwn(where, "status"), false);
});

test("buildStudentListWhere filters by INACTIVE status string directly", async () => {
  const { buildStudentListWhere } = await import("../lib/services/institution-admin.service");
  const where = buildStudentListWhere(INST, { status: "INACTIVE" });
  assert.equal(where.status, "INACTIVE");
});

test("buildStudentListWhere trims and uppercases status", async () => {
  const { buildStudentListWhere } = await import("../lib/services/institution-admin.service");
  const where = buildStudentListWhere(INST, { status: "  inactive  " });
  assert.equal(where.status, "INACTIVE");
});

test("buildStudentListWhere adds search OR conditions", async () => {
  const { buildStudentListWhere } = await import("../lib/services/institution-admin.service");
  const where = buildStudentListWhere(INST, { search: "john" });
  assert.ok(where.OR);
  assert.equal(where.OR.length, 3);
});

// ---------------------------------------------------------------------------
// Deactivation service tests
// ---------------------------------------------------------------------------

test("deactivateStudent sets Student status to INACTIVE and User isActive to false, without archive registry", async () => {
  const { restore, getCalls } = setMockPrisma({
    studentFindFirst: async () => ({
      id: STUDENT_ID,
      institutionId: INST,
      status: "ACTIVE",
      userId: USER_ID,
      fullName: "John Doe",
    }),
    platformSettingFindUnique: async () => null,
  });

  try {
    const { deactivateStudent: svcDeactivateStudent } = await import("../lib/services/institution-admin.service");
    const result = await svcDeactivateStudent(INST, STUDENT_ID, "actor-001");

    assert.equal(result.success, true);
    assert.equal(result.data.status, "INACTIVE");

    const txCalls = getCalls();
    // Verify student status was set to INACTIVE inside transaction
    const txStudentUpdate = txCalls.find((c: any) => c.tx_studentUpdateMany);
    assert.ok(txStudentUpdate, "tx.student.updateMany should be called");
    assert.equal(txStudentUpdate.tx_studentUpdateMany.data.status, "INACTIVE");
    assert.equal(txStudentUpdate.tx_studentUpdateMany.where.id, STUDENT_ID);
    assert.equal(txStudentUpdate.tx_studentUpdateMany.where.institutionId, INST);
    assert.equal(txStudentUpdate.tx_studentUpdateMany.where.status, "ACTIVE");

    // Verify user was deactivated inside transaction
    const txUserUpdate = txCalls.find((c: any) => c.tx_userUpdateMany);
    assert.ok(txUserUpdate, "tx.user.updateMany should be called");
    assert.equal(txUserUpdate.tx_userUpdateMany.data.isActive, false);
    assert.equal(txUserUpdate.tx_userUpdateMany.data.status, "INACTIVE");
    assert.equal(txUserUpdate.tx_userUpdateMany.where.id, USER_ID);
    assert.equal(txUserUpdate.tx_userUpdateMany.where.institutionId, INST);
    assert.ok(txCalls.some((call: any) => call.auditInsert?.values.includes("STUDENT_DEACTIVATED")), "Deactivation audit must be written");

    // Verify NO platformSetting upsert (no archive registry entry for deactivation)
    const upsertCall = txCalls.find((c: any) => c.platformSettingUpsert);
    assert.equal(upsertCall, undefined, "Deactivation must not create archive registry entry");
  } finally {
    restore();
  }
});

test("deactivateStudent returns 409 without user or audit writes when the conditional update loses a race", async () => {
  const { restore, getCalls } = setMockPrisma({
    studentFindFirst: async () => ({
      id: STUDENT_ID,
      institutionId: INST,
      status: "ACTIVE",
      userId: USER_ID,
    }),
    studentUpdateCount: 0,
  });

  try {
    const { deactivateStudent: svcDeactivateStudent } = await import("../lib/services/institution-admin.service");
    await assert.rejects(svcDeactivateStudent(INST, STUDENT_ID), (error: any) => {
      assert.equal(error.statusCode, 409);
      return true;
    });
    const txCalls = getCalls();
    assert.ok(txCalls.some((call: any) => call.tx_studentUpdateMany));
    assert.equal(txCalls.some((call: any) => call.tx_userUpdateMany), false);
    assert.equal(txCalls.some((call: any) => call.auditInsert), false);
  } finally {
    restore();
  }
});

test("deactivateStudent rejects INACTIVE students", async () => {
  await assertLifecycleTransitionRejected("DEACTIVATE", "INACTIVE");
});

test("deactivateStudent rejects other non-ACTIVE statuses", async () => {
  for (const status of ["SUSPENDED", "GRADUATED", "TRANSFERRED", "WITHDRAWN", "UNKNOWN"]) {
    await assertLifecycleTransitionRejected("DEACTIVATE", status);
  }
});

// ---------------------------------------------------------------------------
// Reactivation service tests
// ---------------------------------------------------------------------------

test("reactivateStudent sets Student status to ACTIVE and User isActive to true, without archive registry", async () => {
  const { restore, getCalls } = setMockPrisma({
    studentFindFirst: async () => ({
      id: STUDENT_ID,
      institutionId: INST,
      status: "INACTIVE",
      userId: USER_ID,
    }),
    platformSettingFindUnique: async () => null,
  });

  try {
    const { reactivateStudent: svcReactivateStudent } = await import("../lib/services/institution-admin.service");
    const result = await svcReactivateStudent(INST, STUDENT_ID, "actor-001");

    assert.equal(result.success, true);
    assert.equal(result.data.status, "ACTIVE");

    const txCalls = getCalls();
    const txStudentUpdate = txCalls.find((c: any) => c.tx_studentUpdateMany);
    assert.ok(txStudentUpdate, "tx.student.updateMany should be called");
    assert.equal(txStudentUpdate.tx_studentUpdateMany.data.status, "ACTIVE");
    assert.equal(txStudentUpdate.tx_studentUpdateMany.where.status, "INACTIVE");

    const txUserUpdate = txCalls.find((c: any) => c.tx_userUpdateMany);
    assert.ok(txUserUpdate, "tx.user.updateMany should be called");
    assert.equal(txUserUpdate.tx_userUpdateMany.data.isActive, true);
    assert.equal(txUserUpdate.tx_userUpdateMany.data.status, "ACTIVE");
    assert.equal(txUserUpdate.tx_userUpdateMany.where.institutionId, INST);
    assert.ok(txCalls.some((call: any) => call.auditInsert?.values.includes("STUDENT_REACTIVATED")), "Reactivation audit must be written");

    const upsertCall = txCalls.find((c: any) => c.platformSettingUpsert);
    assert.equal(upsertCall, undefined, "Reactivation must not create archive registry entry");
  } finally {
    restore();
  }
});

test("reactivateStudent reactivates a previously archived student and leaves historical registry data untouched", async () => {
  const oldArchiveRegistry = [{ id: STUDENT_ID, userId: USER_ID, mode: "ARCHIVE", archivedAt: "2025-01-02T00:00:00.000Z" }];
  const { restore, getCalls } = setMockPrisma({
    studentFindFirst: async () => ({
      id: STUDENT_ID,
      institutionId: INST,
      status: "INACTIVE",
      userId: USER_ID,
    }),
    platformSettingFindUnique: async () => ({ value: oldArchiveRegistry }),
  });

  try {
    const { reactivateStudent: svcReactivateStudent } = await import("../lib/services/institution-admin.service");
    const result = await svcReactivateStudent(INST, STUDENT_ID);
    assert.equal(result.data.status, "ACTIVE");
    assert.deepEqual(oldArchiveRegistry, [{ id: STUDENT_ID, userId: USER_ID, mode: "ARCHIVE", archivedAt: "2025-01-02T00:00:00.000Z" }]);
    assert.equal(getCalls().some((call: any) => call.platformSettingUpsert), false);
    assert.equal(getCalls().some((call: any) => call.platformSettingFindUnique || call.tx_platformSettingFindUnique), false);
    const txCalls = getCalls();
    const studentUpdate = txCalls.find((call: any) => call.tx_studentUpdateMany);
    const userUpdate = txCalls.find((call: any) => call.tx_userUpdateMany);
    assert.equal(studentUpdate.tx_studentUpdateMany.where.institutionId, INST);
    assert.equal(userUpdate.tx_userUpdateMany.where.institutionId, INST);
    assert.ok(txCalls.some((call: any) => call.auditInsert?.values.includes("STUDENT_REACTIVATED")));
  } finally {
    restore();
  }
});

test("reactivateStudent accepts legacy ARCHIVED status as INACTIVE", async () => {
  const { restore, getCalls } = setMockPrisma({
    studentFindFirst: async () => ({
      id: STUDENT_ID,
      institutionId: INST,
      status: "ARCHIVED",
      userId: USER_ID,
    }),
  });

  try {
    const { reactivateStudent: svcReactivateStudent } = await import("../lib/services/institution-admin.service");
    const result = await svcReactivateStudent(INST, STUDENT_ID);
    assert.equal(result.success, true);
    assert.equal(result.data.status, "ACTIVE");
    const studentUpdate = getCalls().find((call: any) => call.tx_studentUpdateMany);
    assert.equal(studentUpdate.tx_studentUpdateMany.data.status, "ACTIVE");
    assert.equal(studentUpdate.tx_studentUpdateMany.where.status, "ARCHIVED");
  } finally {
    restore();
  }
});

test("reactivateStudent returns 409 without user or audit writes when the conditional update loses a race", async () => {
  const { restore, getCalls } = setMockPrisma({
    studentFindFirst: async () => ({
      id: STUDENT_ID,
      institutionId: INST,
      status: "INACTIVE",
      userId: USER_ID,
    }),
    studentUpdateCount: 0,
  });

  try {
    const { reactivateStudent: svcReactivateStudent } = await import("../lib/services/institution-admin.service");
    await assert.rejects(svcReactivateStudent(INST, STUDENT_ID), (error: any) => {
      assert.equal(error.statusCode, 409);
      return true;
    });
    const txCalls = getCalls();
    assert.ok(txCalls.some((call: any) => call.tx_studentUpdateMany));
    assert.equal(txCalls.some((call: any) => call.tx_userUpdateMany), false);
    assert.equal(txCalls.some((call: any) => call.auditInsert), false);
  } finally {
    restore();
  }
});

test("getStudents includes previously archived records as INACTIVE without consulting the old registry", async () => {
  const archivedStudent = { id: STUDENT_ID, institutionId: INST, status: "INACTIVE", userId: USER_ID };
  const { restore, getCalls } = setMockPrisma({
    studentFindMany: async () => [archivedStudent],
  });

  try {
    const { getStudents } = await import("../lib/services/institution-admin.service");
    const students = await getStudents(INST, { status: "ALL" });
    assert.equal(students.length, 1);
    assert.equal(students[0].institutionId, INST);
    assert.equal(students[0].status, "INACTIVE");
    assert.equal("isArchived" in students[0], false);
    assert.equal(getCalls().some((call: any) => call.platformSettingUpsert), false);
  } finally {
    restore();
  }
});

test("reactivateStudent rejects ACTIVE students", async () => {
  await assertLifecycleTransitionRejected("REACTIVATE", "ACTIVE");
});

test("reactivateStudent rejects SUSPENDED students", async () => {
  await assertLifecycleTransitionRejected("REACTIVATE", "SUSPENDED");
});

test("reactivateStudent rejects GRADUATED students", async () => {
  await assertLifecycleTransitionRejected("REACTIVATE", "GRADUATED");
});

test("reactivateStudent rejects TRANSFERRED students", async () => {
  await assertLifecycleTransitionRejected("REACTIVATE", "TRANSFERRED");
});

test("reactivateStudent rejects WITHDRAWN students", async () => {
  await assertLifecycleTransitionRejected("REACTIVATE", "WITHDRAWN");
});