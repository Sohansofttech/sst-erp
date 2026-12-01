import { NextRequest, NextResponse } from "next/server";
import { getAuthErrorStatus, requireAuth } from "@/lib/auth/session";
import { authorizeStudentOrParentAccess } from "@/lib/security/authorize";
import db from "@/lib/db";
function financialYear(date: Date) {
  const y = date.getFullYear();
  const start = date.getMonth() >= 3 ? y : y - 1;
  return `${start}-${String(start + 1).slice(-2)}`;
}

function amountInWords(amount: number) {
  const ones = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
  const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
  const twoDigits = (n: number) => n < 20 ? ones[n] : `${tens[Math.floor(n / 10)]}${n % 10 ? ` ${ones[n % 10]}` : ""}`;
  const threeDigits = (n: number) => n >= 100 ? `${ones[Math.floor(n / 100)]} Hundred${n % 100 ? " " : ""}${twoDigits(n % 100)}` : twoDigits(n);
  const whole = Math.floor(amount);
  const paise = Math.round((amount - whole) * 100);
  if (whole === 0) return "Zero Rupees";
  let result = "";
  const crore = Math.floor(whole / 10000000);
  const lakh = Math.floor((whole % 10000000) / 100000);
  const thousand = Math.floor((whole % 100000) / 1000);
  const remainder = whole % 1000;
  if (crore) result += `${threeDigits(crore)} Crore `;
  if (lakh) result += `${threeDigits(lakh)} Lakh `;
  if (thousand) result += `${threeDigits(thousand)} Thousand `;
  if (remainder) result += threeDigits(remainder);
  return `Rupees ${result.trim()}${paise ? ` and ${twoDigits(paise)} Paise` : ""} Only`;
}

