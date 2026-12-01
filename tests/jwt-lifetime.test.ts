import assert from "node:assert/strict";
import { SignJWT } from "jose";
import {
  signToken,
  verifyToken,
  signPasswordResetToken,
  verifyPasswordResetToken,
  signPasswordSetupToken,
  verifyPasswordSetupToken,
  computePasswordSignature,
} from "../lib/auth/jwt";
import { getAuthJwtKey } from "../lib/auth/jwt-secret";
import { SessionUser } from "../types";

// Ensure JWT secret is set for tests
if (!process.env.JWT_SECRET) {
  process.env.JWT_SECRET = "production-grade-super-secret-key-32-chars-entropy-test-ok";
}

async function runTests() {
  console.log("Running JWT Lifetime & Session Management tests...\n");

  const mockSessionUser: SessionUser = {
    userId: "usr_test_12345",
    email: "student@sst-erp.test",
    fullName: "Test Student",
    name: "Test Student",
    role: "STUDENT",
    institutionId: "inst_test_12345",
    institutionName: "Test University",
  };

  // Test 1: Session token signature, duration (24h), and claims
  console.log("Test 1: signToken creates 24h token with issuedAt and expirationTime");
  const token = await signToken(mockSessionUser);
  assert.ok(typeof token === "string" && token.split(".").length === 3, "Token must be a valid 3-part JWT");

  const verified = await verifyToken(token);
  assert.ok(verified, "verifyToken must successfully decode valid token");
  assert.equal(verified?.userId, mockSessionUser.userId);
  assert.equal(verified?.email, mockSessionUser.email);
  assert.equal(verified?.role, mockSessionUser.role);

  // Check expiration duration (~24 hours = 86400 seconds)
  const exp = (verified as any).exp;
  const iat = (verified as any).iat;
  assert.ok(typeof exp === "number" && typeof iat === "number", "JWT must have iat and exp numeric claims");
  const lifetimeSec = exp - iat;
  assert.equal(lifetimeSec, 86400, "Session token must have a lifetime of 86400 seconds (24 hours)");
  console.log("  PASSED: 24h lifetime verified");

  // Test 2: Expired session token is strictly rejected
  console.log("Test 2: verifyToken returns null for expired token");
  const expiredToken = await new SignJWT({ ...mockSessionUser })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt(Math.floor(Date.now() / 1000) - 7200)
    .setExpirationTime(Math.floor(Date.now() / 1000) - 3600) // Expired 1 hour ago
    .sign(getAuthJwtKey());

  const expiredResult = await verifyToken(expiredToken);
  assert.equal(expiredResult, null, "Expired token must return null from verifyToken");
  console.log("  PASSED: Expired token rejected");

  // Test 3: Token purpose confusion prevention
  console.log("Test 3: verifyToken rejects tokens carrying special purpose claims");
  const purposeToken = await new SignJWT({ ...mockSessionUser, purpose: "password_reset" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("24h")
    .sign(getAuthJwtKey());

  const purposeResult = await verifyToken(purposeToken);
  assert.equal(purposeResult, null, "verifyToken must reject tokens with purpose claims");
  console.log("  PASSED: Purpose confusion prevented");

  // Test 4: Password reset token lifetime (15m) and verification
  console.log("Test 4: Password reset token has 15m lifetime and verifies correctly");
  const resetToken = await signPasswordResetToken({
    userId: "usr_reset_123",
    email: "user@example.com",
    institutionId: "inst_123",
    passwordHash: "$2a$10$hashedPasswordHere1234567890",
  });

  const verifiedReset = await verifyPasswordResetToken(resetToken);
  assert.ok(verifiedReset, "Password reset token must verify successfully");
  assert.equal(verifiedReset?.userId, "usr_reset_123");
  assert.equal(verifiedReset?.email, "user@example.com");
  assert.ok(verifiedReset?.sig, "Reset token must include password signature");

  // Expiration of reset token must be 15m (900 seconds)
  const resetLifetime = (verifiedReset as any).exp - Math.floor(Date.now() / 1000);
  assert.ok(resetLifetime > 800 && resetLifetime <= 900, "Reset token lifetime must be approx 15 minutes");

  // Session verifyToken must reject a reset token
  const resetAsSession = await verifyToken(resetToken);
  assert.equal(resetAsSession, null, "verifyToken must reject password_reset token");
  console.log("  PASSED: 15m reset token lifetime verified");

  // Test 5: Password setup token lifetime (24h) and verification
  console.log("Test 5: Password setup token has 24h lifetime");
  const setupToken = await signPasswordSetupToken({
    userId: "usr_setup_123",
    email: "newuser@example.com",
    institutionId: "inst_123",
    passwordHash: null,
  });

  const verifiedSetup = await verifyPasswordSetupToken(setupToken);
  assert.ok(verifiedSetup, "Password setup token must verify successfully");
  assert.equal(verifiedSetup?.userId, "usr_setup_123");
  assert.equal(verifiedSetup?.email, "newuser@example.com");

  const setupLifetime = (verifiedSetup as any).exp - Math.floor(Date.now() / 1000);
  assert.ok(setupLifetime > 86300 && setupLifetime <= 86400, "Setup token lifetime must be approx 24 hours");
  console.log("  PASSED: 24h setup token lifetime verified");

  // Test 6: Zero-migration session revocation via computePasswordSignature
  console.log("Test 6: Instant session revocation via password signature mismatch");
  const oldPasswordHash = "$2a$10$OldPasswordHashString123456789";
  const newPasswordHash = "$2a$10$NewPasswordHashString987654321";

  const oldSig = computePasswordSignature(oldPasswordHash);
  const newSig = computePasswordSignature(newPasswordHash);
  assert.notEqual(oldSig, newSig, "Different password hashes must yield distinct signatures");

  // User logs in and receives token with oldSig
  const sessionWithOldSig: SessionUser = {
    ...mockSessionUser,
    passwordSig: oldSig,
  };
  const activeSessionToken = await signToken(sessionWithOldSig);
  const verifiedActive = await verifyToken(activeSessionToken);
  assert.equal(verifiedActive?.passwordSig, oldSig);

  // If user changed password in database, verifiedActive.passwordSig !== newSig (instant invalidation)
  assert.notEqual(verifiedActive?.passwordSig, newSig, "Token's old passwordSig must not match new password hash signature");
  console.log("  PASSED: Session revocation logic verified");

  // Test 7: signToken embeds passwordSig and strips raw passwordHash
  console.log("Test 7: signToken securely computes passwordSig and strips raw passwordHash");
  const tokenWithRawHash = await signToken({
    ...mockSessionUser,
    passwordHash: "$2a$10$SampleBcryptHash1234567890",
  } as any);

  const decoded = await verifyToken(tokenWithRawHash);
  assert.ok(decoded?.passwordSig, "passwordSig must be automatically computed");
  assert.equal(decoded?.passwordSig, computePasswordSignature("$2a$10$SampleBcryptHash1234567890"));
  assert.equal((decoded as any)?.passwordHash, undefined, "Raw passwordHash must NEVER be embedded in JWT");
  console.log("  PASSED: Raw hash stripped and signature computed");

  console.log("\nAll JWT Lifetime & Session Management tests passed successfully!");
}

runTests().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
