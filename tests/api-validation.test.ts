import assert from "node:assert/strict";
import { LoginSchema } from "../lib/validation/auth.schema";
import { PaymentOrderSchema } from "../lib/validation/payment.schema";

async function runTests() {
  console.log("Running API Input Validation (API-01) tests...\n");

  // -------------------------------------------------------------
  // LoginSchema Tests
  // -------------------------------------------------------------
  console.log("Test 1: LoginSchema - Valid password login");
  const validPassword = LoginSchema.safeParse({
    email: "admin@sst-erp.test",
    password: "CorrectPassword123!",
  });
  assert.equal(validPassword.success, true, "Valid password login should pass validation");
  if (validPassword.success) {
    assert.equal(validPassword.data.email, "admin@sst-erp.test");
    assert.equal(validPassword.data.loginType, "PASSWORD");
  }
  console.log("  PASSED: Valid password login accepted");

  console.log("Test 2: LoginSchema - Missing password rejected for PASSWORD login");
  const missingPassword = LoginSchema.safeParse({
    email: "admin@sst-erp.test",
  });
  assert.equal(missingPassword.success, false, "Missing password should fail");
  if (!missingPassword.success) {
    const issue = missingPassword.error.issues.find((i) => i.path.includes("password"));
    assert.ok(issue, "Error issue must point to 'password' field");
    assert.equal(issue?.message, "Password is required.");
  }
  console.log("  PASSED: Missing password rejected with structured issue");

  console.log("Test 3: LoginSchema - Missing email rejected for PASSWORD login");
  const missingEmail = LoginSchema.safeParse({
    password: "SomePassword123!",
  });
  assert.equal(missingEmail.success, false, "Missing email should fail");
  if (!missingEmail.success) {
    const issue = missingEmail.error.issues.find((i) => i.path.includes("email"));
    assert.ok(issue, "Error issue must point to 'email' field");
    assert.equal(issue?.message, "Email or identifier is required.");
  }
  console.log("  PASSED: Missing email rejected with structured issue");

  console.log("Test 4: LoginSchema - Valid Google login without password");
  const validGoogle = LoginSchema.safeParse({
    loginType: "GOOGLE",
    googleProof: "jwt.header.payload.signature",
  });
  assert.equal(validGoogle.success, true, "Google login with proof should pass without password/email");
  console.log("  PASSED: Google login accepted");

  console.log("Test 5: LoginSchema - Missing googleProof rejected for GOOGLE login");
  const missingGoogleProof = LoginSchema.safeParse({
    loginType: "GOOGLE",
  });
  assert.equal(missingGoogleProof.success, false, "Missing googleProof should fail");
  if (!missingGoogleProof.success) {
    const issue = missingGoogleProof.error.issues.find((i) => i.path.includes("googleProof"));
    assert.ok(issue, "Error issue must point to 'googleProof' field");
  }
  console.log("  PASSED: Missing googleProof rejected");

  console.log("Test 6: LoginSchema - Valid OTP login without password");
  const validOtp = LoginSchema.safeParse({
    loginType: "OTP",
    otpProof: "jwt.otp.payload.sig",
  });
  assert.equal(validOtp.success, true, "OTP login with proof should pass without password/email");
  console.log("  PASSED: OTP login accepted");

  console.log("Test 7: LoginSchema - Extra frontend properties passed through without errors");
  const extraFields = LoginSchema.safeParse({
    email: "student@sst-erp.test",
    password: "Password123!",
    clientDevice: "Mozilla/5.0 Windows",
    customPortalContext: "academics",
  });
  assert.equal(extraFields.success, true, "Extra frontend fields must be accepted via .passthrough()");
  if (extraFields.success) {
    assert.equal((extraFields.data as any).clientDevice, "Mozilla/5.0 Windows");
  }
  console.log("  PASSED: Extra properties preserved via .passthrough()");

  // -------------------------------------------------------------
  // PaymentOrderSchema Tests
  // -------------------------------------------------------------
  console.log("Test 8: PaymentOrderSchema - Valid numeric amount order");
  const validNumPayment = PaymentOrderSchema.safeParse({
    invoiceId: "inv_fee_1001",
    amount: 1500,
  });
  assert.equal(validNumPayment.success, true, "Valid numeric amount payment should pass");
  if (validNumPayment.success) {
    assert.equal(validNumPayment.data.amount, 1500);
    assert.equal(validNumPayment.data.currency, "INR");
  }
  console.log("  PASSED: Numeric amount order validated");

  console.log("Test 9: PaymentOrderSchema - Valid string amount transformed to number");
  const validStrPayment = PaymentOrderSchema.safeParse({
    invoiceId: "inv_fee_1002",
    amount: "2450.75",
    currency: "INR",
  });
  assert.equal(validStrPayment.success, true, "Valid string amount payment should pass");
  if (validStrPayment.success) {
    assert.equal(validStrPayment.data.amount, 2450.75);
  }
  console.log("  PASSED: String amount transformed to float");

  console.log("Test 10: PaymentOrderSchema - Missing invoiceId rejected");
  const missingInvoice = PaymentOrderSchema.safeParse({
    amount: 100,
  });
  assert.equal(missingInvoice.success, false, "Missing invoiceId should fail");
  if (!missingInvoice.success) {
    const issue = missingInvoice.error.issues.find((i) => i.path.includes("invoiceId"));
    assert.ok(issue, "Error issue must point to 'invoiceId' field");
  }
  console.log("  PASSED: Missing invoiceId rejected");

  console.log("Test 11: PaymentOrderSchema - Negative and invalid amounts rejected");
  const negativeAmount = PaymentOrderSchema.safeParse({
    invoiceId: "inv_123",
    amount: -50,
  });
  assert.equal(negativeAmount.success, false, "Negative amount should fail");

  const invalidFormatAmount = PaymentOrderSchema.safeParse({
    invoiceId: "inv_123",
    amount: "invalid-number-string",
  });
  assert.equal(invalidFormatAmount.success, false, "Invalid format amount should fail");
  console.log("  PASSED: Negative and invalid format amounts rejected");

  console.log("Test 12: PaymentOrderSchema - Extra fields passed through safely");
  const extraPaymentFields = PaymentOrderSchema.safeParse({
    invoiceId: "inv_123",
    amount: 500,
    studentId: "usr_student_1",
    gatewayMeta: "custom_token_123",
  });
  assert.equal(extraPaymentFields.success, true, "Extra fields should pass through");
  if (extraPaymentFields.success) {
    assert.equal((extraPaymentFields.data as any).gatewayMeta, "custom_token_123");
  }
  console.log("  PASSED: Payment extra fields passed through");

  console.log("\nAll API Input Validation (API-01) tests passed successfully!");
}

runTests().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
