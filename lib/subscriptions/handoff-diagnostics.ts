import "server-only";
import { randomUUID } from "node:crypto";

export type HandoffFailure = {
  status: number;
  code: string;
  message: string;
  correlationId: string;
};

const SCHEMA_MESSAGE =
  "The billing handoff tables are missing from the database. Apply migration 20261207_subscription_billing_handoff_checkout_idempotency after review.";

function errorField(error: unknown, field: string): string {
  if (!error || typeof error !== "object") return "";
  const value = (error as Record<string, unknown>)[field];
  return typeof value === "string" ? value : "";
}

function isMissingRelation(error: unknown) {
  const code = errorField(error, "code");
  const message = errorField(error, "message");
  return (
    code === "P2021" ||
    code === "P2022" ||
    (code === "P2010" && /42P01|42703/.test(message)) ||
    /relation "?[\w."]*BillingHandoff"? does not exist|table `?[\w.]*BillingHandoff`? does not exist/i.test(message)
  );
}

export function newHandoffCorrelationId() {
  return randomUUID();
}

export function classifyHandoffError(
  stage: "issue" | "consume",
  error: unknown,
  correlationId: string,
): HandoffFailure {
  const detailed = process.env.NODE_ENV !== "production";
  const genericMessage = stage === "issue"
    ? "Could not securely open the Subscription Center."
    : "Could not complete the billing handoff.";

  if (isMissingRelation(error)) {
    return {
      status: 503,
      code: "HANDOFF_SCHEMA_MISSING",
      message: detailed ? SCHEMA_MESSAGE : genericMessage,
      correlationId,
    };
  }
  const prismaCode = errorField(error, "code");
  if (/^P10\d\d$/.test(prismaCode) || /ECONNREFUSED|ETIMEDOUT|Can't reach database/i.test(errorField(error, "message"))) {
    return {
      status: 503,
      code: "HANDOFF_DATABASE_UNAVAILABLE",
      message: detailed ? "The billing database could not be reached." : genericMessage,
      correlationId,
    };
  }
  return {
    status: 500,
    code: stage === "issue" ? "HANDOFF_ISSUE_FAILED" : "HANDOFF_CONSUME_FAILED",
    message: genericMessage,
    correlationId,
  };
}

// Only metadata is logged: never tokens, JWTs, cookies, or secrets.
export function logHandoff(
  level: "info" | "warn" | "error",
  stage: string,
  correlationId: string,
  details: Record<string, string | number | boolean | null | undefined> = {},
) {
  console[level]("[BillingHandoff]", { stage, correlationId, ...details });
}

export function describeError(error: unknown) {
  return {
    errorName: error instanceof Error ? error.name : "UnknownError",
    errorCode: errorField(error, "code") || undefined,
  };
}
