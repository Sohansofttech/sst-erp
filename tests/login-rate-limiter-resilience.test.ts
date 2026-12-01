import assert from "node:assert/strict";
import { test } from "node:test";
import db from "../lib/db";
import {
  checkLoginRateLimit,
  recordFailedLogin,
  recordSuccessfulLogin,
  _resetAllRateLimitsForTesting,
} from "../lib/security/login-rate-limiter";

test("SEC-05: In-memory fallback throttles repeated failed attempts per account", async () => {
  _resetAllRateLimitsForTesting();
  const testAccount = "brute_force_target@example.com";
  const testIp = "192.168.1.100";

  // Initial check should be allowed
  const initial = await checkLoginRateLimit({ identifier: testAccount, ip: testIp });
  assert.equal(initial.allowed, true);

  // Record 5 failed logins (threshold is 5)
  for (let i = 0; i < 5; i++) {
    await recordFailedLogin({ identifier: testAccount, ip: testIp });
  }

  // 6th attempt should be blocked
  const throttled = await checkLoginRateLimit({ identifier: testAccount, ip: testIp });
  assert.equal(throttled.allowed, false);
  assert.equal(throttled.reason, "ACCOUNT");
  assert.ok(typeof throttled.retryAfterSeconds === "number" && throttled.retryAfterSeconds > 0);

  // After successful login record, account is unblocked
  await recordSuccessfulLogin({ identifier: testAccount });
  const recovered = await checkLoginRateLimit({ identifier: testAccount, ip: testIp });
  assert.equal(recovered.allowed, true);
  _resetAllRateLimitsForTesting();
});

test("SEC-05: Graceful degradation during DB outage permits normal logins while preventing brute-force", async () => {
  _resetAllRateLimitsForTesting();
  const originalFindMany = db.loginRateLimit.findMany;
  const originalExecuteRaw = db.$executeRaw;

  try {
    // Simulate database outage / connection pool exhaustion
    (db.loginRateLimit as any).findMany = async () => {
      throw new Error("Connection pool timeout: pool is exhausted");
    };
    (db as any).$executeRaw = async () => {
      throw new Error("Connection pool timeout: pool is exhausted");
    };

    const legitimateUser = "legitimate_user@example.com";
    const attacker = "attacker@example.com";
    const ip = "10.0.0.50";

    // 1. Single legitimate user should NOT be blocked with 503 during DB outage
    const checkLegit = await checkLoginRateLimit({ identifier: legitimateUser, ip });
    assert.equal(
      checkLegit.allowed,
      true,
      "Single legitimate request must proceed gracefully when DB is down"
    );

    // 2. Attacker attempts 5 brute-force attempts during DB outage
    for (let i = 0; i < 5; i++) {
      await recordFailedLogin({ identifier: attacker, ip });
    }

    // 3. In-memory protection must catch and block the attacker despite the DB outage
    const checkAttacker = await checkLoginRateLimit({ identifier: attacker, ip });
    assert.equal(
      checkAttacker.allowed,
      false,
      "Local memory bucket must block attacker even during complete DB outage"
    );
    assert.equal(checkAttacker.reason, "ACCOUNT");

    // 4. Explicit fail-closed flag still functions if caller specifically requests it
    const explicitFailClosed = await checkLoginRateLimit({
      identifier: legitimateUser,
      ip,
      failClosedOnDbError: true,
    });
    assert.equal(explicitFailClosed.allowed, false);
    assert.equal(explicitFailClosed.reason, "DATABASE_UNAVAILABLE");
  } finally {
    (db.loginRateLimit as any).findMany = originalFindMany;
    (db as any).$executeRaw = originalExecuteRaw;
    _resetAllRateLimitsForTesting();
  }
});

test("SEC-05: IP-level rate limiting blocks aggressive attempts across identifiers", async () => {
  _resetAllRateLimitsForTesting();
  const testIp = "203.0.113.199";

  // Simulate 20 failed attempts from same IP using distinct usernames (IP threshold is 20)
  for (let i = 0; i < 20; i++) {
    await recordFailedLogin({ identifier: `user_${i}@example.com`, ip: testIp });
  }

  // Next attempt from that IP should be blocked by IP rule
  const ipBlocked = await checkLoginRateLimit({ identifier: "fresh_user@example.com", ip: testIp });
  assert.equal(ipBlocked.allowed, false);
  assert.equal(ipBlocked.reason, "IP");
  assert.ok(typeof ipBlocked.retryAfterSeconds === "number" && ipBlocked.retryAfterSeconds > 0);
  _resetAllRateLimitsForTesting();
});
