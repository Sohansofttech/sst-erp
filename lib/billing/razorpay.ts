import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

const RAZORPAY_API = "https://api.razorpay.com/v1";

export type OrderOutcomeDiagnostic = {
  causeCode: string;
  causeName: string;
  recoveryAttempted: boolean;
  recoveryFound: boolean;
  recoveryCode?: string;
};

export class BillingIntegrationError extends Error {
  constructor(
    message: string,
    readonly statusCode: number,
    readonly code: string,
    readonly providerFailure?: {
      upstreamStatus: number;
      providerCode: string;
      providerDescription: string | null;
      elapsedMs: number;
    },
    readonly orderOutcome?: OrderOutcomeDiagnostic,
  ) {
    super(message);
    this.name = "BillingIntegrationError";
  }
}

export type ProviderOperationContext = {
  correlationId?: string;
  operation?: string;
  startedAt?: number;
};

function elapsedMs(startedAt?: number) {
  return startedAt === undefined ? null : Math.round((performance.now() - startedAt) * 100) / 100;
}

function sanitizeProviderCode(value: unknown): string {
  if (typeof value !== "string") return "UNKNOWN";
  const code = value.trim().toUpperCase();
  return /^[A-Z0-9_]{1,64}$/.test(code) ? code : "UNKNOWN";
}

function sanitizeProviderDescription(value: unknown, sensitiveValues: string[] = []): string | null {
  if (typeof value !== "string") return null;
  const withoutCredentials = sensitiveValues.reduce(
    (description, sensitiveValue) => sensitiveValue ? description.split(sensitiveValue).join("[redacted]") : description,
    value,
  );
  const sanitized = withoutCredentials
    .replace(/[\r\n\t]/g, " ")
    .replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, "[email]")
    .replace(/\brzp_(?:test|live)_[A-Za-z0-9]+/gi, "[key-id]")
    .replace(/\b[A-Za-z0-9_-]{24,}\b/g, "[token]")
    .replace(/\b\d{7,}\b/g, "[number]")
    .replace(/\s+/g, " ")
    .trim();
  return sanitized ? sanitized.slice(0, 180) : null;
}

type RazorpayCredentials = {
  keyId: string;
  keySecret: string;
};

export type SubscriptionRazorpayProvider = "RAZORPAY_TEST" | "RAZORPAY_LIVE";

function getCredentials(): RazorpayCredentials {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim();
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();

  if (!keyId || !keySecret) {
    throw new BillingIntegrationError(
      "Razorpay credentials are not configured.",
      503,
      "RAZORPAY_NOT_CONFIGURED",
    );
  }
  if (process.env.NODE_ENV === "production" && !keyId.startsWith("rzp_live_") && !keyId.startsWith("rzp_test_")) {
    throw new BillingIntegrationError(
      "Razorpay key ID format is invalid.",
      503,
      "RAZORPAY_KEY_FORMAT_INVALID",
    );
  }
  if (process.env.NODE_ENV !== "production" && !keyId.startsWith("rzp_test_")) {
    throw new BillingIntegrationError(
      "Subscription payments are restricted to Razorpay test mode.",
      503,
      "RAZORPAY_TEST_MODE_REQUIRED",
    );
  }

  return { keyId, keySecret };
}

export function getRazorpayPublicKeyId() {
  return getCredentials().keyId;
}

export function getRazorpayProvider(): SubscriptionRazorpayProvider {
  const { keyId } = getCredentials();
  if (keyId.startsWith("rzp_test_")) return "RAZORPAY_TEST";
  if (keyId.startsWith("rzp_live_")) return "RAZORPAY_LIVE";
  throw new BillingIntegrationError("Razorpay key ID format is invalid.", 503, "RAZORPAY_KEY_FORMAT_INVALID");
}

