CREATE TABLE "BillingHandoff" (
    "id" UUID NOT NULL,
    "tokenHash" VARCHAR(64) NOT NULL,
    "userId" TEXT NOT NULL,
    "institutionId" TEXT NOT NULL,
    "passwordSignature" VARCHAR(64) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BillingHandoff_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "BillingHandoff_tokenHash_key"
    ON "BillingHandoff"("tokenHash");
CREATE INDEX "BillingHandoff_expiresAt_idx"
    ON "BillingHandoff"("expiresAt");
CREATE INDEX "BillingHandoff_user_inst_created_idx"
    ON "BillingHandoff"("userId", "institutionId", "createdAt");

CREATE UNIQUE INDEX "Invoice_id_institutionId_key"
    ON "Invoice"("id", "institutionId");

CREATE TABLE "SubscriptionCheckoutRequest" (
    "id" UUID NOT NULL,
    "institutionId" UUID NOT NULL,
    "requestedByUserId" TEXT NOT NULL,
    "idempotencyKeyHash" VARCHAR(64) NOT NULL,
    "requestHash" VARCHAR(64) NOT NULL,
    "intentHash" VARCHAR(64) NOT NULL,
    "status" VARCHAR(32) NOT NULL DEFAULT 'READY',
    "invoiceId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SubscriptionCheckoutRequest_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SubscriptionCheckoutRequest_status_check"
        CHECK ("status" IN (
            'READY', 'ORDER_CREATING', 'ORDER_CREATED',
            'OUTCOME_UNKNOWN', 'COMPLETED', 'FAILED'
        ))
);

CREATE UNIQUE INDEX "sc_checkout_inst_key"
    ON "SubscriptionCheckoutRequest"("institutionId", "idempotencyKeyHash");
CREATE UNIQUE INDEX "sc_checkout_invoice_inst_key"
    ON "SubscriptionCheckoutRequest"("invoiceId", "institutionId");
CREATE INDEX "sc_checkout_inst_status_created_idx"
    ON "SubscriptionCheckoutRequest"("institutionId", "status", "createdAt");
CREATE INDEX "sc_checkout_status_updated_idx"
    ON "SubscriptionCheckoutRequest"("status", "updatedAt");
CREATE UNIQUE INDEX "SubscriptionCheckoutRequest_active_intent_key"
    ON "SubscriptionCheckoutRequest"("institutionId", "intentHash")
    WHERE "status" IN ('READY', 'ORDER_CREATING', 'ORDER_CREATED', 'OUTCOME_UNKNOWN');

ALTER TABLE "SubscriptionCheckoutRequest"
    ADD CONSTRAINT "SubscriptionCheckoutRequest_invoiceId_institutionId_fkey"
    FOREIGN KEY ("invoiceId", "institutionId")
    REFERENCES "Invoice"("id", "institutionId")
    ON DELETE RESTRICT ON UPDATE CASCADE;
