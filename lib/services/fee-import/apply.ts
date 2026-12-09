import crypto from "node:crypto";
import type { ApplyResult, ImportPlan, SheetImportConfig } from "./types";
import { deriveImportKeys } from "./keys";

export interface AcademicContext {
  academicYearId?: string | null;
  divisionId?: string | null;
  courseId?: string | null;
  classId?: string | null;
  sectionId?: string | null;
}

export interface ApplyParams {
  institutionId: string;
  actorUserId: string;
  config: SheetImportConfig;
  plan: ImportPlan;
  academicContext?: AcademicContext;
  mode?: "INVOICE_ONLY" | "INVOICE_WITH_PAYMENTS";
}

function parseDate(value: string | undefined | null): Date | null {
  if (!value) return null;
  const d = new Date(value);
  return isNaN(d.getTime()) ? null : d;
}

/**
 * Applies a validated import plan inside a single institution-scoped transaction.
 *
 * Historical import rules enforced here:
 * - Never initiates a live gateway transaction (no Razorpay / settleCapturedFeePayment call).
 * - FeePayment.status = SUCCESS, backendVerified = true, gatewaySignature = "HISTORICAL_IMPORT".
 * - transactionRef is a deterministic synthetic value, globally unique, giving safe retries.
 * - FeeReceipt.receiptNumber preserves the original workbook receipt number (unique per institution).
 * - Existing invoice/payment/receipt keys are skipped (idempotent), never duplicated.
 */
export async function applyFeeImport(client: any, params: ApplyParams): Promise<ApplyResult> {
  const { institutionId, actorUserId, config, plan, academicContext, mode = "INVOICE_WITH_PAYMENTS" } = params;
  const result: ApplyResult = {
    created: 0,
    skipped: plan.skip,
    rejected: plan.reject,
    studentIds: [],
    invoiceIds: [],
    paymentIds: [],
    receiptIds: [],
  };

  const eligible = plan.rows.filter((r) => r.action === "CREATE");
  if (eligible.length === 0) return result;

  await client.$transaction(
    async (tx: any) => {
      for (const row of eligible) {
        const studentId = row.matchedStudentId;
        if (!studentId) {
          result.rejected++;
          continue;
        }

const keys = deriveImportKeys(row.data, institutionId);
        const { invoiceNumber, transactionRef, receiptNumber } = keys;

        const existingReceipt = await tx.feeReceipt.findFirst({
          where: { institutionId, receiptNumber },
          select: { id: true },
        });
        if (existingReceipt) {
          result.skipped++;
          continue;
        }

        const paidAmount = row.data.paidAmount ?? 0;
        const totalAmount = row.data.academicFee ?? paidAmount;
        const refDate = parseDate(row.data.refDate) ?? new Date();

        let invoice = await tx.feeInvoice.findFirst({
          where: { institutionId, invoiceNumber },
          select: { id: true },
        });
        if (!invoice) {
          invoice = await tx.feeInvoice.create({
            data: {
              id: crypto.randomUUID(),
              institutionId,
              divisionId: academicContext?.divisionId ?? null,
              studentId,
              invoiceNumber,
              title: `Historical Fee Import ${config.sheetName}`,
              totalAmount,
              paidAmount: 0,
              outstandingAmount: totalAmount,
              dueDate: refDate,
              status: "UNPAID",
            },
            select: { id: true },
          });
        }
        result.invoiceIds.push(invoice.id);

        // Only create a historical payment/receipt when an actual amount was paid
        // AND the import mode permits payment records. An UNPAID invoice (paidAmount = 0)
        // must never produce a zero-value payment or receipt. In INVOICE_ONLY mode the
        // aggregate paid balance is recorded on the invoice without fabricating receipts.
        if (mode !== "INVOICE_ONLY" && paidAmount > 0) {
          const payment = await tx.feePayment.create({
            data: {
              id: crypto.randomUUID(),
              institutionId,
              invoiceId: invoice.id,
              studentId,
              amount: paidAmount,
              paymentMethod: (row.data.paymentMode || "HISTORICAL").toUpperCase(),
              transactionRef,
              gatewaySignature: "HISTORICAL_IMPORT",
              status: "SUCCESS",
              backendVerified: true,
              verifiedAt: refDate,
            },
            select: { id: true },
          });
          result.paymentIds.push(payment.id);

          const receipt = await tx.feeReceipt.create({
            data: {
              id: crypto.randomUUID(),
              institutionId,
              feePaymentId: payment.id,
              receiptNumber,
              issuedDate: refDate,
              amountPaid: paidAmount,
              paymentMode: (row.data.paymentMode || "HISTORICAL").toUpperCase(),
            },
            select: { id: true },
          });
          result.receiptIds.push(receipt.id);
        }

        const newPaid = Math.min(totalAmount, paidAmount);
        const newOutstanding = Math.max(0, totalAmount - newPaid);
        await tx.feeInvoice.update({
          where: { id: invoice.id },
          data: {
            paidAmount: newPaid,
            outstandingAmount: newOutstanding,
            status: newOutstanding <= 0 ? "PAID" : newPaid > 0 ? "PARTIAL" : "UNPAID",
          },
          select: { id: true },
        });

        result.created++;
        result.studentIds.push(studentId);
      }

      if (typeof tx.auditLog?.create === "function") {
        await tx.auditLog.create({
          data: {
            id: crypto.randomUUID(),
            institutionId,
            actorUserId: null,
            action: "FEE_HISTORICAL_IMPORT",
            entityType: "FEE_IMPORT",
            entityId: `${institutionId}:${config.sheetName}`,
            newValuesJson: JSON.stringify({
              sheetName: config.sheetName,
              actorUserId,
              created: result.created,
              skipped: result.skipped,
              rejected: result.rejected,
              invoiceIds: result.invoiceIds,
              paymentIds: result.paymentIds,
              receiptIds: result.receiptIds,
            }),
          },
        });
      }
    },
    { maxWait: 15000, timeout: 60000 }
  );

  return result;
}