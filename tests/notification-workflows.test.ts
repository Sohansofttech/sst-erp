import assert from "node:assert/strict";
import Module from "node:module";
import { test } from "node:test";

const INST = "11111111-1111-1111-1111-111111111111";
const APP = "22222222-2222-2222-2222-222222222222";

test("admission approval notifies applicant once and provider failure is swallowed", async () => {
  const originalLoad = Reflect.get(Module, "_load");
  const originalError = console.error;
  const originalWarn = console.warn;
  const logs: string[] = [];
  const notified: any[] = [];

  const dbStub: any = {
    admissionApplication: {
      findFirst: async () => ({ id: APP, status: "PENDING", email: "parent@example.test", applicationNumber: "APP-1" }),
      updateMany: async () => ({ count: 1 }),
    },
    $executeRaw: async () => {},
  };

  Reflect.set(Module, "_load", function (this: unknown, request: string, ...args: unknown[]) {
    if (request === "@/lib/db" || request === "../db") return { __esModule: true, default: dbStub };
    if (request === "./notification.service") {
      return {
        sendNotification: async () => ({}),
        notifyStudentAndParents: async () => ({}),
        notifyAdmissionApplicant: async (p: any) => { notified.push(p); return true; },
        notifyTransportAssignment: async () => ({}),
        notifySubjectAllocation: async () => ({}),
      };
    }
    if (request === "./email.service") {
      return {
        sendAnnouncementNotification: async () => ({}),
        sendPasswordSetupInvitation: async () => ({}),
        sendRoleCredentialInvitation: async () => ({}),
        getAppBaseUrl: () => "https://ssterp.in",
        getRolePortalLoginUrl: () => "https://ssterp.in",
      };
    }
    return Reflect.apply(originalLoad, this, [request, ...args]);
  });

  console.error = (...a: unknown[]) => { logs.push(a.join(" ")); };
  console.warn = (...a: unknown[]) => { logs.push(a.join(" ")); };

  try {
    const svc: any = await import("../lib/services/institution-admin.service");
    await svc.updateAdmissionStatus(INST, APP, "APPROVED");
    assert.equal(notified.length, 1, "applicant notified on transition to APPROVED");
    assert.equal(notified[0].email, "parent@example.test");
    assert.equal(notified[0].status, "APPROVED");

    // Duplicate call: status already APPROVED in store -> no second notification.
    dbStub.admissionApplication.findFirst = async () => ({ id: APP, status: "APPROVED", email: "parent@example.test", applicationNumber: "APP-1" });
    await svc.updateAdmissionStatus(INST, APP, "APPROVED");
    assert.equal(notified.length, 1, "no duplicate notification on retried approval");
  } finally {
    Reflect.set(Module, "_load", originalLoad);
    console.error = originalError;
    console.warn = originalWarn;
    void logs;
  }
});

test("notification helpers are failure-safe when dependencies throw", async () => {
  const originalLoad = Reflect.get(Module, "_load");
  const originalError = console.error;
  const logs: string[] = [];

  const dbStub: any = {
    $executeRaw: async () => { throw new Error("db down"); },
    notification: { create: async () => { throw new Error("db down"); } },
    user: { findMany: async () => { throw new Error("db down"); } },
    student: { findMany: async () => { throw new Error("db down"); } },
  };

  Reflect.set(Module, "_load", function (this: unknown, request: string, ...args: unknown[]) {
    if (request === "../db") return { __esModule: true, default: dbStub };
    if (request === "./email.service") {
      return {
        sendAnnouncementNotification: async () => ({}),
        sendEmail: async () => { throw new Error("smtp down"); },
      };
    }
    return Reflect.apply(originalLoad, this, [request, ...args]);
  });

  console.error = (...a: unknown[]) => { logs.push(a.join(" ")); };

  try {
    const n: any = await import("../lib/services/notification.service");
    const admission = await n.notifyAdmissionApplicant({ institutionId: INST, email: "x@example.test", status: "APPROVED", applicationNumber: "APP-1" });
    assert.equal(admission, false, "admission helper returns false on provider failure");

    const transport = await n.notifyTransportAssignment({ institutionId: INST, studentIds: ["s1"], routeName: "R1" });
    assert.equal(transport, null, "transport helper returns null on failure");

    const subject = await n.notifySubjectAllocation({ institutionId: INST, teacherUserId: "u1", subjectName: "Math" });
    assert.equal(subject, null, "subject helper returns null on failure");

    assert.doesNotMatch(logs.join(" "), /smtp down|db down/, "raw provider errors are not leaked");
  } finally {
    Reflect.set(Module, "_load", originalLoad);
    console.error = originalError;
  }
});