"use client";

import { Printer } from "lucide-react";

export function PrintDocumentButton() {
  return <button className="sc-button sc-button-primary sc-print-document" onClick={() => window.print()} type="button"> <Printer size={15} /> Print invoice</button>;
}
