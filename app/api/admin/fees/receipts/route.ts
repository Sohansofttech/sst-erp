import type { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import {
  handleAdminApiError,
  resolveAdminContext,
} from "@/lib/security/admin-auth";
import { PERMISSIONS } from "@/lib/security/rbac";
import { requireReadReq } from "@/lib/security/support-access";
import { isValidUuid } from "@/lib/utils/credential-helpers";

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
    const { institutionId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.FEES_READ,
    });
    await requireReadReq(req, institutionId);

    const params = req.nextUrl.searchParams;
    const studentId = readText(params.get("studentId"), 64);
    const invoiceId = readText(params.get("invoiceId"), 64);
    const receiptNumber = readText(params.get("receiptNumber"), 64);
    const download = params.get("download") === "1";
    const page = readInt(params.get("page"), 1);
    const pageSize = readInt(params.get("pageSize"), 20);

    // PDF download path
    if (download && receiptNumber) {
      const receipt = await db.feeReceipt.findFirst({
        where: {
          institutionId,
          receiptNumber,
          feePayment: {
            institutionId,
          },
        },
        select: {
          id: true,
          receiptNumber: true,
          amountPaid: true,
          paymentMode: true,
          issuedDate: true,
          institution: {
            select: { name: true },
          },
          feePayment: {
            select: {
              studentId: true,
              invoiceId: true,
              transactionRef: true,
              status: true,
              student: {
                select: {
                  fullName: true,
                  firstName: true,
                  lastName: true,
                  studentUniqueId: true,
                  rollNumber: true,
                  admissionNumber: true,
                  currentClass: { select: { name: true } },
                  currentSectionRel: { select: { name: true } },
                },
              },
              invoice: {
                select: {
                  invoiceNumber: true,
                  title: true,
                  totalAmount: true,
                  paidAmount: true,
                  outstandingAmount: true,
                },
              },
            },
          },
        },
      });

      if (!receipt) {
        return NextResponse.json(
          { success: false, error: "Receipt not found in this institution." },
          { status: 404 },
        );
      }

      const { default: PDFDocument } = await import("pdfkit");
      const doc = new PDFDocument({ margin: 50, size: "A4" });

      const buffers: Buffer[] = [];
      doc.on("data", (chunk: Buffer) => buffers.push(Buffer.from(chunk)));
      const pdfCompleted = new Promise<Buffer>((resolve, reject) => {
        doc.on("end", () => resolve(Buffer.concat(buffers)));
        doc.on("error", reject);
      });

      const institutionName = receipt.institution?.name || "SST ERP";
      const studentName =
        receipt.feePayment.student.fullName ||
        [receipt.feePayment.student.firstName, receipt.feePayment.student.lastName]
          .filter(Boolean)
          .join(" ") ||
        "Student";
      const formatInr = (value: number | null | undefined) =>
        `INR ${Number(value || 0).toLocaleString("en-IN", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })}`;

      // Header
      doc.fontSize(22).font("Helvetica-Bold").fillColor("#123B5A");
      doc.text(institutionName, 50, 45, { align: "left" });
      doc.fontSize(10).fillColor("#64748B");
      doc.text("Fee Collection Receipt", 50, 70, { align: "right" });

      // Institution info
      doc.fontSize(12).fillColor("#1E293B").font("Helvetica-Bold");
      doc.text("OFFICIAL FEE PAYMENT RECEIPT", 50, 95);

      // Receipt details table
      const startY = 130;
      const rows: Array<[string, string]> = [
        ["Receipt Number", receipt.receiptNumber],
        ["Invoice Number", receipt.feePayment.invoice.invoiceNumber],
        ["Student Name", studentName],
        [
          "Student ID",
          receipt.feePayment.student.studentUniqueId ||
            receipt.feePayment.student.rollNumber ||
            "N/A",
        ],
        ["Admission Number", receipt.feePayment.student.admissionNumber || "N/A"],
        [
          "Class / Section",
          `${receipt.feePayment.student.currentClass?.name || "N/A"} / ${receipt.feePayment.student.currentSectionRel?.name || "N/A"}`,
        ],
        ["Payment Method", receipt.paymentMode],
        ["Reference", receipt.feePayment.transactionRef],
        ["Date / Time", new Date(receipt.issuedDate).toLocaleString("en-IN")],
        ["Amount Paid", formatInr(receipt.amountPaid)],
        ["Invoice Title", receipt.feePayment.invoice.title],
        ["Invoice Total", formatInr(receipt.feePayment.invoice.totalAmount)],
        [
          "Remaining Balance",
          formatInr(receipt.feePayment.invoice.outstandingAmount),
        ],
        ["Status", receipt.feePayment.status],
        ["Collected By", "Authenticated Accountant"],
      ];

      let y = startY;
      for (const [label, value] of rows) {
        doc.fontSize(9).font("Helvetica-Bold").fillColor("#475569");
        doc.text(label, 50, y, { width: 150, align: "left" });
        doc.fontSize(9).font("Helvetica").fillColor("#1E293B");
        doc.text(value, 170, y, { width: 370, align: "left" });
        y += 18;
      }

      y += 10;
      doc.fontSize(8).fillColor("#64748B");
      doc.text(
        `This receipt is generated by ${institutionName} and is valid for fee payment records.`,
        50,
        y,
      );

      doc.end();
      const pdfBuffer = await pdfCompleted;

      return new NextResponse(new Uint8Array(pdfBuffer), {
        status: 200,
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="receipt-${receipt.receiptNumber}.pdf"`,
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
