"use client";

import Link from "next/link";
import { Eye } from "lucide-react";

export function InvoiceDocumentActions({
  invoiceId,
  disabled = false,
}: {
  invoiceId: string;
  disabled?: boolean;
}) {
  return <div className="sc-invoice-actions-wrap">
    <div className="sc-invoice-actions">
      {disabled ? <span className="sc-invoice-action sc-invoice-action-disabled"><Eye aria-hidden="true" size={15} /> View / print</span> : <Link
        className="sc-invoice-action sc-invoice-action-primary"
        href={`/subscriptions/invoices/${encodeURIComponent(invoiceId)}`}
        tabIndex={disabled ? -1 : undefined}
      ><Eye aria-hidden="true" size={15} /> View / print</Link>}
    </div>
  </div>;
}
