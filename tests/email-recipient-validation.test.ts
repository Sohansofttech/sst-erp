import assert from "node:assert/strict";
import { test } from "node:test";
import { sendEmail } from "../lib/services/email.service";

test("transactional mailer rejects missing and malformed recipients before provider dispatch", async () => {
  const missing = await sendEmail({ to: "  ", subject: "Test", html: "<p>Test</p>" });
  assert.equal(missing.success, false);
  assert.equal(missing.code, "NO_RECIPIENTS");

  const malformed = await sendEmail({ to: "not-an-email", subject: "Test", html: "<p>Test</p>" });
  assert.equal(malformed.success, false);
  assert.equal(malformed.code, "INVALID_RECIPIENT");

  const malformedCopy = await sendEmail({ to: "admin@example.test", cc: "bad address", subject: "Test", html: "<p>Test</p>" });
  assert.equal(malformedCopy.success, false);
  assert.equal(malformedCopy.code, "INVALID_RECIPIENT");
});
