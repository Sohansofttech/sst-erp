import assert from "node:assert/strict";
import { test } from "node:test";
import crypto from "crypto";
import { RazorpayAdapter } from "../lib/services/payments/razorpay.adapter";
import { verifyAndProcessPayment } from "../lib/services/payment.service";

const env = process.env as Record<string, string | undefined>;

test("SEC-03: RazorpayAdapter strictly rejects mock signatures in production under all configurations", () => {
  const originalEnv = env.NODE_ENV;
  const originalMockFlag = env.ENABLE_MOCK_PAYMENT_SIGNATURES;

  try {
    // Force production environment
    env.NODE_ENV = "production";
    env.ENABLE_MOCK_PAYMENT_SIGNATURES = "true";

    const orderId = "order_prod_12345";
    const paymentId = "pay_prod_67890";
    const secret = "live_merchant_secret_key_1234567890";

    // 1. Mock signatures MUST be rejected in production, even with ENABLE_MOCK_PAYMENT_SIGNATURES=true
    assert.equal(
      RazorpayAdapter.verifyPaymentSignature(orderId, paymentId, "sig_mock_auto_verified", secret),
      false,
      "sig_mock_auto_verified must be rejected in production"
    );
    assert.equal(
      RazorpayAdapter.verifyPaymentSignature(orderId, paymentId, "VALID_DEMO_SIG", secret),
      false,
      "VALID_DEMO_SIG must be rejected in production"
    );
    assert.equal(
      RazorpayAdapter.verifyPaymentSignature(orderId, paymentId, "sig_mock_custom_bypass", secret),
      false,
      "sig_mock_* must be rejected in production"
    );

    // 2. Legitimate cryptographic HMAC signatures MUST succeed in production
    const validSignature = crypto
      .createHmac("sha256", secret.trim())
      .update(`${orderId}|${paymentId}`)
      .digest("hex");

    assert.equal(
      RazorpayAdapter.verifyPaymentSignature(orderId, paymentId, validSignature, secret),
      true,
      "Valid cryptographic HMAC signature must be accepted in production"
    );

    // 3. Invalid or tampered signatures MUST be rejected
    const tamperedSignature = crypto
      .createHmac("sha256", "wrong_secret")
      .update(`${orderId}|${paymentId}`)
      .digest("hex");

    assert.equal(
      RazorpayAdapter.verifyPaymentSignature(orderId, paymentId, tamperedSignature, secret),
      false,
      "Tampered signature must be rejected in production"
    );

    // 4. Malformed or non-hex signatures must return false safely without throwing exceptions
    assert.equal(
      RazorpayAdapter.verifyPaymentSignature(orderId, paymentId, "not_even_hex_!!!", secret),
      false,
      "Malformed non-hex signature must return false safely"
    );
    assert.equal(
      RazorpayAdapter.verifyPaymentSignature(orderId, paymentId, "", secret),
      false,
      "Empty signature must return false safely"
    );
  } finally {
    env.NODE_ENV = originalEnv;
    env.ENABLE_MOCK_PAYMENT_SIGNATURES = originalMockFlag;
  }
});

test("SEC-03: RazorpayAdapter accepts mock signatures in non-production ONLY when explicitly enabled", () => {
  const originalEnv = env.NODE_ENV;
  const originalMockFlag = env.ENABLE_MOCK_PAYMENT_SIGNATURES;

  try {
    env.NODE_ENV = "test";
    const orderId = "order_test_123";
    const paymentId = "pay_test_456";
    const secret = "test_secret_key";

    // When flag is NOT enabled in non-production, mock signature must still be rejected
    delete env.ENABLE_MOCK_PAYMENT_SIGNATURES;
    assert.equal(
      RazorpayAdapter.verifyPaymentSignature(orderId, paymentId, "sig_mock_auto_verified", secret),
      false,
      "Mock signature must fail when ENABLE_MOCK_PAYMENT_SIGNATURES is not set"
    );

    // When explicitly enabled in non-production, mock signature is accepted
    env.ENABLE_MOCK_PAYMENT_SIGNATURES = "true";
    assert.equal(
      RazorpayAdapter.verifyPaymentSignature(orderId, paymentId, "sig_mock_auto_verified", secret),
      true,
      "Mock signature accepted in non-production when flag is true"
    );
    assert.equal(
      RazorpayAdapter.verifyPaymentSignature(orderId, paymentId, "VALID_DEMO_SIG", secret),
      true,
      "VALID_DEMO_SIG accepted in non-production when flag is true"
    );
  } finally {
    env.NODE_ENV = originalEnv;
    env.ENABLE_MOCK_PAYMENT_SIGNATURES = originalMockFlag;
  }
});

test("SEC-03: RazorpayAdapter.createOrder blocks mock order creation in production", async () => {
  const originalEnv = env.NODE_ENV;
  const originalMockFlag = env.ENABLE_MOCK_PAYMENT_SIGNATURES;
  const originalFetch = globalThis.fetch;

  try {
    env.NODE_ENV = "production";
    env.ENABLE_MOCK_PAYMENT_SIGNATURES = "true";

    let liveFetchAttempted = false;
    globalThis.fetch = (async () => {
      liveFetchAttempted = true;
      return new Response(
        JSON.stringify({ error: { description: "Simulated Razorpay live auth failure" } }),
        { status: 401 }
      );
    }) as typeof fetch;

    await assert.rejects(
      async () => {
        await RazorpayAdapter.createOrder("rzp_test_mock123", "mock_secret", {
          amount: 500,
          receipt: "REC-TEST",
        });
      },
      /Razorpay order creation failed/,
      "In production, mock order fallback must not bypass live Razorpay order creation"
    );

    assert.equal(liveFetchAttempted, true, "Must have called live API rather than returning mock order");
  } finally {
    env.NODE_ENV = originalEnv;
    env.ENABLE_MOCK_PAYMENT_SIGNATURES = originalMockFlag;
    globalThis.fetch = originalFetch;
  }
});

test("SEC-03: verifyAndProcessPayment throws immediate error on mock signature in production", async () => {
  const originalEnv = env.NODE_ENV;
  const originalMockFlag = env.ENABLE_MOCK_PAYMENT_SIGNATURES;

  try {
    env.NODE_ENV = "production";
    env.ENABLE_MOCK_PAYMENT_SIGNATURES = "true";

    await assert.rejects(
      async () => {
        await verifyAndProcessPayment({
          institutionId: "00000000-0000-0000-0000-000000000001",
          studentId: "00000000-0000-0000-0000-000000000002",
          invoiceId: "00000000-0000-0000-0000-000000000003",
          amount: 1000,
          paymentMethod: "UPI",
          gatewayOrderId: "order_mock_1",
          gatewayTransactionId: "pay_mock_1",
          gatewaySignature: "sig_mock_auto_verified",
        });
      },
      (err: any) => {
        return err.message.includes("Mock payment signatures are strictly forbidden in production");
      }
    );
  } finally {
    env.NODE_ENV = originalEnv;
    env.ENABLE_MOCK_PAYMENT_SIGNATURES = originalMockFlag;
  }
});
