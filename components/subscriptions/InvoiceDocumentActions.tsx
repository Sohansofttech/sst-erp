"use client";

import { useState } from "react";
import Link from "next/link";
import { Download, Eye } from "lucide-react";

export function InvoiceDocumentActions({
  invoiceId,
  invoiceNumber,
  canDownload = false,
  disabled = false,
}: {
  invoiceId: string;
  invoiceNumber: string;
  canDownload?: boolean;
  disabled?: boolean;
}) {
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");

  async function downloadPdf() {
    if (disabled || !canDownload || downloading) return;
    setDownloading(true);
    setError("");
    try {
      const response = await fetch(`/api/super-admin/invoices/${encodeURIComponent(invoiceId)}/pdf`, {
        credentials: "same-origin",
        cache: "no-store",
      });
      if (!response.ok) {
        const body: unknown = await response.json().catch(() => null);
        const message = body && typeof body === "object" && "error" in body && typeof body.error === "string"
          ? body.error
          : "The invoice PDF could not be downloaded.";
        throw new Error(message);
      }
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      const contentDisposition = response.headers.get("content-disposition") ?? "";
      const filename = contentDisposition.match(/filename="([^"]+)"/)?.[1]
        ?? `invoice-${invoiceNumber.replace(/[^A-Za-z0-9_-]/g, "-")}.pdf`;
      anchor.href = objectUrl;
      anchor.download = filename;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } catch (downloadError) {
      setError(downloadError instanceof Error ? downloadError.message : "The invoice PDF could not be downloaded.");
    } finally {
      setDownloading(false);
    }
  }

  return <div className="sc-invoice-actions-wrap">
    <div className="sc-invoice-actions">
      {disabled ? <span className="sc-invoice-action sc-invoice-action-disabled"><Eye aria-hidden="true" size={15} /> View / print</span> : <Link
        className="sc-invoice-action sc-invoice-action-primary"
        href={`/subscriptions/invoices/${encodeURIComponent(invoiceId)}`}
        tabIndex={disabled ? -1 : undefined}
      ><Eye aria-hidden="true" size={15} /> View / print</Link>}
      {canDownload && <button
        aria-busy={downloading}
        className="sc-invoice-action sc-invoice-action-secondary"
        disabled={disabled || downloading}
        onClick={downloadPdf}
        type="button"
      ><Download aria-hidden="true" size={15} /> {downloading ? "Preparing PDF…" : "Download PDF"}</button>}
    </div>
    {error && <span className="sc-invoice-action-error" role="alert">{error}</span>}
  </div>;
}
