import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getAuthJwtKey,
  validateJwtSecret,
  isWeakJwtSecret,
  calculateShannonEntropy,
  clearCachedJwtKey,
} from "../lib/auth/jwt-secret";

const env = process.env as Record<string, string | undefined>;

test("SEC-01: calculateShannonEntropy correctly calculates bit entropy", () => {
  assert.equal(calculateShannonEntropy(""), 0);
  assert.equal(calculateShannonEntropy("aaaa"), 0);

  // Equal distribution of 2 characters: 1 bit/char
  const binaryEntropy = calculateShannonEntropy("abababab");
  assert.equal(Math.round(binaryEntropy), 1);

  // High entropy random string should exceed 3.5 bits/char
  const randomStr = "K8x!mQ2#zL9$vP4*wR7@yT1&uN5^sB3%";
  assert.ok(calculateShannonEntropy(randomStr) > 3.5);
});

test("SEC-01: isWeakJwtSecret identifies missing, short, and weak secrets", () => {
  // 1. Missing
  assert.equal(isWeakJwtSecret(null).weak, true);
  assert.equal(isWeakJwtSecret("").weak, true);

  // 2. Short (< 32 chars)
  const shortCheck = isWeakJwtSecret("short_key_under_32_chars");
  assert.equal(shortCheck.weak, true);
  assert.ok(shortCheck.reason?.includes("at least 32 characters"));

  // 3. Known placeholder patterns
  const placeholderCheck = isWeakJwtSecret(
    "replace-with-a-unique-random-secret-of-at-least-32-characters"
  );
  assert.equal(placeholderCheck.weak, true);
  assert.ok(placeholderCheck.reason?.includes("insecure, predictable, or placeholder pattern"));

  const changeMeCheck = isWeakJwtSecret("change-me-in-production-long-secret-key-12345");
  assert.equal(changeMeCheck.weak, true);
  assert.ok(changeMeCheck.reason?.includes("placeholder pattern"));

  // 4. Low character diversity
  const repeatingCheck = isWeakJwtSecret("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
  assert.equal(repeatingCheck.weak, true);
  assert.ok(repeatingCheck.reason?.includes("character diversity"));

  // 5. Low Shannon entropy
  const lowEntropyCheck = isWeakJwtSecret("12341234123412341234123412341234");
  assert.equal(lowEntropyCheck.weak, true);

  // 6. Valid cryptographically random secret
  const validSecret = "9aX!kL2#mP8$vQ4*wR7@yT1&uN5^sB3%zC6(dE0)fG=";
  assert.equal(isWeakJwtSecret(validSecret).weak, false);
});

test("SEC-01: validateJwtSecret never leaks the secret in error messages", () => {
  const sensitiveSecret = "mysecret-123456789012345678901234567890";
  try {
    validateJwtSecret(sensitiveSecret);
    assert.fail("Expected validateJwtSecret to throw for weak secret");
  } catch (err: any) {
    assert.ok(err.message.includes("[JWT_SECRET_VALIDATION_ERROR]"));
    // Ensure the secret itself is not included in the error message
    assert.equal(
      err.message.includes(sensitiveSecret),
      false,
      "Error message must NEVER leak or print the actual secret"
    );
  }
});

test("SEC-01: getAuthJwtKey caches key and invalidates cleanly on secret change", () => {
  const originalSecret = env.JWT_SECRET;
  clearCachedJwtKey();

  try {
    const validSecretA = "mQ9#vL2$xP8*wR4@yT7&uN1^sB5%zC3(dE6)fG0!hJ=";
    const validSecretB = "kR7!nP3#wX8$zL1*vT5@yQ9&uB2^sC4%dE6(fG0)hJ=";

    env.JWT_SECRET = validSecretA;
    const key1 = getAuthJwtKey();
    const key2 = getAuthJwtKey();

    assert.equal(key1, key2, "Subsequent calls should return the cached Uint8Array reference");
    assert.equal(key1.length, new TextEncoder().encode(validSecretA).length);

    // Change secret
    env.JWT_SECRET = validSecretB;
    const key3 = getAuthJwtKey();
    assert.notEqual(key1, key3, "Key cache must update when JWT_SECRET changes");

    // Invalid secret throws
    env.JWT_SECRET = "too-short";
    assert.throws(
      () => getAuthJwtKey(),
      /JWT_SECRET_VALIDATION_ERROR/,
      "Must throw when JWT_SECRET is weak"
    );
  } finally {
    env.JWT_SECRET = originalSecret;
    clearCachedJwtKey();
  }
});
