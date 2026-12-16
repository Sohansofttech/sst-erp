import "server-only";
import PDFDocument from "pdfkit";

export type BillingPdfField = { label: string; value: string };

export function buildBillingPdf(title: string, reference: string, fields: BillingPdfField[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const document = new PDFDocument({
      size: "A4",
      margins: { top: 54, bottom: 54, left: 56, right: 56 },
      info: { Title: `${title} ${reference}`, Author: "SST ERP" },
    });
    const chunks: Buffer[] = [];
    document.on("data", (chunk: Buffer) => chunks.push(chunk));
    document.on("error", reject);
    document.on("end", () => resolve(Buffer.concat(chunks)));

    document.fillColor("#123B5A").fontSize(10).font("Helvetica-Bold").text("SOHAN SOFT TECH", { characterSpacing: 1.1 });
    document.moveDown(0.45);
    document.fillColor("#1f2937").fontSize(24).font("Helvetica-Bold").text(title);
    document.moveDown(0.25);
    document.fillColor("#64748b").fontSize(10).font("Helvetica").text(reference);
    document.moveDown(1.1);
    document.strokeColor("#dbe2ea").moveTo(56, document.y).lineTo(539, document.y).stroke();
    document.moveDown(1);

    const labelX = 56;
    const valueX = 205;
    const rowWidth = 330;
    for (const field of fields) {
      const rowStart = document.y;
      document.fillColor("#64748b").fontSize(10).font("Helvetica").text(field.label, labelX, rowStart, { width: 135 });
      document.fillColor("#1f2937").fontSize(10).font("Helvetica-Bold").text(field.value || "Not recorded", valueX, rowStart, { width: rowWidth });
      document.y = Math.max(document.y, rowStart + 25);
      document.strokeColor("#eef1f5").moveTo(labelX, document.y).lineTo(539, document.y).stroke();
      document.moveDown(0.55);
      if (document.y > 730) document.addPage();
    }

    document.moveDown(1.5);
    document.fillColor("#64748b").fontSize(8).font("Helvetica").text(
      "Generated from persisted SST ERP billing records. This document does not change the underlying invoice or payment status.",
      56,
      document.y,
      { width: 483, align: "left" },
    );
    document.end();
  });
}