function escapeHtml(value: unknown) {
  return String(value ?? "").replace(/[&<>"']/g, (char) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[char]!)
  );
}

async function fetchLogoBuffer(url: string | null) {
  if (!url || !/^https?:\/\//i.test(url)) return null;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (!response.ok) return null;
    const contentType = response.headers.get("content-type") || "";
    if (!contentType.startsWith("image/")) return null;
    return Buffer.from(await response.arrayBuffer());
  } catch {
    return null;
  }
}

export async function GET(req: NextRequest) {
  try {
    const session = await requireAuth(req);
    const url = new URL(req.url);
    const receiptNumber = url.searchParams.get("receiptNumber");
    const paymentId = url.searchParams.get("paymentId");
    const format = url.searchParams.get("format") || "json";
    const requestedStudentId = url.searchParams.get("studentId") || session.studentId || session.activeChildId;

    if (!requestedStudentId) {
      return NextResponse.json({ success: false, error: "Missing student ID" }, { status: 400 });
    }

    const { studentId } = await authorizeStudentOrParentAccess(session, requestedStudentId);

    if (!receiptNumber && !paymentId) {
      return NextResponse.json(
        { success: false, error: "Receipt number or payment ID is required." },
        { status: 400 }
      );
    }

    const receipt = await db.feeReceipt.findFirst({
      where: {
        institutionId: session.institutionId,
        ...(receiptNumber ? { receiptNumber } : {}),
        ...(paymentId ? { feePaymentId: paymentId } : {}),
      },
      include: {
        feePayment: {
          include: {
            invoice: {
              select: {
                invoiceNumber: true,
                title: true,
                totalAmount: true,
                paidAmount: true,
                outstandingAmount: true,
                dueDate: true,
                items: true,
              },
            },
            student: {
              select: {
                id: true,
                fullName: true,
                rollNumber: true,
                admissionNumber: true,
                currentAcademicYear: { select: { name: true } },
                currentCourse: { select: { name: true } },
                currentClass: { select: { name: true } },
              },
            },
          },
        },
      },
    });

    if (!receipt) {
      return NextResponse.json({ success: false, error: "Receipt not found." }, { status: 404 });
    }

    // Security: Student must own the receipt
    if (receipt.feePayment.studentId !== studentId) {
      return NextResponse.json(
        { success: false, error: "Unauthorized access to payment receipt." },
        { status: 403 }
      );
    }

    if (
      receipt.feePayment.status !== "SUCCESS" ||
      !receipt.feePayment.backendVerified ||
      !receipt.feePayment.verifiedAt
    ) {
      return NextResponse.json(
        { success: false, error: "Payment not verified. A paid receipt cannot be issued." },
        { status: 409 }
      );
    }

    const institution = await db.institution.findUnique({
      where: { id: session.institutionId },
      select: {
        id: true,
        name: true,
        code: true,
        address: true,
        city: true,
        state: true,
        country: true,
        phone: true,
        email: true,
        website: true,
        logoUrl: true,
      },
    });

    let platformInstitution: any = null;
    let platformBranding: any = null;
    try {
      platformInstitution = await db.platformInstitution.findUnique({
        where: { id: session.institutionId },
        select: {
          name: true, code: true, address: true, city: true, state: true,
          country: true, phone: true, email: true, website: true,
        },
      });
      platformBranding = await db.institutionBranding.findUnique({
        where: { institutionId: session.institutionId },
        select: { displayName: true, logoUrl: true },
      });
    } catch {}

    if (!institution && !platformInstitution) {
      return NextResponse.json(
        { success: false, error: "Institution branding information is missing." },
        { status: 422 }
      );
    }

    const branding = {
      name: platformBranding?.displayName || institution?.name || platformInstitution?.name,
      code: institution?.code || platformInstitution?.code || null,
      address: institution?.address || platformInstitution?.address || null,
      city: institution?.city || platformInstitution?.city || null,
      state: institution?.state || platformInstitution?.state || null,
      country: institution?.country || platformInstitution?.country || "India",
      phone: institution?.phone || platformInstitution?.phone || null,
      email: institution?.email || platformInstitution?.email || null,
      website: institution?.website || platformInstitution?.website || null,
      logoUrl: platformBranding?.logoUrl || institution?.logoUrl || null,
    };

    const student = receipt.feePayment.student;
    const payment = receipt.feePayment;
    const invoice = payment.invoice;
    const issuedDate = receipt.issuedDate;
    const academicYear =
      student.currentAcademicYear?.name ||
      (invoice as any).academicYear?.name ||
      "Current Academic Year";
    const program =
      student.currentCourse?.name ||
      student.currentClass?.name ||
      "Not specified";

    const data = {
      paymentId: payment.id,
      receiptNumber: receipt.receiptNumber,
      issuedDate,
      amountPaid: receipt.amountPaid,
      paymentMode: receipt.paymentMode,
      pdfUrl: receipt.pdfUrl,
      invoiceNumber: invoice.invoiceNumber,
      invoiceTitle: invoice.title,
      transactionRef: payment.transactionRef,
      gatewayOrderId: payment.gatewayOrderId,
      paymentStatus: payment.status,
      verifiedAt: payment.verifiedAt,
      financialYear: financialYear(issuedDate),
      academicYear,
      program,
      feeItems: invoice.items.map((item) => ({ description: item.description, amount: item.amount })),
      totalAmount: invoice.totalAmount,
      remainingBalance: Math.max(0, invoice.outstandingAmount),
      amountInWords: amountInWords(receipt.amountPaid),
      student: {
        fullName: student.fullName || "Student",
        rollNumber: student.rollNumber,
        admissionNumber: student.admissionNumber,
      },
      institution: branding,
      generatedBy: session.fullName || session.name || "Finance Accounts",
    };

    if (format === "html") {
      const printScript = url.searchParams.get("print") === "1"
        ? "<script>window.addEventListener('load',()=>window.print())</script>"
        : "";
      const copyHtml = (copyName: string) => `
        <section class="copy">
          <div class="title-row"><div><div class="institution">${escapeHtml(branding.name)}</div><div class="meta">${escapeHtml([branding.address, branding.city, branding.state].filter(Boolean).join(", "))}</div><div class="meta">${escapeHtml([branding.phone ? `Phone: ${branding.phone}` : "", branding.email ? `Email: ${branding.email}` : "", branding.website ? `Website: ${branding.website}` : ""].filter(Boolean).join(" | "))}</div></div><div class="copy-name">${copyName}</div></div>
          <h1>ACADEMIC FEE RECEIPT</h1>
          <table class="grid"><tr><td><b>Student Name:</b> ${escapeHtml(data.student.fullName)}</td><td><b>Student ID:</b> ${escapeHtml(data.student.admissionNumber)}</td></tr><tr><td><b>Roll / Admission No:</b> ${escapeHtml(data.student.rollNumber)}</td><td><b>Class / Course:</b> ${escapeHtml(data.program)}</td></tr><tr><td><b>Academic Year:</b> ${escapeHtml(data.academicYear)}</td><td><b>Financial Year:</b> ${escapeHtml(data.financialYear)}</td></tr><tr><td><b>Receipt Number:</b> ${escapeHtml(data.receiptNumber)}</td><td><b>Receipt Date:</b> ${new Date(issuedDate).toLocaleDateString("en-IN")}</td></tr><tr><td><b>Invoice Number:</b> ${escapeHtml(data.invoiceNumber)}</td><td><b>Payment Date:</b> ${new Date(payment.verifiedAt!).toLocaleDateString("en-IN")}</td></tr></table>
          <table class="fees"><thead><tr><th>Fee Particulars</th><th>Amount (INR)</th></tr></thead><tbody>${invoice.items.map((item) => `<tr><td>${escapeHtml(item.description)}</td><td>${item.amount.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td></tr>`).join("") || "<tr><td>Fee payment</td><td></td></tr>"}</tbody><tfoot><tr><td>Total Invoice Amount</td><td>${invoice.totalAmount.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td></tr><tr><td>Amount Paid</td><td>₹${receipt.amountPaid.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td></tr><tr><td>Remaining Balance</td><td>₹${Math.max(0, invoice.outstandingAmount).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td></tr></tfoot></table>
          <p class="words"><b>Amount in Words:</b> ${escapeHtml(data.amountInWords)}</p>
          <table class="grid payment"><tr><td><b>Payment Mode:</b> ${escapeHtml(data.paymentMode)}</td><td><b>Payment Reference:</b> ${escapeHtml(data.transactionRef)}</td></tr><tr><td><b>Gateway Transaction ID:</b> ${escapeHtml(data.transactionRef)}</td><td><b>Payment Status:</b> Verified / Paid</td></tr></table>
          <div class="footer"><span>Generated by: ${escapeHtml(data.generatedBy)}</span><span>Institution stamp / authorised signatory</span></div>
        </section>`;
      const html = `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(receipt.receiptNumber)}</title><style>@page{size:A4;margin:10mm}.page{width:190mm}.copy{height:135mm;border:1.5px solid #1f2937;padding:6mm;box-sizing:border-box;font-family:Arial,sans-serif;font-size:9pt}.copy+.cut+.copy{margin-top:0}.cut{height:14mm;border-top:1px dashed #111;text-align:right;line-height:14mm;font-size:9pt}.title-row{display:flex;justify-content:space-between;border-bottom:1px solid #475569;padding-bottom:3mm}.institution{font-size:15pt;font-weight:bold}.meta{font-size:7.5pt;margin-top:1mm}.copy-name{font-weight:bold;border:1px solid #334155;padding:2mm;height:fit-content}.copy h1{text-align:center;font-size:13pt;margin:3mm 0}table{border-collapse:collapse;width:100%}.grid td{border:1px solid #94a3b8;padding:1.5mm;width:50%}.fees{margin-top:3mm}.fees th,.fees td{border:1px solid #94a3b8;padding:1.5mm}.fees th{background:#eef2f7}.fees th:last-child,.fees td:last-child{text-align:right}.fees tfoot td{font-weight:bold}.words{border:1px solid #94a3b8;padding:1.5mm}.payment{margin-top:2mm}.footer{display:flex;justify-content:space-between;margin-top:5mm;border-top:1px solid #94a3b8;padding-top:2mm}</style></head><body><main class="page">${copyHtml("FIRST COPY: COLLEGE COPY")}<div class="cut">✂ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ CUT LINE ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─</div>${copyHtml("SECOND COPY: STUDENT COPY")}</main>${printScript}</body></html>`;
      return new NextResponse(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store" } });
    }

    if (format === "pdf") {
      const { default: PDFDocument } = await import("pdfkit");
      const logo = await fetchLogoBuffer(branding.logoUrl);
      const doc = new PDFDocument({ size: "A4", margin: 40, info: { Title: `Fee Receipt ${receipt.receiptNumber}`, Author: branding.name } });
      const chunks: Buffer[] = [];
      doc.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
      const completed = new Promise<Buffer>((resolve, reject) => {
        doc.on("end", () => resolve(Buffer.concat(chunks)));
        doc.on("error", reject);
      });

      const drawCopy = (copyName: string, top: number) => {
        const left = 40;
        const width = 515;
        doc.save();
        doc.rect(left, top, width, 355).stroke();
        let y = top + 12;
        if (logo) {
          try {
            doc.image(logo, left + 12, y, { fit: [48, 48] });
          } catch {}
        }
        doc.font("Helvetica-Bold").fontSize(14).text(branding.name, left + (logo ? 68 : 12), y, { width: width - (logo ? 170 : 130), align: "center" });
        doc.font("Helvetica").fontSize(8);
        const address = [branding.address, branding.city, branding.state, branding.country].filter(Boolean).join(", ");
        doc.text(address, left + (logo ? 68 : 12), y + 18, { width: width - (logo ? 170 : 130), align: "center" });
        const contact = [branding.phone ? `Phone: ${branding.phone}` : "", branding.email ? `Email: ${branding.email}` : "", branding.website ? branding.website : ""].filter(Boolean).join("  |  ");
        doc.text(contact, left + (logo ? 68 : 12), y + 32, { width: width - (logo ? 170 : 130), align: "center" });
        doc.font("Helvetica-Bold").fontSize(9).text(copyName, left + width - 145, y + 4, { width: 133, align: "right" });
        y += 58;
        doc.font("Helvetica-Bold").fontSize(12).text("ACADEMIC FEE / FEE RECEIPT", left, y, { width, align: "center" });
        y += 20;

        const labelValue = (label: string, value: string, x: number, yy: number, w: number) => {
          doc.font("Helvetica-Bold").fontSize(8).text(`${label}:`, x, yy, { continued: true, width: 75 });
          doc.font("Helvetica").text(` ${value}`, { width: w - 75 });
        };
        const rowH = 18;
        doc.rect(left, y, width, rowH * 5).stroke();
        const mid = left + width / 2;
        const rows = [
          ["Student Name", data.student.fullName, "Student ID / Admission No.", data.student.admissionNumber],
          ["Roll / Admission No.", data.student.rollNumber, "Class / Course / Program", data.program],
          ["Academic Year", data.academicYear, "Financial Year", data.financialYear],
          ["Receipt Number", data.receiptNumber, "Receipt Date", issuedDate.toLocaleDateString("en-IN")],
          ["Invoice Number", data.invoiceNumber, "Payment Date", payment.verifiedAt!.toLocaleDateString("en-IN")],
        ];
        rows.forEach((row, i) => {
          const yy = y + i * rowH;
          if (i > 0) doc.moveTo(left, yy).lineTo(left + width, yy).stroke();
          doc.moveTo(mid, yy).lineTo(mid, yy + rowH).stroke();
          labelValue(row[0], row[1], left + 5, yy + 5, width / 2 - 10);
          labelValue(row[2], row[3], mid + 5, yy + 5, width / 2 - 10);
        });
        y += rowH * 5 + 8;

        doc.rect(left, y, width, 62).stroke();
        doc.rect(left, y, width * 0.78, 18).fillAndStroke("#E9EEF3", "#1f2937");
        doc.rect(left + width * 0.78, y, width * 0.22, 18).fillAndStroke("#E9EEF3", "#1f2937");
        doc.fillColor("#000").font("Helvetica-Bold").fontSize(8).text("Fee Particulars", left + 5, y + 5);
        doc.text("Amount (INR)", left + width - 70, y + 5);
        let fy = y + 20;
        for (const item of invoice.items) {
          doc.font("Helvetica").fontSize(8).text(item.description, left + 5, fy, { width: width * 0.78 - 10 });
          doc.text(item.amount.toLocaleString("en-IN", { minimumFractionDigits: 2 }), left + width * 0.78 + 5, fy, { width: width * 0.22 - 10, align: "right" });
          fy += 12;
        }
        if (!invoice.items.length) {
          doc.font("Helvetica").text(invoice.title, left + 5, fy);
          fy += 12;
        }
        doc.font("Helvetica-Bold").text("Total Amount", left + 5, y + 48);
        doc.text(invoice.totalAmount.toLocaleString("en-IN", { minimumFractionDigits: 2 }), left + width - 75, y + 48, { align: "right", width: 65 });
        y += 66;
        doc.rect(left, y, width, 22).stroke();
        doc.font("Helvetica-Bold").fontSize(8).text("Amount in Words:", left + 5, y + 7, { continued: true });
        doc.font("Helvetica").text(` ${data.amountInWords}`, { width: width - 100 });
        y += 26;
        doc.rect(left, y, width, 36).stroke();
        doc.moveTo(mid, y).lineTo(mid, y + 36).stroke();
        labelValue("Payment Mode", data.paymentMode, left + 5, y + 6, width / 2 - 10);
        labelValue("Amount Paid", `INR ${receipt.amountPaid.toLocaleString("en-IN", { minimumFractionDigits: 2 })}`, left + 5, y + 20, width / 2 - 10);
        labelValue("Payment Reference", data.transactionRef, mid + 5, y + 6, width / 2 - 10);
        labelValue("Gateway Transaction ID", data.transactionRef, mid + 5, y + 20, width / 2 - 10);
        y += 40;
        doc.font("Helvetica").fontSize(7).text(`Generated by: ${data.generatedBy}`, left + 5, y);
        doc.text("Institution stamp / authorised signatory", left + width - 175, y, { width: 170, align: "right" });
        doc.restore();
      };

      drawCopy("FIRST COPY: COLLEGE COPY", 40);
      doc.moveTo(40, 407).lineTo(555, 407).dash(3, { space: 3 }).stroke().undash();
      doc.font("Helvetica").fontSize(8).text("✂  CUT LINE", 245, 400);
      drawCopy("SECOND COPY: STUDENT COPY", 415);
      doc.end();
      const pdf = await completed;
      return new NextResponse(pdf as unknown as BodyInit, {
        status: 200,
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `inline; filename="${receipt.receiptNumber}.pdf"`,
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }

    return NextResponse.json({
      success: true,
      data,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || "Failed to retrieve receipt." },
      { status: getAuthErrorStatus(err) ?? 500 }
    );
  }
}