export function getSubscriptionRazorpayConfiguration(): {
  mode: "test" | "live";
  provider: SubscriptionRazorpayProvider;
  keyId: string;
} {
  const configuredMode = process.env.RAZORPAY_SUBSCRIPTION_MODE?.trim().toLowerCase() || "test";
  if (configuredMode !== "test" && configuredMode !== "live") {
    throw new BillingIntegrationError("Subscription payment mode must be test or live.", 503, "RAZORPAY_MODE_INVALID");
  }
  const appEnvironment = process.env.APP_ENV?.trim().toLowerCase();
  const vercelEnvironment = process.env.VERCEL_ENV?.trim().toLowerCase();
  if (configuredMode === "live" && (
    process.env.NODE_ENV !== "production" ||
    (appEnvironment && appEnvironment !== "production") ||
    (vercelEnvironment && vercelEnvironment !== "production") ||
    process.env.RAZORPAY_SUBSCRIPTION_LIVE_ENABLED !== "true"
  )) {
    throw new BillingIntegrationError("Live subscription payments require explicit production activation.", 503, "RAZORPAY_LIVE_NOT_ENABLED");
  }
  const keyId = getRazorpayPublicKeyId();
  const provider = getRazorpayProvider();
  if ((configuredMode === "test" && provider !== "RAZORPAY_TEST") ||
      (configuredMode === "live" && provider !== "RAZORPAY_LIVE")) {
    throw new BillingIntegrationError("Razorpay credentials do not match the configured subscription payment mode.", 503, "RAZORPAY_MODE_MISMATCH");
  }
  if (!process.env.RAZORPAY_WEBHOOK_SECRET?.trim()) {
    throw new BillingIntegrationError("Razorpay webhook verification is not configured.", 503, "RAZORPAY_WEBHOOK_NOT_CONFIGURED");
  }
  return { mode: configuredMode, provider, keyId };
}

function authorizationHeader(credentials: RazorpayCredentials) {
  return `Basic ${Buffer.from(`${credentials.keyId}:${credentials.keySecret}`).toString("base64")}`;
}

function safeEqualHex(expected: string, provided: string) {
  if (!/^[\da-f]{64}$/i.test(provided)) return false;
  const expectedBytes = Buffer.from(expected, "hex");
  const providedBytes = Buffer.from(provided, "hex");
  return expectedBytes.length === providedBytes.length && timingSafeEqual(expectedBytes, providedBytes);
}

async function providerJson<T>(
  response: Response,
  credentials: RazorpayCredentials,
  context: ProviderOperationContext = {},
): Promise<T> {
  const raw = await response.text();
  let payload: Record<string, unknown> = {};
  try {
    payload = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    if (response.ok) {
      throw new BillingIntegrationError("Razorpay returned an unreadable response.", 502, "RAZORPAY_BAD_RESPONSE");
    }
  }

  if (!response.ok) {
    const error = payload.error && typeof payload.error === "object"
      ? payload.error as Record<string, unknown>
      : {};
    const providerCode = sanitizeProviderCode(error.code);
    const providerDescription = sanitizeProviderDescription(error.description, [credentials.keyId, credentials.keySecret]);
    const keyIdPrefix = credentials.keyId.startsWith("rzp_live_") ? "rzp_live_" : "rzp_test_";
    console.error("[Razorpay] Provider request rejected", {
      correlationId: context.correlationId,
      operation: context.operation ?? "provider.request",
      status: response.status,
      category: response.status === 401 || response.status === 403 ? "CREDENTIAL_REJECTED" : "PROVIDER_ERROR",
      providerCode,
      providerDescription,
      elapsedMs: elapsedMs(context.startedAt),
      configuredMode: process.env.RAZORPAY_SUBSCRIPTION_MODE?.trim().toLowerCase() || "test",
      keyIdConfigured: true,
      keySecretConfigured: Boolean(credentials.keySecret),
      keyIdPrefix,
    });
    const credentialsRejected = response.status === 401 || response.status === 403;
    const message = credentialsRejected
      ? `Razorpay rejected the ${credentials.keyId.startsWith("rzp_live_") ? "live" : "test"} credentials. Confirm the configured key pair.`
      : response.status >= 500
        ? "Razorpay is temporarily unavailable. Try again shortly."
        : "Razorpay could not process this subscription payment.";
    throw new BillingIntegrationError(
      message,
      response.status >= 500 ? 503 : 502,
      credentialsRejected ? "RAZORPAY_CREDENTIALS_REJECTED" : "RAZORPAY_REQUEST_FAILED",
      {
        upstreamStatus: response.status,
        providerCode,
        providerDescription,
        elapsedMs: elapsedMs(context.startedAt) ?? 0,
      },
    );
  }

  return payload as T;
}

