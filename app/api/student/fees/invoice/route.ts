import { NextRequest, NextResponse } from "next/server";
import { getAuthErrorStatus, requireAuth } from "@/lib/auth/session";
import { authorizeStudentOrParentAccess } from "@/lib/security/authorize";
import db from "@/lib/db";
import { amountInWordsINR } from "@/lib/utils/student-portal";

function escapeHtml(value: unknown) {
  return String(value ?? "").replace(/[&<>"']/g, (char) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[char]!)
  );
}

export async function GET(req: NextRequest) {
  try {
    const session = await requireAuth(req);
    const url = new URL(req.url);
    const invoiceId = url.searchParams.get("invoiceId");
    const invoiceNumber = url.searchParams.get("invoiceNumber");
    const format = url.searchParams.get("format") || "json";
    let requestedStudentId =
      url.searchParams.get("studentId") || session.studentId || session.activeChildId;

    if (!requestedStudentId && session.role === "STUDENT") {
      const studentRec = await db.student.findFirst({
        where: { userId: session.userId, institutionId: session.institutionId },
        select: { id: true },
      });
      if (studentRec) {
        requestedStudentId = studentRec.id;
        session.studentId = studentRec.id;
      }
    }

    if (!requestedStudentId) {
      return NextResponse.json({ success: false, error: "Missing student ID" }, { status: 400 });
    }

    const { studentId } = await authorizeStudentOrParentAccess(session, requestedStudentId);

    if (!invoiceId && !invoiceNumber) {
      return NextResponse.json(
        { success: false, error: "Invoice ID or invoice number is required." },
        { status: 400 }
      );
    }

    const invoice = await db.feeInvoice.findFirst({
      where: {
        institutionId: session.institutionId,
        ...(invoiceId ? { id: invoiceId } : {}),
        ...(invoiceNumber ? { invoiceNumber } : {}),
      },
      include: {
        items: true,
        enrollment: {
          include: {
            academicYear: { select: { name: true } },
            course: { select: { name: true, code: true } },
            class: { select: { name: true } },
          },
        },
        student: {
          select: {
            id: true,
            fullName: true,
            rollNumber: true,
            admissionNumber: true,
            currentSection: true,
            currentAcademicYear: { select: { name: true } },
            currentCourse: { select: { name: true, code: true } },
            currentClass: { select: { name: true } },
          },
        },
      },
    });

    if (!invoice) {
      return NextResponse.json({ success: false, error: "Fee invoice not found." }, { status: 404 });
    }

    if (invoice.studentId !== studentId || invoice.institutionId !== session.institutionId) {
      return NextResponse.json(
        { success: false, error: "Unauthorized access to fee invoice." },
        { status: 403 }
      );
    }

    const institution = await db.institution.findUnique({
      where: { id: session.institutionId },
      select: {
        name: true,
        code: true,
        address: true,
        city: true,
        state: true,
        country: true,
        phone: true,
        email: true,
        website: true,
      },
    });

    const student = invoice.student;
    const academicYear =
      invoice.enrollment?.academicYear?.name ||
      student.currentAcademicYear?.name ||
      "Current Academic Year";
    const program =
      invoice.enrollment?.course?.name ||
      student.currentCourse?.name ||
      invoice.enrollment?.class?.name ||
      student.currentClass?.name ||
      "Academic Program";

    const data = {
      id: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      title: invoice.title,
      totalAmount: invoice.totalAmount,
      paidAmount: invoice.paidAmount,
      outstandingAmount: Math.max(0, invoice.outstandingAmount),
      dueDate: invoice.dueDate,
      status: invoice.status,
      amountInWords: amountInWordsINR(invoice.totalAmount),
      academicYear,
      program,
      items: invoice.items.map((item) => ({
        id: item.id,
        description: item.description,
        amount: item.amount,
      })),
      student: {
        fullName: student.fullName || "Student",
        rollNumber: student.rollNumber || "Not updated",
        admissionNumber: student.admissionNumber || "Not updated",
      },
      institution: {
        name: institution?.name || session.institutionName || "Institution",
        address: [institution?.address, institution?.city, institution?.state, institution?.country]
          .filter(Boolean)
          .join(", "),
        phone: institution?.phone || null,
        email: institution?.email || null,
      },
    };

    if (format === "html") {
      const html = `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(
        data.invoiceNumber
      )}</title><style>body{font-family:Arial,sans-serif;padding:24px;color:#0f172a}h1{font-size:18px;margin:0 0 4px}table{width:100%;border-collapse:collapse;margin-top:14px}th,td{border:1px solid #cbd5e1;padding:8px;font-size:12px}th{background:#f1f5f9;text-align:left}.right{text-align:right}.meta{font-size:12px;color:#475569}</style></head><body><h1>${escapeHtml(
        data.institution.name
      )}</h1><div class="meta">${escapeHtml(
        data.institution.address
      )}</div><hr/><h2>FEE INVOICE — ${escapeHtml(
        data.invoiceNumber
      )}</h2><table><tr><td><b>Student:</b> ${escapeHtml(
        data.student.fullName
      )}</td><td><b>Admission / SATS No:</b> ${escapeHtml(
        data.student.admissionNumber
      )}</td></tr><tr><td><b>Course / Program:</b> ${escapeHtml(
        data.program
      )}</td><td><b>Academic Year:</b> ${escapeHtml(
        data.academicYear
      )}</td></tr><tr><td><b>Due Date:</b> ${new Date(data.dueDate).toLocaleDateString(
        "en-IN"
      )}</td><td><b>Status:</b> ${escapeHtml(
        data.status
      )}</td></tr></table><table><thead><tr><th>Description</th><th class="right">Amount (INR)</th></tr></thead><tbody>${
        data.items
          .map(
            (item) =>
              `<tr><td>${escapeHtml(item.description)}</td><td class="right">${item.amount.toLocaleString(
                "en-IN",
                { minimumFractionDigits: 2 }
              )}</td></tr>`
          )
          .join("") ||
        `<tr><td>${escapeHtml(data.title)}</td><td class="right">${data.totalAmount.toLocaleString(
          "en-IN",
          { minimumFractionDigits: 2 }
        )}</td></tr>`
      }</tbody><tfoot><tr><td><b>Total Invoice Fee</b></td><td class="right"><b>₹${data.totalAmount.toLocaleString(
        "en-IN",
        { minimumFractionDigits: 2 }
      )}</b></td></tr><tr><td>Total Paid</td><td class="right">₹${data.paidAmount.toLocaleString(
        "en-IN",
        { minimumFractionDigits: 2 }
      )}</td></tr><tr><td><b>Outstanding Balance</b></td><td class="right"><b>₹${data.outstandingAmount.toLocaleString(
        "en-IN",
        { minimumFractionDigits: 2 }
      )}</b></td></tr></tfoot></table><p class="meta"><b>Total in Words:</b> ${escapeHtml(
        data.amountInWords
      )}</p></body></html>`;

      return new NextResponse(html, {
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "private, no-store",
        },
      });
    }

    if (format === "pdf") {
      const { default: PDFDocument } = await import("pdfkit");
      const doc = new PDFDocument({
        size: "A4",
        margin: 44,
        info: { Title: `Fee Invoice ${data.invoiceNumber}`, Author: data.institution.name },
      });
      const chunks: Buffer[] = [];
      doc.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
      const completed = new Promise<Buffer>((resolve, reject) => {
        doc.on("end", () => resolve(Buffer.concat(chunks)));
        doc.on("error", reject);
      });

      doc.font("Helvetica-Bold").fontSize(16).text(data.institution.name, { align: "center" });
      if (data.institution.address) {
        doc.font("Helvetica").fontSize(9).text(data.institution.address, { align: "center" });
      }
      doc.moveDown(0.8);
      doc.font("Helvetica-Bold").fontSize(13).text(`FEE INVOICE (${data.invoiceNumber})`, {
        align: "center",
      });
      doc.moveDown(0.8);

      doc.font("Helvetica").fontSize(10);
      doc.text(`Student Name: ${data.student.fullName}`);
      doc.text(`Admission / SATS Number: ${data.student.admissionNumber}`);
      doc.text(`Roll Number: ${data.student.rollNumber}`);
      doc.text(`Course / Program: ${data.program}`);
      doc.text(`Academic Year: ${data.academicYear}`);
      doc.text(`Invoice Title: ${data.title}`);
      doc.text(`Due Date: ${new Date(data.dueDate).toLocaleDateString("en-IN")} | Status: ${data.status}`);
      doc.moveDown(0.8);

      doc.font("Helvetica-Bold").text("Fee Breakdown:");
      doc.moveDown(0.3);
      doc.font("Helvetica");
      const itemsToPrint =
        data.items.length > 0 ? data.items : [{ description: data.title, amount: data.totalAmount }];
      for (const item of itemsToPrint) {
        doc.text(
          `- ${item.description}: INR ${Number(item.amount).toLocaleString("en-IN", {
            minimumFractionDigits: 2,
          })}`
        );
      }
      doc.moveDown(0.6);
      doc.font("Helvetica-Bold");
      doc.text(
        `Total Academic Fee: INR ${data.totalAmount.toLocaleString("en-IN", {
          minimumFractionDigits: 2,
        })}`
      );
      doc.text(
        `Amount Paid: INR ${data.paidAmount.toLocaleString("en-IN", {
          minimumFractionDigits: 2,
        })}`
      );
      doc.text(
        `Outstanding Balance: INR ${data.outstandingAmount.toLocaleString("en-IN", {
          minimumFractionDigits: 2,
        })}`
      );
      doc.moveDown(0.4);
      doc.font("Helvetica").fontSize(9).text(`Amount in Words: ${data.amountInWords}`);
      doc.end();

      const pdf = await completed;
      return new NextResponse(pdf as unknown as BodyInit, {
        status: 200,
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `inline; filename="${data.invoiceNumber}.pdf"`,
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }

    return NextResponse.json(
      { success: true, data },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || "Failed to retrieve fee invoice." },
      { status: getAuthErrorStatus(err) ?? 500 }
    );
  }
}
