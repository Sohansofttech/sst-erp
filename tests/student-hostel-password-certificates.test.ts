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

test("Hostel allocation sends student notification and exposes actionUrl + dashboard hostelAllocation", () => {
  const svcSrc = fs.readFileSync(
    path.join(process.cwd(), "lib/services/institution-admin.service.ts"),
    "utf8"
  );
  assert.match(svcSrc, /title:\s*"Hostel Room Allocated"/);
  assert.match(svcSrc, /title:\s*"Hostel Room Updated"/);

  const dashApiSrc = fs.readFileSync(
    path.join(process.cwd(), "app/api/student/dashboard/route.ts"),
    "utf8"
  );
  assert.match(dashApiSrc, /db\.hostelAllocation\.findUnique/);
  assert.match(dashApiSrc, /hostelAllocation:/);

  const dashUiSrc = fs.readFileSync(
    path.join(process.cwd(), "components/dashboard/StudentParentDashboard.tsx"),
    "utf8"
  );
  assert.match(dashUiSrc, /Hostel Room Allocation/);
});

test("GET /api/shared/notifications maps Hostel notifications to /student/campus-services", async () => {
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
          id: "nr-1",
          isRead: false,
          notification: {
            title: "Hostel Room Allocated",
            message: "You have been allocated Kaveri Block A, Room A-201, Bed 1.",
            category: "SYSTEM",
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
    assert.equal(json.data[0].actionUrl, "/student/campus-services");
    assert.equal(json.data[0].actionLabel, "View Hostel Allocation");
  } finally {
    restore();
  }
});

test("POST /api/auth/change-password skips currentPassword only when mustChangePassword is true", async () => {
  let currentMustChange = true;
  let updatedHash = "";

  const restore = mockModules({
    "@/lib/db": {
      __esModule: true,
      default: {
        user: {
          findUnique: async () => ({
            id: "u-1",
            email: "student@example.com",
            fullName: "Test Student",
            passwordHash: "stored-hash",
            institutionId: "inst-1",
          }),
          update: async ({ data }: any) => {
            updatedHash = data.passwordHash;
            return { id: "u-1" };
          },
        },
        $executeRawUnsafe: async () => 1,
      },
    },
    "@/lib/auth/session": {
      requireAuth: async () => ({
        userId: "u-1",
        institutionId: "inst-1",
        email: "student@example.com",
        fullName: "Test Student",
        role: "STUDENT",
        mustChangePassword: currentMustChange,
      }),
      getAuthErrorStatus: () => null,
    },
    "@/lib/auth/jwt": {
      signToken: async () => "new-jwt",
      AUTH_COOKIE_NAME: "erp_token",
      computePasswordSignature: () => "sig-1",
    },
    "@/lib/auth/cookies": {
      getSecureCookieOptions: () => ({ httpOnly: true, path: "/" }),
    },
    "@/lib/auth/password-security": {
      validatePasswordStrength: () => ({ valid: true, errors: [] }),
      checkPwnedPassword: async () => ({ compromised: false }),
      hashPassword: async (pwd: string) => `hashed:${pwd}`,
      verifyPassword: async (pwd: string, hash: string) => pwd === "TempPass@123" && hash === "stored-hash",
    },
    "@/lib/security/password-policy": {
      getSecurityPasswordPolicy: async () => ({
        minLength: 8,
        requireUppercase: true,
        requireLowercase: true,
        requireNumbers: true,
        requireSpecialChars: true,
        preventPasswordReuseCount: 0,
        passwordExpiryDays: 0,
        maxFailedLoginAttempts: 5,
        lockoutDurationMinutes: 15,
        ipRateLimitMaxAttempts: 20,
      }),
      validatePasswordWithPolicy: () => ({ valid: true, errors: [] }),
      isPasswordReused: async () => false,
      recordPasswordHistoryHash: async () => {},
    },
    "@/lib/security/session-registry": {
      registerSecuritySession: async () => {},
      revokeAllAccountSessions: async () => {},
    },
    "@/lib/security/client-ip": { getClientIp: () => "127.0.0.1" },
  });

  try {
    const route = await import(`../app/api/auth/change-password/route?t=${Date.now()}`);

    // 1. When mustChangePassword is true, omitting currentPassword succeeds
    const resMandatory = await route.POST(
      new NextRequest("http://localhost/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          newPassword: "NewStrong@Password1",
          confirmPassword: "NewStrong@Password1",
        }),
      })
    );
    assert.equal(resMandatory.status, 200);
    assert.equal(updatedHash, "hashed:NewStrong@Password1");

    // 2. When mustChangePassword is true, reusing the same stored password still fails
    const resSame = await route.POST(
      new NextRequest("http://localhost/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          newPassword: "TempPass@123",
          confirmPassword: "TempPass@123",
        }),
      })
    );
    assert.equal(resSame.status, 400);

    // 3. When mustChangePassword is false, omitting currentPassword is rejected with 400
    currentMustChange = false;
    const resNormal = await route.POST(
      new NextRequest("http://localhost/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          newPassword: "NewStrong@Password2",
          confirmPassword: "NewStrong@Password2",
        }),
      })
    );
    assert.equal(resNormal.status, 400);
  } finally {
    restore();
  }
});

test("Student feedback page includes Certificates & Document Requests category and certificate options", () => {
  const feedbackSrc = fs.readFileSync(
    path.join(process.cwd(), "app/student/feedback/page.tsx"),
    "utf8"
  );
  assert.match(feedbackSrc, /value="CERTIFICATES"/);
  assert.match(feedbackSrc, /Certificates &amp; Document Requests/);
  assert.match(feedbackSrc, /Bonafide Certificate/);
  assert.match(feedbackSrc, /Transfer Certificate/);
  assert.match(feedbackSrc, /Study Certificate/);
  assert.match(feedbackSrc, /Other Institution-Approved Request/);
});