export async function createRazorpayOrder(input: {
  amount: number;
  currency: string;
  receipt: string;
  notes: Record<string, string>;
}, context: ProviderOperationContext = {}) {
  const credentials = getCredentials();
  const operationContext: ProviderOperationContext = {
    ...context,
    operation: context.operation ?? "razorpay.order.create",
    startedAt: context.startedAt ?? performance.now(),
  };
  let response: Response;
  try {
    response = await fetch(`${RAZORPAY_API}/orders`, {
      method: "POST",
      headers: {
        Authorization: authorizationHeader(credentials),
        "Content-Type": "application/json",
      },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(12_000),
      cache: "no-store",
    });
  } catch (error) {
    console.error("[Razorpay] Order request failed", {
      correlationId: operationContext.correlationId,
      operation: operationContext.operation,
      name: error instanceof Error ? error.name : "UnknownError",
      elapsedMs: elapsedMs(operationContext.startedAt),
    });
    throw new BillingIntegrationError("Razorpay could not be reached. Try again shortly.", 503, "RAZORPAY_UNAVAILABLE");
  }

  const order = await providerJson<{ id?: unknown; amount?: unknown; currency?: unknown; status?: unknown }>(response, credentials, operationContext);
  if (
    typeof order.id !== "string" ||
    !/^order_[A-Za-z0-9]+$/.test(order.id) ||
    Number(order.amount) !== input.amount ||
    order.currency !== input.currency
  ) {
    throw new BillingIntegrationError("Razorpay returned an invalid order response.", 502, "RAZORPAY_BAD_ORDER");
  }
  return { id: order.id, keyId: credentials.keyId };
}

export async function fetchRazorpayOrdersByReceipt(receipt: string, context: ProviderOperationContext = {}) {
  const credentials = getCredentials();
  const operationContext: ProviderOperationContext = {
    ...context,
    operation: context.operation ?? "razorpay.order.reconcile_by_receipt",
    startedAt: context.startedAt ?? performance.now(),
  };
  const url = new URL(`${RAZORPAY_API}/orders`);
  url.searchParams.set("receipt", receipt);
  url.searchParams.set("count", "100");

  let response: Response;
  try {
    response = await fetch(url, {
      headers: { Authorization: authorizationHeader(credentials) },
      signal: AbortSignal.timeout(12_000),
      cache: "no-store",
    });
  } catch (error) {
    console.error("[Razorpay] Order reconciliation lookup failed", {
      correlationId: operationContext.correlationId,
      operation: operationContext.operation,
      name: error instanceof Error ? error.name : "UnknownError",
      elapsedMs: elapsedMs(operationContext.startedAt),
    });
    throw new BillingIntegrationError("Razorpay could not be reached to reconcile this order.", 503, "RAZORPAY_UNAVAILABLE");
  }

  const result = await providerJson<{ items?: unknown }>(response, credentials, operationContext);
  if (!Array.isArray(result.items)) {
    throw new BillingIntegrationError("Razorpay returned an invalid order lookup response.", 502, "RAZORPAY_BAD_RESPONSE");
  }
  console.info("[Razorpay] Order reconciliation lookup completed", {
    correlationId: operationContext.correlationId,
    operation: operationContext.operation,
    upstreamStatus: response.status,
    resultCount: result.items.length,
    elapsedMs: elapsedMs(operationContext.startedAt),
  });
  return result.items as Array<{
    id?: unknown;
    receipt?: unknown;
    amount?: unknown;
    currency?: unknown;
    status?: unknown;
    notes?: unknown;
  }>;
}

export async function fetchRazorpayPayment(paymentId: string) {
  const credentials = getCredentials();
  let response: Response;
  try {
    response = await fetch(`${RAZORPAY_API}/payments/${encodeURIComponent(paymentId)}`, {
      headers: { Authorization: authorizationHeader(credentials) },
      signal: AbortSignal.timeout(12_000),
      cache: "no-store",
    });
  } catch (error) {
    console.error("[Razorpay] Payment lookup failed", {
      name: error instanceof Error ? error.name : "UnknownError",
    });
    throw new BillingIntegrationError("Razorpay could not be reached to verify the payment.", 503, "RAZORPAY_UNAVAILABLE");
  }

  return providerJson<{
    id?: unknown;
    order_id?: unknown;
    amount?: unknown;
    currency?: unknown;
    status?: unknown;
    captured?: unknown;
    method?: unknown;
    error_description?: unknown;
    notes?: unknown;
  }>(response, credentials);
}

export function verifyCheckoutSignature(orderId: string, paymentId: string, signature: string) {
  const { keySecret } = getCredentials();
  const expected = createHmac("sha256", keySecret).update(`${orderId}|${paymentId}`).digest("hex");
  return safeEqualHex(expected, signature);
}

export function verifyWebhookSignature(rawBody: string, signature: string | null) {
  getCredentials();
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim();
  if (!webhookSecret) {
    throw new BillingIntegrationError(
      "Razorpay webhook verification is not configured.",
      503,
      "RAZORPAY_WEBHOOK_NOT_CONFIGURED",
    );
  }
  if (!signature) return false;
  const expected = createHmac("sha256", webhookSecret).update(rawBody).digest("hex");
  return safeEqualHex(expected, signature);
}
