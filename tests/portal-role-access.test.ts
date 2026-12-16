import assert from "node:assert/strict";
import { test } from "node:test";
import { isKnownPortalRole, portalRoleAllows } from "../lib/auth/portal-roles";
import { ForbiddenError } from "../lib/auth/errors";
import {
  getPortalRedirectTarget,
  verifyPortalPageAccessWithDeps,
  type PortalGuardUserRecord,
  type PortalPageGuardDeps,
} from "../lib/security/portal-page-guard-core";

test("Admin portal accepts institution and departmental roles but excludes Super Admin", () => {
  assert.equal(portalRoleAllows("ADMIN", "ADMIN"), true);
  assert.equal(portalRoleAllows("ADMIN", "INSTITUTION_ADMIN"), true);
  assert.equal(portalRoleAllows("ADMIN", "ADMISSIONS_OFFICER"), true);
  assert.equal(portalRoleAllows("ADMIN", "ACCOUNTANT"), true);
  assert.equal(portalRoleAllows("ADMIN", "SUPER_ADMIN"), false);
  assert.equal(portalRoleAllows("ADMIN", "STUDENT"), false);
});

test("student, teacher, and Super Admin portal roles stay isolated", () => {
  assert.equal(portalRoleAllows("STUDENT", "STUDENT"), true);
  assert.equal(portalRoleAllows("STUDENT", "TEACHER"), false);
  assert.equal(portalRoleAllows("TEACHER", "TEACHER"), true);
  assert.equal(portalRoleAllows("TEACHER", "SUPER_ADMIN"), false);
  assert.equal(portalRoleAllows("SUPER_ADMIN", "SUPER_ADMIN"), true);
  assert.equal(portalRoleAllows("SUPER_ADMIN", "ADMIN"), false);
});

test("unknown portal role values are rejected", () => {
  assert.equal(isKnownPortalRole("ROOT"), false);
  assert.equal(isKnownPortalRole("ADMIN"), true);
  assert.equal(isKnownPortalRole("INSTITUTION_ADMIN"), true);
  assert.equal(portalRoleAllows("unknown", "ADMIN"), false);
  assert.equal(portalRoleAllows("toString", "ADMIN"), false);
});

test("unauthenticated Student portal access preserves the Student login role", () => {
  assert.equal(getPortalRedirectTarget(null, "STUDENT"), "/login?role=student");
});

class RedirectSignal extends Error {
  url: string;
  constructor(url: string) {
    super(`NEXT_REDIRECT:${url}`);
    this.url = url;
  }
}

function makeDeps(overrides: Partial<PortalPageGuardDeps> = {}): PortalPageGuardDeps {
  const defaultUser: PortalGuardUserRecord = {
    id: "user-stu-1",
    email: "student@example.edu",
    fullName: "Test Student",
    role: "STUDENT",
    institutionId: "inst-1",
    isActive: true,
    status: "ACTIVE",
    passwordHash: "hash-1",
  };
  return {
    connection: async () => {},
    getSession: async () => ({
      userId: "user-stu-1",
      role: "STUDENT",
      fullName: "Test Student",
      email: "student@example.edu",
      passwordSig: "sig:hash-1",
    }),
    findUserById: async () => defaultUser,
    computePasswordSignature: (hash) => `sig:${hash}`,
    redirect: (url: string): never => {
      throw new RedirectSignal(url);
    },
    ...overrides,
  };
}

test("verifyPortalPageAccess allows a valid Student session", async () => {
  const auth = await verifyPortalPageAccessWithDeps("STUDENT", makeDeps());
  assert.deepEqual(auth, {
    userId: "user-stu-1",
    role: "STUDENT",
    institutionId: "inst-1",
    fullName: "Test Student",
    email: "student@example.edu",
    branding: null,
  });
});

test("Student portal resolves a missing user institution from the linked Student record", async () => {
  const auth = await verifyPortalPageAccessWithDeps(
    "STUDENT",
    makeDeps({
      findUserById: async () => ({
        id: "user-stu-1",
        email: "student@example.edu",
        fullName: "Test Student",
        role: "STUDENT",
        institutionId: null,
        isActive: true,
        status: "ACTIVE",
        passwordHash: "hash-1",
      }),
      findStudentInstitutionByUserId: async (userId) =>
        userId === "user-stu-1" ? "inst-linked" : null,
    })
  );

  assert.equal(auth?.institutionId, "inst-linked");
});

test("Student portal rejects an unlinked Student account without institution association", async () => {
  await assert.rejects(
    () =>
      verifyPortalPageAccessWithDeps(
        "STUDENT",
        makeDeps({
          findUserById: async () => ({
            id: "user-stu-1",
            email: "student@example.edu",
            fullName: "Test Student",
            role: "STUDENT",
            institutionId: null,
            isActive: true,
            status: "ACTIVE",
            passwordHash: "hash-1",
          }),
          findStudentInstitutionByUserId: async () => null,
        })
      ),
    (err: unknown) => err instanceof RedirectSignal && err.url === "/login?role=student"
  );
});

