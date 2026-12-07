import test from "node:test";
import assert from "node:assert/strict";
import {
  getClientSessionIdentity,
  getClientSessionIdentityFromResponse,
  type ClientSessionResponse,
} from "../lib/auth/client-session";
import {
  getPortalBrandingSnapshot,
  isPortalBrandingSnapshotForSession,
} from "../components/layout/PortalBrandingProvider";

const BASE_SESSION = {
  userId: "user-parthiv-1",
  email: "parthivdega@gmail.com",
  jti: "jti-123",
  iat: 1733540000,
  exp: 1733626400,
  institutionId: "inst-aarohan-1",
  role: "STUDENT",
};

test("getClientSessionIdentity normalizes missing, null, and empty permissions identically", () => {
  const missingId = getClientSessionIdentity({ ...BASE_SESSION });
  const nullId = getClientSessionIdentity({ ...BASE_SESSION, permissions: null });
  const emptyId = getClientSessionIdentity({ ...BASE_SESSION, permissions: [] });

  assert.ok(missingId);
  assert.equal(missingId, emptyId);
  assert.equal(nullId, emptyId);
});

test("getClientSessionIdentity sorts non-empty permissions and distinguishes different sets", () => {
  const first = getClientSessionIdentity({
    ...BASE_SESSION,
    role: "INSTITUTION_ADMIN",
    permissions: ["students.read", "fees.write", "attendance.read"],
  });
  const reordered = getClientSessionIdentity({
    ...BASE_SESSION,
    role: "INSTITUTION_ADMIN",
    permissions: ["attendance.read", "students.read", "fees.write"],
  });
  const different = getClientSessionIdentity({
    ...BASE_SESSION,
    role: "INSTITUTION_ADMIN",
    permissions: ["attendance.read", "students.read"],
  });

  assert.equal(first, reordered);
  assert.notEqual(first, different);
  assert.notEqual(first, getClientSessionIdentity({ ...BASE_SESSION, role: "INSTITUTION_ADMIN", permissions: [] }));
});

test("Student and Parent branding remains valid after /api/auth/me refresh with permissions: []", () => {
  for (const rawRole of ["STUDENT", "PARENT", "GUARDIAN"] as const) {
    const serverSessionIdentity = getClientSessionIdentity({
      userId: BASE_SESSION.userId,
      email: BASE_SESSION.email,
      jti: BASE_SESSION.jti,
      iat: BASE_SESSION.iat,
      exp: BASE_SESSION.exp,
      institutionId: BASE_SESSION.institutionId,
      role: rawRole,
    });

    const meResponse: ClientSessionResponse = {
      success: true,
      data: {
        session: {
          userId: BASE_SESSION.userId,
          email: BASE_SESSION.email,
          fullName: "Parthiv Dega",
          role: rawRole,
          institutionId: BASE_SESSION.institutionId,
          institutionName: "Aarohan Institute of Technology (TEST)",
          institutionCode: "AIT2026",
          jti: BASE_SESSION.jti,
          iat: BASE_SESSION.iat,
          exp: BASE_SESSION.exp,
          permissions: [],
        },
        branding: {
          institutionId: BASE_SESSION.institutionId,
          displayName: "Aarohan Institute of Technology (TEST)",
          code: "AIT2026",
          logoUrl: "https://example.com/logo.png",
          primaryColor: "#1E40AF",
          secondaryColor: "#0284C7",
        },
      },
    };

    assert.equal(getClientSessionIdentityFromResponse(meResponse), serverSessionIdentity);

    const refreshedBranding = getPortalBrandingSnapshot(meResponse);
    assert.ok(refreshedBranding, `Expected non-null branding for ${rawRole}`);
    assert.equal(refreshedBranding.institutionName, "Aarohan Institute of Technology (TEST)");
    assert.equal(refreshedBranding.fullName, "Parthiv Dega");
    assert.equal(
      isPortalBrandingSnapshotForSession(
        refreshedBranding,
        serverSessionIdentity,
        BASE_SESSION.institutionId
      ),
      true
    );
  }
});
