"use client";

import React, { useState } from "react";
import { Modal } from "./Modal";
import { Button } from "./Button";
import { ShieldCheck, CreditCard, Smartphone, Building, CheckCircle2, AlertCircle } from "lucide-react";

interface FeePaymentModalProps {
  isOpen: boolean;
  onClose: () => void;
  invoice: {
    id: string;
    invoiceNumber: string;
    title: string;
    outstandingAmount: number;
  } | null;
  studentId?: string;
  onPaymentSuccess: (receipt: {
    receiptNumber?: string;
    amountPaid: number;
    receiptPdfUrl?: string | null;
    updatedOutstanding: number;
    invoiceStatus: string;
  }) => void;
}

interface RazorpayCheckoutOptions {
  key: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  order_id: string;
  handler: (response: {
    razorpay_order_id: string;
    razorpay_payment_id: string;
    razorpay_signature: string;
  }) => void;
  modal?: { ondismiss?: () => void };
  theme?: { color: string };
}

export const FeePaymentModal: React.FC<FeePaymentModalProps> = ({
  isOpen,
  onClose,
  invoice,
  studentId,
  onPaymentSuccess,
}) => {
  const [method, setMethod] = useState<"UPI" | "NET_BANKING" | "CREDIT_CARD">("UPI");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  React.useEffect(() => {
    if (invoice) {
      setError(null);
    }
  }, [invoice]);

  if (!invoice) return null;

  const handlePay = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      // Step 1: Create a server-owned Razorpay order
      const orderRes = await fetch("/api/student/fees/create-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studentId,
          invoiceId: invoice.id,
        }),
      });

      const orderJson = await orderRes.json();
      if (!orderRes.ok || !orderJson.success) {
        throw new Error(orderJson.error || "Unable to initiate payment with institution gateway.");
      }

      const orderData = orderJson.data;
      if (!window.Razorpay) {
        await new Promise<void>((resolve, reject) => {
          const script = document.createElement("script");
          script.src = "https://checkout.razorpay.com/v1/checkout.js";
          script.onload = () => resolve();
          script.onerror = () => reject(new Error("Unable to load Razorpay Checkout."));
          document.body.appendChild(script);
        });
      }

      const checkout = new window.Razorpay!({
        key: orderData.publicKey,
        amount: orderData.amount,
        currency: orderData.currency,
        name: orderData.institutionName || "SST-ERP",
        description: invoice.title,
        order_id: orderData.orderId,
        handler: async (payment) => {
          try {
            const res = await fetch("/api/student/fees/pay", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                studentId,
                invoiceId: invoice.id,
                paymentMethod: method,
                gatewayOrderId: payment.razorpay_order_id,
                gatewayTransactionId: payment.razorpay_payment_id,
                gatewaySignature: payment.razorpay_signature,
              }),
            });
            const json = await res.json();
            if (!res.ok || !json.success) throw new Error(json.error || "Backend payment verification failed.");
            onPaymentSuccess(json.data);
            onClose();
          } catch (paymentError: unknown) {
            setError(paymentError instanceof Error ? paymentError.message : "Payment verification failed.");
          } finally {
            setLoading(false);
          }
        },
        modal: {
          ondismiss: () => {
            setLoading(false);
            setError("Payment was cancelled. No amount was settled.");
          },
        },
        theme: { color: "#123B5A" },
      });
      checkout.on("payment.failed", (response: unknown) => {
        const failed = response as { error?: { description?: string } };
        setLoading(false);
        setError(failed.error?.description || "Razorpay payment failed.");
      });
      checkout.open();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "An unexpected error occurred during payment.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Secure Fee Payment"
      subtitle={`Invoice: ${invoice.invoiceNumber} • ${invoice.title}`}
      maxWidth="md"
    >
      <form onSubmit={handlePay} className="space-y-4">
        {error && (
          <div className="p-3 bg-[#FEE2E2] border border-[#FECACA] rounded-lg text-xs text-[#DC2626] flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="bg-[#EEF1F5] p-4 rounded-xl border border-[#E2E8F0]">
          <div className="flex justify-between items-center text-xs text-[#64748B]">
            <span>Outstanding Balance</span>
            <span className="font-semibold text-[#1E293B]">
              ₹{invoice.outstandingAmount.toLocaleString()}
            </span>
          </div>
          <p className="mt-2 text-[11px] text-[#64748B]">
            The payable amount is verified from the server and cannot be changed here.
          </p>
        </div>

        <div>
          <label className="block text-[13px] font-medium text-[#1E293B] mb-2">
            Select Payment Method
          </label>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => setMethod("UPI")}
              className={`p-3 rounded-xl border text-center transition-all ${
                method === "UPI"
                  ? "border-[#F5A000] bg-[#FFFBEB] text-[#D97706] font-semibold"
                  : "border-[#E2E8F0] hover:bg-[#EEF1F5] text-[#64748B]"
              }`}
            >
              <Smartphone className="w-5 h-5 mx-auto mb-1" />
              <span className="text-xs">UPI</span>
            </button>
            <button
              type="button"
              onClick={() => setMethod("NET_BANKING")}
              className={`p-3 rounded-xl border text-center transition-all ${
                method === "NET_BANKING"
                  ? "border-[#F5A000] bg-[#FFFBEB] text-[#D97706] font-semibold"
                  : "border-[#E2E8F0] hover:bg-[#EEF1F5] text-[#64748B]"
              }`}
            >
              <Building className="w-5 h-5 mx-auto mb-1" />
              <span className="text-xs">Net Banking</span>
            </button>
            <button
              type="button"
              onClick={() => setMethod("CREDIT_CARD")}
              className={`p-3 rounded-xl border text-center transition-all ${
                method === "CREDIT_CARD"
                  ? "border-[#F5A000] bg-[#FFFBEB] text-[#D97706] font-semibold"
                  : "border-[#E2E8F0] hover:bg-[#EEF1F5] text-[#64748B]"
              }`}
            >
              <CreditCard className="w-5 h-5 mx-auto mb-1" />
              <span className="text-xs">Card</span>
            </button>
          </div>
        </div>

        <div className="p-3 bg-emerald-50 rounded-lg border border-emerald-200 text-[11px] text-emerald-800 flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#16A34A] shrink-0" />
          <span>
            Rule 5 Compliant: Payment is verified server-side with digital signatures before generating an official institutional receipt.
          </span>
        </div>

        <div className="flex justify-end gap-3 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" isLoading={loading}>
            Pay ₹{invoice.outstandingAmount.toLocaleString()}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
