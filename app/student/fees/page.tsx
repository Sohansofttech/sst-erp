"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { PortalLayout } from "@/components/layout/PortalLayout";
import { Card } from "@/components/shared/Card";
import { StatCard } from "@/components/shared/StatCard";
import { Badge } from "@/components/shared/Badge";
import { Button } from "@/components/shared/Button";
import { Table } from "@/components/shared/Table";
import { FeePaymentModal } from "@/components/shared/FeePaymentModal";
import { Modal } from "@/components/shared/Modal";
import {
  CreditCard,
  FileText,
  CheckCircle2,
  AlertTriangle,
  Receipt,
  Download,
  ShieldCheck,
  Building,
  Printer,
} from "lucide-react";

export default function StudentFeesPage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [selectedInvoice, setSelectedInvoice] = useState<any>(null);
  const [isPayModalOpen, setIsPayModalOpen] = useState(false);
  const [activeReceipt, setActiveReceipt] = useState<any>(null);
  const [successToast, setSuccessToast] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [institutionName, setInstitutionName] = useState<string>("");

  const fetchFees = async () => {
    try {
      setLoading(true);
      setLoadError(null);
      const res = await fetch("/api/student/fees", { credentials: "include" });
      const json = await res.json();
      if (json.success) {
        setData(json.data);
        if (json.data?.institutionName) {
          setInstitutionName(json.data.institutionName);
        }
      } else {
        setLoadError(json.error || "Unable to load fee account details.");
      }
    } catch (e) {
      console.error(e);
      setLoadError("Network error while loading fee ledger.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (typeof window !== "undefined") {
      try {
        const stored = localStorage.getItem("erp_user");
        if (stored) {
          const user = JSON.parse(stored);
          if (user.institutionName) setInstitutionName(user.institutionName);
        }
        const storedInst = localStorage.getItem("erp_institution_name");
        if (storedInst) setInstitutionName(storedInst);
      } catch {}
    }
    fetchFees();
    const handleChildChanged = () => {
      fetchFees();
    };
    window.addEventListener("activeChildChanged", handleChildChanged);
    return () => {
      window.removeEventListener("activeChildChanged", handleChildChanged);
    };
  }, []);

  const handlePayClick = (invoice: any) => {
    setSelectedInvoice(invoice);
    setIsPayModalOpen(true);
  };

  const handlePaymentSuccess = (receipt: any) => {
    setSuccessToast(
      `Payment successfully verified by backend! Receipt ${receipt.receiptNumber} generated.`
    );
    fetchFees();
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("notificationsUpdated"));
    }
  };

  const openReceipt = async (paymentId: string) => {
    try {
      const res = await fetch(`/api/student/fees/receipt?paymentId=${encodeURIComponent(paymentId)}&format=json`, {
        credentials: "include",
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || "Failed to load receipt.");
      setActiveReceipt(json.data);
    } catch (error: any) {
      setSuccessToast(error.message || "Failed to load receipt.");
    }
  };

  const printReceipt = () => {
    if (!activeReceipt) return;
    window.open(
      `/api/student/fees/receipt?paymentId=${encodeURIComponent(activeReceipt.paymentId)}&format=html&print=1`,
      "_blank",
      "noopener,noreferrer"
    );
  };

  const downloadReceipt = () => {
    if (!activeReceipt) return;
    const link = document.createElement("a");
    link.href = `/api/student/fees/receipt?paymentId=${encodeURIComponent(activeReceipt.paymentId)}&format=pdf`;
    link.download = `${activeReceipt.receiptNumber}.pdf`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  if (loading) {
    return (
      <PortalLayout portalType="STUDENT" pageTitle="Fee Accounts & Receipts">
        <div className="py-20 text-center text-sm text-[#64748B]">Loading fee ledger...</div>
      </PortalLayout>
    );
  }

  const { summary, studentContext, concessions, invoices, payments, feeStructures } = data || {};
  const nextDueLabel = summary?.nextDueDate
    ? `Due on ${new Date(summary.nextDueDate).toLocaleDateString("en-IN")}`
    : summary?.totalOutstanding > 0
    ? "Payment pending"
    : "No dues remaining";

  return (
    <PortalLayout portalType="STUDENT" pageTitle="Tuition & Institutional Fee Management">
      {loadError && (
        <div className="mb-6 p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0" />
            <span className="font-medium">{loadError}</span>
          </div>
          <Button variant="outline" size="sm" onClick={fetchFees}>
            Retry
          </Button>
        </div>
      )}
      {successToast && (
        <div className="mb-6 p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 text-[#16A34A] shrink-0" />
            <span className="font-medium">{successToast}</span>
          </div>
          <button
            onClick={() => setSuccessToast(null)}
            className="text-emerald-700 hover:text-emerald-900 font-bold"
          >
            ✕
          </button>
        </div>
      )}

      {/* Institutional Finance & Student Context Notice */}
      <div className="p-4 rounded-xl border border-[#E2E8F0] bg-white shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div className="flex items-start gap-3.5">
          <div className="w-9 h-9 rounded-lg bg-[#123B5A]/10 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5 text-[#123B5A]" />
          </div>
          <div className="text-xs">
            <p className="font-semibold text-[#123B5A]">
              Direct Financial Settlement &amp; Receipting
            </p>
            <p className="mt-0.5 text-[#64748B] leading-relaxed">
              {studentContext?.fullName ? (
                <>
                  Account for <strong className="text-[#1E293B]">{studentContext.fullName}</strong>
                  {studentContext.admissionNumber ? ` • Admission: ${studentContext.admissionNumber}` : ""}
                  {studentContext.enrolledCourse ? ` • ${studentContext.enrolledCourse}` : ""}
                  {studentContext.academicYear ? ` • ${studentContext.academicYear}` : ""}
                  {institutionName ? ` • ${institutionName}` : ""}
                </>
              ) : (
                "All tuition and incidental fee payments are recorded in your permanent institutional ledger with digitally verified receipts."
              )}
            </p>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-[#E2E8F0] bg-white px-4 py-3 text-xs text-[#64748B]">
        <span className="font-semibold text-[#123B5A]">Payment policies &amp; support:</span>
        <Link className="text-[#123B5A] underline underline-offset-2" href="/privacy-policy" target="_blank" rel="noreferrer">
          Privacy Policy
        </Link>
        <Link className="text-[#123B5A] underline underline-offset-2" href="/terms-and-conditions" target="_blank" rel="noreferrer">
          Terms &amp; Conditions
        </Link>
        <Link className="text-[#123B5A] underline underline-offset-2" href="/refund-cancellation" target="_blank" rel="noreferrer">
          Refund &amp; Cancellation
        </Link>
        <Link className="text-[#123B5A] underline underline-offset-2" href="/contact" target="_blank" rel="noreferrer">
          Contact Us
        </Link>
      </div>

      {/* Fee Summary Cards */}
      <div className={`grid grid-cols-1 sm:grid-cols-2 ${summary?.totalConcessions > 0 ? "xl:grid-cols-5" : "xl:grid-cols-4"} gap-4 mb-6`}>
        <StatCard
          title="Total Academic Fee"
          value={`₹${(summary?.totalFees ?? 0).toLocaleString("en-IN")}`}
          subtitle={
            summary?.totalConcessions > 0
              ? `Gross ₹${(summary?.grossFees ?? summary?.totalFees ?? 0).toLocaleString("en-IN")} before concession`
              : "Annual & semester academic charges"
          }
          variant="dark"
          icon={<Building className="w-5 h-5 text-white" />}
        />
        <StatCard
          title="Total Fee Paid"
          value={`₹${(summary?.totalPaid ?? 0).toLocaleString("en-IN")}`}
          subtitle="Verified payments"
          badgeText="Verified"
          badgeVariant="success"
          icon={<CheckCircle2 className="w-5 h-5 text-[#16A34A]" />}
        />
        <StatCard
          title="Remaining Balance"
          value={`₹${(summary?.totalOutstanding ?? 0).toLocaleString("en-IN")}`}
          subtitle={nextDueLabel}
          badgeText={summary?.totalOutstanding > 0 ? "Action Required" : "Cleared"}
          badgeVariant={summary?.totalOutstanding > 0 ? "warning" : "success"}
          icon={<AlertTriangle className="w-5 h-5 text-[#F5A000]" />}
        />
        <StatCard
          title="Payment Status"
          value={summary?.totalOutstanding > 0 ? "Payment Due" : "Fully Paid"}
          subtitle={summary?.totalOutstanding > 0 ? "One or more invoices outstanding" : "No outstanding balance"}
          badgeText={summary?.totalOutstanding > 0 ? "Due" : "Clear"}
          badgeVariant={summary?.totalOutstanding > 0 ? "warning" : "success"}
          icon={<CreditCard className="w-5 h-5 text-[#123B5A]" />}
        />
        {summary?.totalConcessions > 0 && (
          <StatCard
            title="Fee Concessions"
            value={`₹${summary.totalConcessions.toLocaleString("en-IN")}`}
            subtitle="Institutional fee waiver applied"
            badgeText="Applied"
            badgeVariant="info"
            icon={<FileText className="w-5 h-5 text-[#123B5A]" />}
          />
        )}
      </div>

      <div className="space-y-6">
        {Array.isArray(concessions) && concessions.length > 0 && (
          <Card title="Applicable Fee Concessions & Waivers">
            <div className="space-y-2.5 text-xs">
              {concessions.map((c: any) => (
                <div
                  key={c.id}
                  className="p-3 rounded-lg border border-[#E2E8F0] bg-[#EEF1F5]/40 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div>
                    <span className="font-bold text-[#123B5A]">{c.invoiceNumber}</span>
                    <span className="text-[#64748B] ml-2">({c.invoiceTitle})</span>
                    <p className="text-[#1E293B] mt-0.5">Reason: {c.reason}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="font-bold text-[#16A34A] text-sm">
                      - ₹{Number(c.amount || 0).toLocaleString("en-IN")}
                    </span>
                    <p className="text-[11px] text-[#64748B]">
                      Applied {new Date(c.appliedAt).toLocaleDateString("en-IN")}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        )}

        {/* Invoices List with Itemized Breakdown */}
        <Card title="Institutional Invoices & Fee Structure">
          <div className="space-y-4">
            {!invoices?.length && !feeStructures?.length && (
              <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-6 text-center">
                <p className="text-sm font-semibold text-[#475569]">
                  Fee structure has not been configured for your institution yet.
                </p>
              </div>
            )}
            {!invoices?.length && feeStructures?.map((structure: any) => (
              <div key={structure.id} className="p-5 rounded-xl border border-[#E2E8F0] bg-[#EEF1F5]/50">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-bold text-[#1E293B]">{structure.name}</h3>
                    <p className="text-xs text-[#64748B]">
                      {[structure.academicYear, structure.course, structure.semester ? `Semester ${structure.semester}` : null]
                        .filter(Boolean)
                        .join(" • ") || "Current academic fee structure"}
                    </p>
                  </div>
                  <span className="text-lg font-bold text-[#123B5A]">
                    ₹{structure.amount.toLocaleString()}
                  </span>
                </div>
                {structure.items?.length > 0 && (
                  <div className="mt-3 space-y-1.5 rounded-lg border border-[#E2E8F0] bg-white p-3 text-xs">
                    {structure.items.map((item: any, index: number) => (
                      <div key={`${structure.id}-${index}`} className="flex justify-between">
                        <span>{item.description}</span>
                        <span className="font-semibold">₹{Number(item.amount).toLocaleString()}</span>
                      </div>
                    ))}
                  </div>
                )}
                <p className="mt-3 text-xs text-[#64748B]">
                  No payable invoice has been assigned to this fee structure yet.
                </p>
              </div>
            ))}
            {invoices?.map((inv: any) => (
              <div
                key={inv.id}
                className="p-5 rounded-xl border border-[#E2E8F0] bg-[#EEF1F5]/50 space-y-4 shadow-xs"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E2E8F0] pb-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-[#123B5A]">{inv.invoiceNumber}</span>
                      <Badge
                        variant={
                          inv.status === "PAID"
                            ? "success"
                            : inv.status === "PARTIAL"
                            ? "warning"
                            : "error"
                        }
                      >
                        {inv.status}
                      </Badge>
                    </div>
                    <h3 className="text-base font-bold text-[#1E293B] mt-1">{inv.title}</h3>
                    {(inv.academicYear || inv.course || inv.semester) && (
                      <p className="text-xs text-[#64748B]">
                        {[inv.academicYear, inv.course, inv.semester ? `Semester ${inv.semester}` : null]
                          .filter(Boolean)
                          .join(" • ")}
                      </p>
                    )}
                    <p className="text-xs text-[#64748B]">
                      Due Date: {new Date(inv.dueDate).toLocaleDateString("en-IN")}
                      {inv.concessionAmount > 0 && (
                        <span className="ml-2 text-[#16A34A] font-medium">
                          • Concession: ₹{inv.concessionAmount.toLocaleString("en-IN")}
                        </span>
                      )}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <div className="text-right">
                      <span className="text-xs text-[#64748B] block">Amount Paid / Outstanding</span>
                      <span className="text-sm font-bold text-[#16A34A]">
                        ₹{Number(inv.paidAmount || 0).toLocaleString("en-IN")}
                      </span>
                      <span className="text-xs text-[#64748B]"> / </span>
                      <span className="text-sm font-bold text-[#DC2626]">
                        ₹{inv.outstandingAmount.toLocaleString("en-IN")}
                      </span>
                    </div>

                    <a
                      href={inv.invoiceDownloadUrl || `/api/student/fees/invoice?invoiceId=${encodeURIComponent(inv.id)}&format=pdf`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E2E8F0] bg-white text-xs font-semibold text-[#123B5A] hover:bg-[#EEF1F5] transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download Invoice
                    </a>

                    {inv.outstandingAmount > 0 && (
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => handlePayClick(inv)}
                        icon={<CreditCard className="w-4 h-4" />}
                      >
                        Pay Now • ₹{inv.outstandingAmount.toLocaleString()}
                      </Button>
                    )}
                  </div>
                </div>

                {/* Itemized Line Items */}
                <div>
                  <p className="text-xs font-semibold text-[#64748B] uppercase tracking-wider mb-2">
                    Fee Item Breakdown
                  </p>
                  <div className="space-y-1.5 text-xs bg-white p-3 rounded-lg border border-[#E2E8F0]">
                    {inv.items?.map((item: any) => (
                      <div key={item.id} className="flex justify-between items-center py-1">
                        <span className="text-[#1E293B]">{item.description}</span>
                        <span className="font-semibold text-[#123B5A]">
                          ₹{item.amount.toLocaleString()}
                        </span>
                      </div>
                    ))}
                    <div className="border-t border-[#E2E8F0] pt-2 flex justify-between font-bold text-sm text-[#1E293B]">
                      <span>Total Invoice Amount</span>
                      <span>₹{inv.totalAmount.toLocaleString()}</span>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </Card>

        {/* Payment History & Receipts */}
        <Card title="Payment History & Official Receipts">
          <Table
            columns={[
              {
                header: "Transaction Date",
                cell: (p: any) => new Date(p.paidAt).toLocaleDateString("en-IN"),
              },
              {
                header: "Invoice Reference",
                cell: (p: any) => (
                  <div>
                    <div className="font-semibold text-[#123B5A]">{p.invoiceNumber}</div>
                    {p.invoiceTitle && (
                      <div className="text-[11px] text-[#64748B]">{p.invoiceTitle}</div>
                    )}
                  </div>
                ),
              },
              {
                header: "Gateway Transaction ID",
                cell: (p: any) => (
                  <span className="font-mono text-xs text-[#64748B]">{p.transactionRef}</span>
                ),
              },
              {
                header: "Payment Method",
                accessorKey: "paymentMethod",
              },
              {
                header: "Amount Paid",
                cell: (p: any) => (
                  <div>
                    <div className="font-bold text-[#1E293B]">
                      ₹{Number(p.amount || 0).toLocaleString("en-IN")}
                    </div>
                    {p.amountInWords && (
                      <div className="text-[10px] text-[#64748B] max-w-[200px] truncate" title={p.amountInWords}>
                        {p.amountInWords}
                      </div>
                    )}
                  </div>
                ),
              },
              {
                header: "Status",
                cell: (p: any) => (
                  <Badge
                    variant={p.status === "SUCCESS" && p.backendVerified ? "success" : "warning"}
                    size="sm"
                  >
                    {p.status === "SUCCESS" && p.backendVerified ? "Verified" : p.status || "Pending"}
                  </Badge>
                ),
              },
              {
                header: "Receipt Action",
                cell: (p: any) =>
                  p.receiptNumber && p.backendVerified && p.status === "SUCCESS" ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => openReceipt(p.id)}
                        icon={<Receipt className="w-3.5 h-3.5 text-[#F5A000]" />}
                      >
                        {p.receiptNumber}
                      </Button>
                      <a
                        href={
                          p.receiptPdfUrl || `/api/student/fees/receipt?paymentId=${encodeURIComponent(p.id)}&format=pdf`
                        }
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] bg-white text-[11px] font-semibold text-[#123B5A] hover:bg-[#EEF1F5]"
                      >
                        <Download className="w-3 h-3" />
                        PDF
                      </a>
                    </div>
                  ) : (
                    <span className="text-xs text-[#64748B]">Processing</span>
                  ),
              },
            ]}
            data={payments || []}
            emptyMessage="No payments recorded."
          />
        </Card>
      </div>

      {/* Payment Processing Modal */}
      <FeePaymentModal
        isOpen={isPayModalOpen}
        onClose={() => setIsPayModalOpen(false)}
        invoice={selectedInvoice}
        onPaymentSuccess={handlePaymentSuccess}
      />

      {/* Official Receipt Viewer Modal */}
      {activeReceipt && (
        <Modal
          isOpen={!!activeReceipt}
          onClose={() => setActiveReceipt(null)}
          title="Official Fee Payment Receipt"
          subtitle={`Finance & Accounts Division • ${institutionName || "Campus Finance Division"}`}
          maxWidth="md"
          footer={
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={downloadReceipt}
                icon={<Download className="w-4 h-4" />}
              >
                Download Receipt
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={printReceipt}
                icon={<Printer className="w-4 h-4" />}
              >
                Print Receipt
              </Button>
            </div>
          }
        >
          <div className="border border-[#123B5A] rounded-xl p-5 bg-white space-y-4 text-xs">
            <div className="text-center border-b border-[#E2E8F0] pb-3">
              <h3 className="text-base font-bold text-[#123B5A] uppercase">{activeReceipt.institution?.name || institutionName}</h3>
              <p className="text-[11px] text-[#64748B]">{activeReceipt.institution?.address || "Institution Finance Office"}</p>
              <Badge variant="success" size="sm" className="mt-1">
                Receipt Number: {activeReceipt.receiptNumber}
              </Badge>
            </div>

            <div className="space-y-2 py-2">
              <div className="flex justify-between">
                <span className="text-[#64748B]">Payment Date:</span>
                <span className="font-semibold">{new Date(activeReceipt.verifiedAt).toLocaleString()}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#64748B]">Description:</span>
                <span className="font-semibold">{activeReceipt.invoiceTitle}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#64748B]">Payment Mode:</span>
                <span className="font-semibold">{activeReceipt.paymentMode}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#64748B]">Gateway Reference:</span>
                <span className="font-mono text-[11px]">{activeReceipt.transactionRef}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#64748B]">Invoice Number:</span>
                <span className="font-semibold">{activeReceipt.invoiceNumber}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#64748B]">Financial Year:</span>
                <span className="font-semibold">{activeReceipt.financialYear}</span>
              </div>
              <div className="flex justify-between border-t border-[#E2E8F0] pt-2 text-sm font-bold text-[#123B5A]">
                <span>Total Amount Paid:</span>
                <span>₹{activeReceipt.amountPaid.toLocaleString()}</span>
              </div>
              {activeReceipt.amountInWords && (
                <div className="text-[11px] text-[#475569] bg-slate-50 p-2 rounded border border-[#E2E8F0]">
                  <span className="font-semibold">Amount in Words:</span> {activeReceipt.amountInWords}
                </div>
              )}
            </div>
            <iframe
              title="Fee receipt preview"
              src={`/api/student/fees/receipt?paymentId=${encodeURIComponent(activeReceipt.paymentId)}&format=html`}
              className="w-full h-[520px] border border-[#CBD5E1] rounded bg-white"
            />

            <div className="p-2.5 bg-slate-50 border border-[#E2E8F0] rounded text-[10px] text-[#64748B] text-center">
              This is a computer-generated institutional fee receipt verified by the backend finance ledger. No signature required.
            </div>
          </div>
        </Modal>
      )}
    </PortalLayout>
  );
}
