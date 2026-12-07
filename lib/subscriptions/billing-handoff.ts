import "server-only";
import { createHash, randomBytes } from "node:crypto";

export const BILLING_HANDOFF_TTL_MS = 2 * 60 * 1000;

const HANDOFF_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function createBillingHandoff(now = new Date()) {
  const token = randomBytes(32).toString("base64url");
  return {
    token,
    tokenHash: createHash("sha256").update(token).digest("hex"),
    expiresAt: new Date(now.getTime() + BILLING_HANDOFF_TTL_MS),
  };
}

export function hashBillingHandoffToken(token: string) {
  if (!HANDOFF_TOKEN_PATTERN.test(token)) return null;
  return createHash("sha256").update(token).digest("hex");
}
