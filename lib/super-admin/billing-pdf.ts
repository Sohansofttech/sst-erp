import "server-only";
import fs from "node:fs";
import path from "node:path";
import PDFDocument from "pdfkit";

export type BillingPdfField = { label: string; value: string };

const left = 48;
const right = 547;
const contentWidth = right - left;
const bottom = 785;
const regularFontPath = path.join(process.cwd(), "node_modules/next/dist/compiled/@vercel/og/Geist-Regular.ttf");
const logoPath = path.join(process.cwd(), "public/sohan_logo_pdf.png");

function amountField(label: string) {
  return ["Subtotal", "Tax", "Total", "Amount received"].includes(label);
}

export function buildBillingPdf(title: string, reference: string, fields: BillingPdfField[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const document = new PDFDocument({
      size: "A4",
      margins: { top: 48, bottom: 52, left, right: 48 },
      bufferPages: true,
      info: { Title: `${title} ${reference}`, Author: "Sohan Soft Tech" },
    });
    const chunks: Buffer[] = [];
    document.on("data", (chunk: Buffer) => chunks.push(chunk));
    document.on("error", reject);
    document.on("end", () => resolve(Buffer.concat(chunks)));

    const fontAvailable = fs.existsSync(regularFontPath);
    if (fontAvailable) document.registerFont("SSTSans", regularFontPath);
    const font = fontAvailable ? "SSTSans" : "Helvetica";
    const setFont = (size: number) => document.font(font).fontSize(size);
    const ensureSpace = (height: number) => {
      if (document.y + height <= bottom) return;
      document.addPage();
      document.y = 48;
      setFont(9).fillColor("#64748b").text("SOHAN SOFT TECH · BILLING DOCUMENT (CONTINUED)", left, document.y, { width: contentWidth });
      document.moveDown(1.2);
    };
    const drawSectionHeading = (text: string) => {
      ensureSpace(38);
      document.moveDown(0.7);
      setFont(10).fillColor("#123B5A").text(text.toUpperCase(), left, document.y, { characterSpacing: 0.5 });
      document.moveDown(0.45);
      document.strokeColor("#e2e8f0").lineWidth(0.7).moveTo(left, document.y).lineTo(right, document.y).stroke();
      document.moveDown(0.7);
    };
    const drawField = (field: BillingPdfField, x: number, y: number, width: number) => {
      const value = field.value?.trim() || "Not recorded";
      setFont(8).fillColor("#64748b").text(field.label.toUpperCase(), x, y, { width, lineBreak: false, ellipsis: true });
      const valueY = y + 13;
      setFont(10).fillColor("#1e293b").text(value, x, valueY, { width, lineGap: 2 });
      return document.heightOfString(value, { width, lineGap: 2 }) + 18;
    };

    // Header uses the checked-in SST logo. Do not add unverified company address or tax IDs.
    if (fs.existsSync(logoPath)) {
      document.image(logoPath, left, 42, { fit: [46, 46], align: "center", valign: "center" });
    }
    setFont(15).fillColor("#123B5A").text("SOHAN SOFT TECH", left + 58, 47, { width: 280 });
    setFont(9).fillColor("#64748b").text("SST ERP · https://ssterp.in", left + 58, 69, { width: 300 });
    document.fillColor("#f5a000").rect(left, 101, contentWidth, 3).fill();

    const statusField = fields.find(({ label }) => /(?:payment )?status/i.test(label));
    const status = statusField?.value?.toUpperCase() ?? "";
    setFont(20).fillColor("#123B5A").text(title.toUpperCase(), left, 122, { width: 335 });
    setFont(9).fillColor("#64748b").text(reference, left, 151, { width: 335 });
    if (status) {
      const badgeWidth = Math.min(150, Math.max(70, status.length * 6.4 + 22));
      const badgeX = right - badgeWidth;
      document.roundedRect(badgeX, 124, badgeWidth, 24, 6).fill(status === "SUCCEEDED" || status === "PAID" ? "#e9f7ef" : "#fff4dc");
      setFont(8).fillColor(status === "SUCCEEDED" || status === "PAID" ? "#166534" : "#92400e").text(status, badgeX + 8, 132, { width: badgeWidth - 16, align: "center" });
    }

    const moneyFields = fields.filter(({ label }) => amountField(label));
    const details = fields.filter(({ label }) => !amountField(label) && !/(?:payment )?status/i.test(label));
    drawSectionHeading(title.toLowerCase().includes("receipt") ? "Receipt details" : "Invoice details");
    for (let index = 0; index < details.length;) {
      const first = details[index];
      const isFullWidth = /address|description/i.test(first.label);
      const second = !isFullWidth ? details[index + 1] : undefined;
      const fieldHeight = (field: BillingPdfField, width: number) => {
        const value = field.value?.trim() || "Not recorded";
        setFont(10);
        return document.heightOfString(value, { width, lineGap: 2 }) + 18;
      };
      const rowHeight = Math.max(fieldHeight(first, isFullWidth ? contentWidth : 236), second ? fieldHeight(second, 236) : 0, 34);
      ensureSpace(rowHeight + 10);
      const y = document.y;
      drawField(first, left, y, isFullWidth ? contentWidth : 236);
      if (second) drawField(second, left + 263, y, 236);
      document.y = y + rowHeight + 8;
      index += second ? 2 : 1;
    }

    if (moneyFields.length) {
      drawSectionHeading(title.toLowerCase().includes("receipt") ? "Payment received" : "Amount summary");
      const summaryHeight = moneyFields.length * 29 + 18;
      ensureSpace(summaryHeight);
      const summaryTop = document.y;
      document.roundedRect(left, summaryTop, contentWidth, summaryHeight, 8).fill("#f8fafc");
      let lineY = summaryTop + 12;
      for (const field of moneyFields) {
        const isTotal = field.label === "Total" || field.label === "Amount received";
        if (isTotal) {
          document.roundedRect(left + 8, lineY - 4, contentWidth - 16, 31, 5).fill("#123B5A");
          setFont(11).fillColor("#ffffff").text(field.label, left + 18, lineY + 4, { width: 260 });
          setFont(12).fillColor("#ffffff").text(field.value, right - 145, lineY + 3, { width: 125, align: "right" });
        } else {
          setFont(9).fillColor("#475569").text(field.label, left + 15, lineY + 3, { width: 260 });
          setFont(10).fillColor("#1e293b").text(field.value, right - 145, lineY + 3, { width: 125, align: "right" });
        }
        lineY += 29;
      }
      document.y = summaryTop + summaryHeight + 16;
    }

    ensureSpace(45);
    document.strokeColor("#e2e8f0").lineWidth(0.7).moveTo(left, document.y).lineTo(right, document.y).stroke();
    document.moveDown(0.8);
    setFont(8).fillColor("#64748b").text(
      "Generated from persisted SST ERP billing records. This document does not change the underlying invoice or payment status.",
      left,
      document.y,
      { width: contentWidth, lineGap: 2 },
    );
    document.end();
  });
}
