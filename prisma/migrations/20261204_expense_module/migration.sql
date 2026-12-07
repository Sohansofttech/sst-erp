-- CreateEnum
CREATE TYPE "ExpenseStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "ExpensePaymentStatus" AS ENUM ('UNPAID', 'PAID');

-- CreateEnum
CREATE TYPE "ExpensePaymentMode" AS ENUM ('CASH', 'UPI', 'CARD', 'NET_BANKING', 'CHEQUE', 'UNKNOWN');

-- CreateTable
CREATE TABLE "expense_categories" (
    "id" UUID NOT NULL,
    "institutionId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "expense_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expense_vendors" (
    "id" UUID NOT NULL,
    "institutionId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "contactPerson" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "expense_vendors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expenses" (
    "id" UUID NOT NULL,
    "institutionId" UUID NOT NULL,
    "categoryId" UUID,
    "vendorId" UUID,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "amount" DECIMAL(12,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "expenseDate" TIMESTAMP(3) NOT NULL,
    "paymentMode" "ExpensePaymentMode" NOT NULL DEFAULT 'UNKNOWN',
    "status" "ExpenseStatus" NOT NULL DEFAULT 'PENDING',
    "paymentStatus" "ExpensePaymentStatus" NOT NULL DEFAULT 'UNPAID',
    "referenceNumber" TEXT,
    "attachmentUrl" TEXT,
    "notes" TEXT,
    "isArchived" BOOLEAN NOT NULL DEFAULT false,
    "createdBy" UUID,
    "approvedBy" UUID,
    "approvedAt" TIMESTAMP(3),
    "paidBy" UUID,
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "expenses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "expense_categories_institutionId_isActive_idx" ON "expense_categories"("institutionId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "expense_categories_institutionId_code_key" ON "expense_categories"("institutionId", "code");

-- CreateIndex
CREATE INDEX "expense_vendors_institutionId_isActive_idx" ON "expense_vendors"("institutionId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "expense_vendors_institutionId_name_key" ON "expense_vendors"("institutionId", "name");

-- CreateIndex
CREATE INDEX "expenses_institutionId_expenseDate_idx" ON "expenses"("institutionId", "expenseDate");

-- CreateIndex
CREATE INDEX "expenses_institutionId_status_idx" ON "expenses"("institutionId", "status");

-- CreateIndex
CREATE INDEX "expenses_institutionId_paymentStatus_idx" ON "expenses"("institutionId", "paymentStatus");

-- CreateIndex
CREATE INDEX "expenses_institutionId_isArchived_idx" ON "expenses"("institutionId", "isArchived");

-- AddForeignKey
ALTER TABLE "expense_categories" ADD CONSTRAINT "expense_categories_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_vendors" ADD CONSTRAINT "expense_vendors_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "expense_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "expense_vendors"("id") ON DELETE SET NULL ON UPDATE CASCADE;

