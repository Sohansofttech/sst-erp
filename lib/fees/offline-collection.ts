export type OfflinePaymentChannel =
  | "CASH"
  | "CARD"
  | "UPI"
  | "CHEQUE"
  | "BANK_TRANSFER";

export interface UpiPaymentUriInput {
  upiId: string;
  displayName: string;
  amount: number;
  invoiceNumber: string;
  paymentRef: string;
}

export interface OfflinePaymentValidationInput {
  paymentMethod: string;
  amount: number;
  outstandingAmount: number;
  transactionRef?: string | null;
  confirmed?: boolean;
  idempotencyKey?: string | null;
  remarks?: string | null;
  terminalId?: string | null;
  cardNetwork?: string | null;
  authCode?: string | null;
}

const VPA_REGEX = /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9.-]{2,64}$/;
const PAN_LIKE_DIGITS_REGEX = /\b(?:\d[ -]?){13,19}\b/;
const CVV_KEYWORD_REGEX = /\b(?:cvv|cvc|pin)\s*[:=#-]?\s*\d{3,6}\b/i;

export function isValidUpiVpa(vpa: unknown): vpa is string {
  return typeof vpa === "string" && VPA_REGEX.test(vpa.trim());
}

/**
 * Builds a standard INR UPI payment URI for invoice-specific QR codes.
 * Generating a QR URI never confirms payment; cashier verification is always required.
 */
export function buildUpiPaymentUri(input: UpiPaymentUriInput): string {
  const pa = input.upiId?.trim();
  if (!isValidUpiVpa(pa)) {
    throw new Error("Institution UPI VPA is missing or invalid.");
  }

  const pn = (input.displayName || "Institution Fee Counter").trim().slice(0, 80);
  const amountNum = Number(input.amount);
  if (!Number.isFinite(amountNum) || amountNum <= 0) {
    throw new Error("UPI QR amount must be greater than zero.");
  }

  const tr = (input.paymentRef || "").trim();
  if (!tr) {
    throw new Error("Unique payment reference is required for UPI QR.");
  }

  const invoiceRef = (input.invoiceNumber || "FEE").trim().slice(0, 40);
  const params = new URLSearchParams({
    pa,
    pn,
    am: amountNum.toFixed(2),
    cu: "INR",
    tn: `Fee ${invoiceRef} (${tr})`.slice(0, 80),
    tr,
  });

  return `upi://pay?${params.toString()}`;
}

export function resolveOfflineChannel(paymentMethod: string): OfflinePaymentChannel | null {
  const norm = (paymentMethod || "").trim().toUpperCase();
  if (norm === "CASH") return "CASH";
  if (norm === "UPI") return "UPI";
  if (
    norm === "CARD" ||
    norm === "CARD_POS" ||
    norm === "CREDIT_CARD" ||
    norm === "DEBIT_CARD" ||
    norm === "POS"
  ) {
    return "CARD";
  }
  if (norm === "CHEQUE" || norm === "DD" || norm === "DEMAND_DRAFT") {
    return "CHEQUE";
  }
  if (
    norm === "BANK_TRANSFER" ||
    norm === "NET_BANKING" ||
    norm === "NETBANKING" ||
    norm === "NEFT" ||
    norm === "RTGS" ||
    norm === "IMPS"
  ) {
    return "BANK_TRANSFER";
  }
  return null;
}

function containsSensitiveCardData(value?: string | null): boolean {
  if (!value) return false;
  return PAN_LIKE_DIGITS_REGEX.test(value) || CVV_KEYWORD_REGEX.test(value);
}

/**
 * Server-side validation for offline fee collection (Cash, Physical Card POS, Dynamic UPI QR).
 * Blocks overpayment, unconfirmed POS/UPI submissions, placeholder refs, and sensitive card data.
 */
export function validateOfflinePaymentInput(input: OfflinePaymentValidationInput): {
  channel: OfflinePaymentChannel | null;
  normalizedMethod: string;
  transactionRef: string;
} {
  const amount = Number(input.amount);
  const amountPaise = Math.round(amount * 100);
  if (!Number.isFinite(amount) || amountPaise <= 0) {
    throw new Error("Payment amount must be greater than zero.");
  }

  const outstanding = Number(input.outstandingAmount);
  const outstandingPaise = Math.round(outstanding * 100);
  if (!Number.isFinite(outstanding) || outstandingPaise <= 0) {
    throw new Error("This invoice has no remaining outstanding balance.");
  }

  if (amountPaise > outstandingPaise) {
    throw new Error(
      `Payment amount (₹${amount}) exceeds outstanding balance (₹${outstanding}).`
    );
  }

  const isAutoCashIdempotencyRef = Boolean(
    input.idempotencyKey && input.transactionRef === `CASH-${input.idempotencyKey}`
  );
  if (
    (!isAutoCashIdempotencyRef && containsSensitiveCardData(input.transactionRef)) ||
    containsSensitiveCardData(input.remarks) ||
    containsSensitiveCardData(input.terminalId) ||
    containsSensitiveCardData(input.authCode)
  ) {
    throw new Error(
      "Sensitive card numbers, CVV, or PIN data must never be entered or stored."
    );
  }

  const normalizedMethod = (input.paymentMethod || "").trim().toUpperCase();
  if (!normalizedMethod) {
    throw new Error("Payment method is required.");
  }

  const channel = resolveOfflineChannel(normalizedMethod);
  const rawRef = (input.transactionRef || "").trim();

  if (channel === "CARD") {
    if (input.confirmed === false) {
      throw new Error("Physical Card POS payment must be explicitly confirmed after POS approval.");
    }
    if (!rawRef || rawRef.startsWith("OFFLINE-PAY-")) {
      throw new Error("POS transaction reference is required for Card POS payments.");
    }
    return {
      channel,
      normalizedMethod: "CARD_POS",
      transactionRef: rawRef,
    };
  }

  if (channel === "UPI") {
    if (input.confirmed === false) {
      throw new Error("UPI payment must be verified and confirmed by the cashier before posting.");
    }
    if (!rawRef || rawRef.startsWith("OFFLINE-PAY-")) {
      throw new Error("Verified UTR / UPI transaction reference is required for UPI payments.");
    }
    return {
      channel,
      normalizedMethod: "UPI",
      transactionRef: rawRef,
    };
  }

  if (channel === "CHEQUE") {
    if (!rawRef || rawRef.startsWith("OFFLINE-PAY-")) {
      throw new Error("A cheque / demand draft number is required.");
    }
    return {
      channel,
      normalizedMethod: "CHEQUE",
      transactionRef: rawRef,
    };
  }

  if (channel === "BANK_TRANSFER") {
    if (!rawRef || rawRef.startsWith("OFFLINE-PAY-")) {
      throw new Error("A bank transfer reference is required.");
    }
    return {
      channel,
      normalizedMethod: "BANK_TRANSFER",
      transactionRef: rawRef,
    };
  }

  if (channel === "CASH") {
    if (input.confirmed === false) {
      throw new Error("Cash receipt confirmation is required.");
    }
  }

  return {
    channel,
    normalizedMethod,
    transactionRef: rawRef,
  };
}
