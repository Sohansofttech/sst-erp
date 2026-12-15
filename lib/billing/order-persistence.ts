import { BillingIntegrationError } from "./razorpay";

type Order = { id: string; keyId: string };

// Retrying the local conditional write is safe; creating a second provider order is not.
export async function createAndPersistOrder(input: {
  invoiceNumber: string;
  create: () => Promise<Order>;
  persist: (orderId: string) => Promise<number>;
  lookup: () => Promise<string | null | undefined>;
  recover?: () => Promise<Order | null>;
  onOrderReceived: (orderId: string) => void;
}): Promise<Order> {
  let order: Order;
  try {
    order = await input.create();
  } catch (error) {
    // Preserve definitive provider rejections. Transport failures and upstream
    // 5xx responses remain uncertain because Razorpay may have accepted the order.
    if (error instanceof BillingIntegrationError && (
      ["RAZORPAY_NOT_CONFIGURED", "RAZORPAY_TEST_MODE_REQUIRED"].includes(error.code) ||
      (error.providerFailure !== undefined && error.providerFailure.upstreamStatus < 500)
    )) throw error;

    let recoveryError: unknown;
    if (input.recover) {
      try {
        const recoveredOrder = await input.recover();
        if (recoveredOrder) {
          input.onOrderReceived(recoveredOrder.id);
          return recoveredOrder;
        }
      } catch (cause) {
        recoveryError = cause;
      }
    }

    const causeCode = error instanceof BillingIntegrationError ? error.code : "UNCLASSIFIED_ERROR";
    const recoveryCode = recoveryError instanceof BillingIntegrationError
      ? recoveryError.code
      : recoveryError ? "RECOVERY_ERROR" : undefined;
    throw new BillingIntegrationError(
      `The order outcome is unknown. Do not retry checkout; contact support with invoice ${input.invoiceNumber}.`,
      503,
      "ORDER_OUTCOME_UNKNOWN",
      undefined,
      {
        causeCode,
        causeName: error instanceof Error ? error.name : "UnknownError",
        recoveryAttempted: Boolean(input.recover),
        recoveryFound: false,
        ...(recoveryCode ? { recoveryCode } : {}),
      },
    );
  }

  input.onOrderReceived(order.id);
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      if (await input.persist(order.id) === 1) return order;
    } catch {
      // The write may have committed even if its acknowledgement was lost.
    }
    try {
      const current = await input.lookup();
      if (current === order.id) return order;
      if (current !== null && current !== undefined) break;
    } catch {
      // Retry the same conditional write; never create another provider order here.
    }
  }
  throw new BillingIntegrationError(
    `The order could not be confirmed locally. Do not retry checkout; contact support with invoice ${input.invoiceNumber}.`,
    503,
    "ORDER_PERSISTENCE_UNCONFIRMED",
  );
}
