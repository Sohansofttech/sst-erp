import { NextRequest, NextResponse } from "next/server";
import { requireAuth, getAuthErrorStatus } from "@/lib/auth/session";
import { PaymentGatewayService } from "@/lib/services/payment-gateway.service";
import { RazorpayAdapter } from "@/lib/services/payments/razorpay.adapter";
import { PaymentOrderSchema } from "@/lib/validation/payment.schema";
import db from "@/lib/db";

export async function POST(req: NextRequest) {
  try {
    const session = await requireAuth(req);

    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      return NextResponse.json({ success: false, error: "Invalid JSON request body." }, { status: 400 });
    }

    const parseResult = PaymentOrderSchema.safeParse(rawBody);
    if (!parseResult.success) {
      const firstError = parseResult.error.issues[0]?.message || "Invalid payment order data.";
      return NextResponse.json(
        {
          success: false,
          error: firstError,
          details: parseResult.error.issues,
        },
        { status: 400 }
      );
    }

    const { invoiceId, amount: requestedAmount } = parseResult.data;

    // Fetch invoice and enforce multi-tenant isolation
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
          select: { user: { select: { name: true, email: true } } },
        },
      },
    });

    if (!invoice) {
      return NextResponse.json({ success: false, error: "Fee invoice not found." }, { status: 404 });
    }

    if (invoice.institutionId !== session.institutionId) {
      return NextResponse.json({ success: false, error: "Tenant mismatch on invoice." }, { status: 403 });
    }

    if (invoice.outstandingAmount <= 0) {
      return NextResponse.json({ success: false, error: "This invoice is already fully settled." }, { status: 400 });
    }

    const payAmount = requestedAmount ? Number(requestedAmount) : invoice.outstandingAmount;
    if (payAmount <= 0 || payAmount > invoice.outstandingAmount) {
      return NextResponse.json(
        { success: false, error: `Invalid payment amount (₹${payAmount}). Outstanding is ₹${invoice.outstandingAmount}` },
        { status: 400 }
      );
    }

    // Resolve institution's payment gateway
    const defaultGateway = await PaymentGatewayService.getDecryptedDefaultGateway(session.institutionId);

    if (!defaultGateway || defaultGateway.provider !== "RAZORPAY") {
      return NextResponse.json(
        {
          success: false,
          error: "Razorpay payment is currently disabled or not configured for this institution.",
        },
        { status: 400 }
      );
    }

    const creds = defaultGateway.credentials as { keyId: string; keySecret: string };

    const order = await RazorpayAdapter.createOrder(creds.keyId, creds.keySecret, {
      amount: payAmount,
      currency: parseResult.data.currency || "INR",
      receipt: invoice.invoiceNumber,
      notes: {
        invoiceId: invoice.id,
        institutionId: session.institutionId,
        ...(parseResult.data.notes || {}),
      },
    });

    return NextResponse.json({
      success: true,
      data: {
        provider: "RAZORPAY",
        orderId: order.orderId,
        amount: order.amount,
        currency: order.currency,
        publicKey: creds.keyId,
        environment: defaultGateway.environment,
        invoiceTitle: invoice.title,
        studentName: invoice.student?.user?.name || "Student",
        studentEmail: invoice.student?.user?.email || "",
      },
    });
  } catch (err: any) {
    const status = getAuthErrorStatus(err);
    if (status) {
      return NextResponse.json({ success: false, error: err.message }, { status });
    }
    console.error("[RazorpayOrderAPI] Order creation error:", err);
    return NextResponse.json(
      { success: false, error: err.message || "Failed to create Razorpay order." },
      { status: 500 }
    );
  }
}
