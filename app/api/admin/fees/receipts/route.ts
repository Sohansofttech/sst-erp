import type { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import {
  handleAdminApiError,
  resolveAdminContext,
} from "@/lib/security/admin-auth";
import { PERMISSIONS } from "@/lib/security/rbac";
import { requireReadReq } from "@/lib/security/support-access";
import { isSchoolInstitution } from "@/lib/institution-type-config";
import { isSchoolInstitutionId } from "@/lib/security/school-gate";
import { isValidUuid } from "@/lib/utils/credential-helpers";
import {
  loadReceiptPdfModel,
  renderFeeReceiptHtml,
  renderFeeReceiptPdf,
} from "@/lib/services/fee-receipt-pdf.service";

function readText(value: unknown, maxLength = 64) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLength);
}

function readInt(value: unknown, def = 20, max = 100) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 1) return def;
  return Math.min(Math.floor(n), max);
}

export async function GET(req: NextRequest) {
  try {
    const { institutionId, institutionType } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.FEES_READ,
    });
    await requireReadReq(req, institutionId);
    const isSchool =
      institutionType !== undefined
        ? isSchoolInstitution(institutionType)
        : await isSchoolInstitutionId(institutionId);

    const params = req.nextUrl.searchParams;
    const studentId = readText(params.get("studentId"), 64);
    const invoiceId = readText(params.get("invoiceId"), 64);
    const receiptNumber = readText(params.get("receiptNumber"), 64);
    const download = params.get("download") === "1";
    const print = params.get("print") === "1";
    const htmlPreview = params.get("html") === "1";
    const page = readInt(params.get("page"), 1);
    const pageSize = readInt(params.get("pageSize"), 20);

    // PDF download / print-ready HTML path — shared institution-scoped renderer.
    if ((download || print || htmlPreview) && receiptNumber) {
      if (isSchool) {
        const statusCheck = await db.feeReceipt
          .findFirst({
            where: { institutionId, receiptNumber },
            select: { status: true, cancellationReason: true },
          })
          .catch(() => null);
        if (download && statusCheck?.status === "CANCELLED") {
          return NextResponse.json(
            {
              success: false,
              error: `Receipt ${receiptNumber} was cancelled (${statusCheck.cancellationReason || "no reason"}) and cannot be downloaded as a valid receipt.`,
            },
            { status: 409 }
          );
        }
      }

      const model = await loadReceiptPdfModel({ institutionId, receiptNumber });
      if (!model) {
        return NextResponse.json(
          { success: false, error: "Receipt not found in this institution." },
          { status: 404 },
        );
      }

      if (print || htmlPreview) {
        return new NextResponse(
          renderFeeReceiptHtml(model, { autoPrint: print }),
          {
            status: 200,
            headers: {
              "Content-Type": "text/html; charset=utf-8",
              "Cache-Control": "private, no-store",
              "X-Content-Type-Options": "nosniff",
            },
          }
        );
      }

      const pdfBuffer = await renderFeeReceiptPdf(model);
      return new NextResponse(new Uint8Array(pdfBuffer), {
        status: 200,
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="receipt-${model.receipt.receiptNumber}.pdf"`,
          "Content-Length": pdfBuffer.length.toString(),
        },
      });
    }

    const feePaymentWhere: Prisma.FeePaymentWhereInput = { institutionId };
    if (studentId) {
      if (!isValidUuid(studentId)) {
        return NextResponse.json(
          { success: false, error: "Invalid student ID." },
          { status: 400 },
        );
      }
      feePaymentWhere.studentId = studentId;
    }
    if (invoiceId) {
      if (!isValidUuid(invoiceId)) {
        return NextResponse.json(
          { success: false, error: "Invalid invoice ID." },
          { status: 400 },
        );
      }
      feePaymentWhere.invoiceId = invoiceId;
    }

    const where: Prisma.FeeReceiptWhereInput = {
      institutionId,
      feePayment: feePaymentWhere,
    };

    const offset = (page - 1) * pageSize;

    const [receipts, totalCount] = await Promise.all([
      db.feeReceipt.findMany({
        where,
        select: {
          id: true,
          receiptNumber: true,
          amountPaid: true,
          paymentMode: true,
          issuedDate: true,
          feePayment: {
            select: {
              studentId: true,
              invoiceId: true,
              transactionRef: true,
              status: true,
              invoice: {
                select: {
                  invoiceNumber: true,
                  title: true,
                },
              },
            },
          },
        },
        orderBy: { issuedDate: "desc" },
        skip: offset,
        take: pageSize,
      }),
      db.feeReceipt.count({ where }),
    ]);

    return NextResponse.json({
      success: true,
      data: {
        receipts: receipts.map((r) => ({
          id: r.id,
          receiptNumber: r.receiptNumber,
          amountPaid: Number(r.amountPaid || 0),
          paymentMode: r.paymentMode,
          issuedDate: r.issuedDate,
          createdAt: r.issuedDate,
          studentId: r.feePayment.studentId,
          invoiceId: r.feePayment.invoiceId,
          transactionRef: r.feePayment.transactionRef,
          paymentStatus: r.feePayment.status,
          invoiceNumber: r.feePayment.invoice?.invoiceNumber || "",
          invoiceTitle: r.feePayment.invoice?.title || "",
        })),
        pagination: {
          page,
          pageSize,
          total: totalCount,
          totalPages: Math.ceil(totalCount / pageSize),
        },
      },
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
