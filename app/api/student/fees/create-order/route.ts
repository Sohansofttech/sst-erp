import { NextRequest, NextResponse } from "next/server";
import { requireAuth, getAuthErrorStatus } from "@/lib/auth/session";
import { authorizeStudentOrParentAccess } from "@/lib/security/authorize";
import db from "@/lib/db";
import { createRazorpayOrder } from "@/lib/billing/razorpay";
import crypto from "node:crypto";

export async function POST(req: NextRequest) {
  try {
    const session = await requireAuth(req);
    const body = await req.json();
    const { studentId: reqStudentId, invoiceId } = body;

    const targetStudentId = reqStudentId || session.studentId || session.activeChildId;
    if (!targetStudentId) {
      return NextResponse.json({ success: false, error: "Missing student ID" }, { status: 400 });
    }

    const { studentId } = await authorizeStudentOrParentAccess(session, targetStudentId);

    if (!invoiceId) {
      return NextResponse.json({ success: false, error: "Missing invoice ID" }, { status: 400 });
    }

    // 1. Fetch invoice and verify tenant
    const invoice = await db.feeInvoice.findUnique({
      where: { id: invoiceId },
      // Explicit legacy-safe select (include would request Stage-1 columns).
      select: {
        id: true,
        institutionId: true,
        studentId: true,
        invoiceNumber: true,
        title: true,
        totalAmount: true,
        paidAmount: true,
        outstandingAmount: true,
        status: true,
        student: {
          select: {
            fullName: true,
            institutionalEmail: true,
            email: true,
            user: { select: { name: true, email: true } },
          },
        },
      },
    });

    if (!invoice) {
      return NextResponse.json({ success: false, error: "Fee invoice not found." }, { status: 404 });
    }

    if (invoice.institutionId !== session.institutionId) {
      return NextResponse.json({ success: false, error: "Tenant mismatch on invoice." }, { status: 403 });
    }

    if (invoice.studentId !== studentId) {
      return NextResponse.json({ success: false, error: "Unauthorized access to invoice." }, { status: 403 });
    }

    if (invoice.outstandingAmount <= 0) {
      return NextResponse.json({ success: false, error: "This invoice is already fully settled." }, { status: 400 });
    }

    const payAmount = invoice.outstandingAmount;
    if (!Number.isFinite(payAmount) || payAmount <= 0 || payAmount > invoice.outstandingAmount) {
      return NextResponse.json(
        { success: false, error: `Invalid payment amount (₹${payAmount}). Outstanding is ₹${invoice.outstandingAmount}` },
        { status: 400 }
      );
    }
    const amountInPaise = Math.round(payAmount * 100);

    // Reuse an existing pending server-created order for this invoice.
    const existingPending = await db.feePayment.findFirst({
      where: {
        institutionId: session.institutionId,
        invoiceId: invoice.id,
        studentId,
        status: "PENDING",
        gatewayOrderId: { not: null },
      },
      orderBy: { createdAt: "desc" },
      select: { id: true, amount: true, gatewayOrderId: true },
    });

    if (
      existingPending?.gatewayOrderId &&
      Math.round(existingPending.amount * 100) === amountInPaise
    ) {
      return NextResponse.json({
        success: true,
        data: {
          provider: "RAZORPAY",
          orderId: existingPending.gatewayOrderId,
          amount: Math.round(existingPending.amount * 100),
          amountRupees: existingPending.amount,
          currency: "INR",
          publicKey: process.env.RAZORPAY_KEY_ID?.trim(),
          environment: "TEST",
          institutionName: session.institutionName,
          invoiceTitle: invoice.title,
          studentName: invoice.student?.fullName || invoice.student?.user?.name || "Student",
          studentEmail: invoice.student?.institutionalEmail || invoice.student?.email || invoice.student?.user?.email || "",
        },
      });
    }

    const order = await createRazorpayOrder({
      amount: amountInPaise,
      currency: "INR",
      receipt: invoice.invoiceNumber,
      notes: {
        invoiceId: invoice.id,
        studentId,
        institutionId: session.institutionId,
      },
    });

    await db.feePayment.create({
      data: {
        institutionId: session.institutionId,
        invoiceId: invoice.id,
        studentId,
        amount: payAmount,
        paymentMethod: "RAZORPAY",
        transactionRef: `PENDING-${crypto.randomUUID()}`,
        gatewayOrderId: order.id,
        status: "PENDING",
        backendVerified: false,
      },
      select: { id: true },
    });

    return NextResponse.json({
      success: true,
      data: {
        provider: "RAZORPAY",
        orderId: order.id,
        amount: amountInPaise,
        amountRupees: payAmount,
        currency: "INR",
        publicKey: order.keyId,
        environment: "TEST",
        institutionName: session.institutionName,
        invoiceTitle: invoice.title,
        studentName: invoice.student?.fullName || invoice.student?.user?.name || "Student",
        studentEmail: invoice.student?.institutionalEmail || invoice.student?.email || invoice.student?.user?.email || "",
      },
    });
  } catch (err: unknown) {
    console.error("Order creation failed:", err);
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : "Failed to create payment order" },
      { status: getAuthErrorStatus(err) ?? 500 }
    );
  }
}