test("verifyPortalPageAccess allows a valid Parent session", async () => {
  const auth = await verifyPortalPageAccessWithDeps(
    "PARENT",
    makeDeps({
      getSession: async () => ({
        userId: "user-par-1",
        role: "PARENT",
        fullName: "Test Parent",
        email: "parent@example.edu",
        passwordSig: "sig:hash-p1",
      }),
      findUserById: async () => ({
        id: "user-par-1",
        email: "parent@example.edu",
        fullName: "Test Parent",
        role: "PARENT",
        institutionId: "inst-1",
        isActive: true,
        status: "ACTIVE",
        passwordHash: "hash-p1",
      }),
    })
  );
  assert.deepEqual(auth, {
    userId: "user-par-1",
    role: "PARENT",
    institutionId: "inst-1",
    fullName: "Test Parent",
    email: "parent@example.edu",
    branding: null,
  });
});

test("verifyPortalPageAccess redirects expired or invalid-signature sessions to login", async () => {
  await assert.rejects(
    () =>
      verifyPortalPageAccessWithDeps(
        "STUDENT",
        makeDeps({ getSession: async () => null })
      ),
    (err: unknown) => err instanceof RedirectSignal && err.url === "/login?role=student"
  );

  await assert.rejects(
    () =>
      verifyPortalPageAccessWithDeps(
        "STUDENT",
        makeDeps({
          getSession: async () => ({
            userId: "user-stu-1",
            role: "STUDENT",
            passwordSig: "stale-sig",
          }),
        })
      ),
    (err: unknown) => err instanceof RedirectSignal && err.url === "/login?role=student"
  );
});

test("verifyPortalPageAccess redirects inactive institution ForbiddenError safely", async () => {
  await assert.rejects(
    () =>
      verifyPortalPageAccessWithDeps(
        "STUDENT",
        makeDeps({
          getSession: async () => {
            throw new ForbiddenError("This institution is not currently operational.");
          },
        })
      ),
    (err: unknown) =>
      err instanceof RedirectSignal &&
      err.url === "/login?role=student&error=institution_inactive"
  );

  await assert.rejects(
    () =>
      verifyPortalPageAccessWithDeps(
        "PARENT",
        makeDeps({
          getSession: async () => {
            throw new ForbiddenError("This institution is not currently operational.");
          },
        })
      ),
    (err: unknown) =>
      err instanceof RedirectSignal && err.url === "/login?error=institution_inactive"
  );
});

test("verifyPortalPageAccess handles unexpected database/session failures without exposing internals", async () => {
  const originalConsoleError = console.error;
  console.error = () => {};
  try {
    await assert.rejects(
      () =>
        verifyPortalPageAccessWithDeps(
          "STUDENT",
          makeDeps({
            getSession: async () => {
              throw new Error("Connection terminated due to connection timeout");
            },
          })
        ),
      (err: unknown) =>
        err instanceof RedirectSignal &&
        err.url === "/login?role=student&error=session_unavailable"
    );

    await assert.rejects(
      () =>
        verifyPortalPageAccessWithDeps(
          "STUDENT",
          makeDeps({
            findUserById: async () => {
              throw new Error("EMAXCONNSESSION: too many clients");
            },
          })
        ),
      (err: unknown) =>
        err instanceof RedirectSignal &&
        err.url === "/login?role=student&error=session_unavailable"
    );
  } finally {
    console.error = originalConsoleError;
  }
});

test("verifyPortalPageAccess redirects unauthorized roles away from Student portal", async () => {
  await assert.rejects(
    () =>
      verifyPortalPageAccessWithDeps(
        "STUDENT",
        makeDeps({
          findUserById: async () => ({
            id: "user-teach-1",
            email: "teacher@example.edu",
            fullName: "Test Teacher",
            role: "TEACHER",
            institutionId: "inst-1",
            isActive: true,
            status: "ACTIVE",
            passwordHash: "hash-1",
          }),
        })
      ),
    (err: unknown) => err instanceof RedirectSignal && err.url === "/dashboard"
  );

  await assert.rejects(
    () =>
      verifyPortalPageAccessWithDeps(
        "STUDENT",
        makeDeps({
          findUserById: async () => ({
            id: "user-sa-1",
            email: "sa@example.edu",
            fullName: "Super Admin",
            role: "SUPER_ADMIN",
            institutionId: "inst-1",
            isActive: true,
            status: "ACTIVE",
            passwordHash: "hash-1",
          }),
        })
      ),
    (err: unknown) => err instanceof RedirectSignal && err.url === "/super-admin"
  );

  await assert.rejects(
    () =>
      verifyPortalPageAccessWithDeps(
        "STUDENT",
        makeDeps({
          findUserById: async () => ({
            id: "user-guest-1",
            email: "guest@example.edu",
            fullName: "Guest User",
            role: "GUEST",
            institutionId: "inst-1",
            isActive: true,
            status: "ACTIVE",
            passwordHash: "hash-1",
          }),
        })
      ),
    (err: unknown) => err instanceof RedirectSignal && err.url === "/login?error=forbidden"
  );
});
