import { NextRequest, NextResponse } from "next/server";
import { getAuthErrorStatus, requireAuth } from "@/lib/auth/session";
import { authorizeStudentOrParentAccess } from "@/lib/security/authorize";
import db from "@/lib/db";
import { financialYearLabel } from "@/lib/services/fee-receipt.service";
import {
  loadReceiptPdfModel,
  renderFeeReceiptHtml,
  renderFeeReceiptPdf,
} from "@/lib/services/fee-receipt-pdf.service";

export async function GET(req: NextRequest) {
  try {
    const session = await requireAuth(req);
    const url = new URL(req.url);
    const receiptNumber = url.searchParams.get("receiptNumber");
    const paymentId = url.searchParams.get("paymentId");
    const format = url.searchParams.get("format") || "json";
    const requestedStudentId =
      url.searchParams.get("studentId") || session.studentId || session.activeChildId;

    if (!requestedStudentId) {
      return NextResponse.json(
        { success: false, error: "Missing student ID" },
        { status: 400 }
      );
    }

    const { studentId } = await authorizeStudentOrParentAccess(
      session,
      requestedStudentId
    );

    if (!receiptNumber && !paymentId) {
      return NextResponse.json(
        { success: false, error: "Receipt number or payment ID is required." },
        { status: 400 }
      );
    }

    // Lightweight ownership + payment-state check before loading the full model.
    const accessCheck = await db.feeReceipt.findFirst({
      where: {
        institutionId: session.institutionId,
        ...(receiptNumber ? { receiptNumber } : {}),
        ...(paymentId ? { feePaymentId: paymentId } : {}),
      },
      select: {
        feePayment: {
          select: {
            studentId: true,
            status: true,
            backendVerified: true,
            verifiedAt: true,
          },
        },
      },
    });

    if (!accessCheck?.feePayment) {
      return NextResponse.json(
        { success: false, error: "Receipt not found." },
        { status: 404 }
      );
    }

    if (accessCheck.feePayment.studentId !== studentId) {
      return NextResponse.json(
        { success: false, error: "Unauthorized access to payment receipt." },
        { status: 403 }
      );
    }

    if (
      accessCheck.feePayment.status !== "SUCCESS" ||
      !accessCheck.feePayment.backendVerified ||
      !accessCheck.feePayment.verifiedAt
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "Payment not verified. A paid receipt cannot be issued.",
        },
        { status: 409 }
      );
    }

    const model = await loadReceiptPdfModel({
      institutionId: session.institutionId,
      ...(receiptNumber ? { receiptNumber } : {}),
      ...(paymentId ? { paymentId } : {}),
    });

    if (!model) {
      return NextResponse.json(
        { success: false, error: "Receipt not found." },
        { status: 404 }
      );
    }

    if (format === "html") {
      const html = renderFeeReceiptHtml(model, {
        autoPrint: url.searchParams.get("print") === "1",
      });
      return new NextResponse(html, {
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }

    if (format === "pdf") {
      const pdf = await renderFeeReceiptPdf(model);
      const disposition = url.searchParams.get("download") === "1" ? "attachment" : "inline";
      return new NextResponse(new Uint8Array(pdf), {
        status: 200,
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `${disposition}; filename="receipt-${model.receipt.receiptNumber}.pdf"`,
          "Content-Length": pdf.length.toString(),
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }

    const data = {
      paymentId: paymentId || undefined,
      receiptNumber: model.receipt.receiptNumber,
      issuedDate: model.receipt.issuedDate,
      amountPaid: model.receipt.amountPaid,
      paymentMode: model.receipt.paymentMode,
      pdfUrl: `/api/student/fees/receipt?paymentId=${encodeURIComponent(
        paymentId || ""
      )}&format=pdf`,
      invoiceNumber: model.invoice.invoiceNumber,
      invoiceTitle: model.invoice.title,
      transactionRef: model.payment.transactionRef,
      gatewayOrderId: model.payment.gatewayOrderId,
      paymentStatus: model.payment.status,
      verifiedAt: model.payment.verifiedAt,
      financialYear: financialYearLabel(model.receipt.issuedDate),
      academicYear: model.student.academicYearName || "Current Academic Year",
      program: model.student.courseName || "Not specified",
      feeItems: model.invoice.items,
      totalAmount: model.invoice.totalAmount,
      remainingBalance: model.invoice.outstandingAmount,
      amountInWords: model.receipt.amountInWords,
      copyMode: model.receipt.copyMode,
      student: {
        fullName: model.student.fullName,
        rollNumber: model.student.rollNumber,
        admissionNumber: model.student.admissionNumber,
      },
      institution: {
        name: model.institution.name,
        code: model.institution.code,
        address: model.institution.addressLines[0] || null,
        city: model.institution.city,
        state: model.institution.state,
        country: model.institution.country,
        phone: model.institution.phone,
        email: model.institution.email,
        website: model.institution.website,
        logoUrl: model.institution.logoUrl,
      },
      generatedBy: model.receipt.generatedByName || "Finance Accounts",
    };

    return NextResponse.json({ success: true, data });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || "Failed to retrieve receipt." },
      { status: getAuthErrorStatus(err) ?? 500 }
    );
  }
}
