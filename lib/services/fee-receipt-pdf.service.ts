import db from "@/lib/db";
import { amountInWords } from "@/lib/fees/amount-in-words";
import { resolveInstitutionBranding } from "@/lib/services/institution-branding.service";
import {
  loadReceiptConfig,
  type ReceiptConfigView,
  type ReceiptCopyMode,
} from "@/lib/services/fee-receipt.service";

/**
 * Shared, institution-scoped fee receipt PDF model + renderer used by both the
 * admin receipt download route and the student/parent receipt route.
 */

export interface ReceiptPdfModel {
  institution: {
    id: string;
    name: string;
    code: string | null;
    addressLines: string[];
    city: string | null;
    state: string | null;
    country: string | null;
    phone: string | null;
    email: string | null;
    website: string | null;
    logoUrl: string | null;
    logoBuffer: Buffer | null;
  };
  student: {
    id: string;
    fullName: string;
    admissionNumber: string;
    rollNumber: string;
    studentUniqueId: string | null;
    className: string | null;
    sectionName: string | null;
    courseName: string | null;
    academicYearName: string | null;
    guardianName: string | null;
    guardianPhone: string | null;
    guardianRelationship: string | null;
  };
  invoice: {
    invoiceNumber: string;
    title: string;
    items: Array<{ description: string; amount: number }>;
    totalAmount: number;
    paidAmount: number;
    outstandingAmount: number;
  };
  payment: {
    status: string;
    paymentMode: string;
    transactionRef: string;
    gatewayOrderId: string | null;
    paymentDate: Date | null;
    verifiedAt: Date | null;
    referenceBank: string | null;
    remarks: string | null;
  };
  receipt: {
    receiptNumber: string;
    issuedDate: Date;
    amountPaid: number;
    paymentMode: string;
    copyMode: ReceiptCopyMode;
    amountInWords: string;
    generatedByName: string | null;
  };
  config: ReceiptConfigView;
  signatureBuffer: Buffer | null;
}

export interface ReceiptPdfLookup {
  institutionId: string;
  receiptNumber?: string;
  paymentId?: string;
}

const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

function firstNonEmpty(...values: Array<string | null | undefined>): string | null {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

function decodeBase64Image(value: unknown): Buffer | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const raw = value.replace(/^data:image\/[a-z0-9.+-]+;base64,/i, "").trim();
  if (!raw) return null;
  try {
    const buffer = Buffer.from(raw, "base64");
    return buffer.length > 0 && buffer.length <= MAX_IMAGE_BYTES ? buffer : null;
  } catch {
    return null;
  }
}

async function fetchImageBuffer(url: string | null): Promise<Buffer | null> {
  if (!url || !/^https?:\/\//i.test(url)) return null;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (!response.ok) return null;
    const contentType = response.headers.get("content-type") || "";
    if (!contentType.startsWith("image/")) return null;
    const buffer = Buffer.from(await response.arrayBuffer());
    return buffer.length > 0 && buffer.length <= MAX_IMAGE_BYTES ? buffer : null;
  } catch {
    return null;
  }
}

function studentDisplayName(student: any): string {
  return (
    firstNonEmpty(
      student?.fullName,
      [student?.firstName, student?.lastName].filter(Boolean).join(" ")
    ) || "Student"
  );
}

async function loadLogo(institutionId: string, logoUrl: string | null) {
  if (logoUrl) {
    const fetched = await fetchImageBuffer(logoUrl);
    if (fetched) return fetched;
  }
  // Some institutions only have a stored branding logo; resolveBranding already
  // covers that, so nothing else to do here.
  void institutionId;
  return null;
}

export async function loadReceiptPdfModel(
  lookup: ReceiptPdfLookup
): Promise<ReceiptPdfModel | null> {
  const { institutionId } = lookup;
  if (!lookup.receiptNumber && !lookup.paymentId) return null;

  const where = {
    institutionId,
    ...(lookup.receiptNumber ? { receiptNumber: lookup.receiptNumber } : {}),
    ...(lookup.paymentId ? { feePaymentId: lookup.paymentId } : {}),
  };

  let receipt: any;
  try {
    receipt = (await db.feeReceipt.findFirst({
      where,
      include: {
        institution: true,
        signatureAsset: true,
        feePayment: {
          include: {
            student: {
              include: {
                guardians: { include: { guardian: true } },
                currentAcademicYear: true,
                currentCourse: true,
                currentClass: true,
                currentSectionRel: true,
              },
            },
            invoice: {
              include: {
                items: true,
                academicYear: true,
              },
            },
          },
        },
      },
    })) as any;
  } catch {
    // Stage 1 columns/relations (signature assets, amountInWords, copyMode,
    // generatedByName) may not exist until the migration is applied. Fall back
    // to legacy-safe fields so existing receipts remain downloadable.
    receipt = (await db.feeReceipt.findFirst({
      where,
      select: {
        id: true,
        receiptNumber: true,
        amountPaid: true,
        paymentMode: true,
        issuedDate: true,
        pdfUrl: true,
        institution: true,
        feePayment: {
          select: {
            studentId: true,
            status: true,
            backendVerified: true,
            verifiedAt: true,
            paymentMethod: true,
            transactionRef: true,
            gatewayOrderId: true,
            student: {
              select: {
                id: true,
                fullName: true,
                firstName: true,
                lastName: true,
                admissionNumber: true,
                studentUniqueId: true,
                rollNumber: true,
                currentSection: true,
                currentAcademicYear: { select: { name: true } },
                currentCourse: { select: { name: true } },
                currentClass: { select: { name: true } },
              },
            },
            invoice: {
              select: {
                invoiceNumber: true,
                title: true,
                totalAmount: true,
                paidAmount: true,
                outstandingAmount: true,
                items: true,
              },
            },
          },
        },
      },
    })) as any;
  }

  if (!receipt?.feePayment) return null;

  const payment = receipt.feePayment;
  const student = payment.student || {};
  const invoice = payment.invoice || { items: [] };
  const config = await loadReceiptConfig(institutionId);

  let branding: { displayName: string | null; logoUrl: string | null } = {
    displayName: null,
    logoUrl: null,
  };
  try {
    branding = await resolveInstitutionBranding(
      institutionId,
      receipt.institution?.name || null
    );
  } catch {
    branding = { displayName: null, logoUrl: null };
  }

  let platformInstitution: any = null;
  try {
    if (typeof (db as any).platformInstitution?.findUnique !== "function") {
      throw new Error("platformInstitution model unavailable");
    }
    platformInstitution = await db.platformInstitution.findUnique({
      where: { id: institutionId },
      select: {
        name: true,
        code: true,
        address: true,
        city: true,
        state: true,
        postalCode: true,
        country: true,
        phone: true,
        email: true,
        website: true,
      },
    });
  } catch {
    platformInstitution = null;
  }

  const addressLines = Array.from(
    new Set(
      [
        receipt.institution?.address,
        platformInstitution?.address,
        [receipt.institution?.city, receipt.institution?.state]
          .filter(Boolean)
          .join(", "),
        [platformInstitution?.city, platformInstitution?.state]
          .filter(Boolean)
          .join(", "),
        receipt.institution?.country || platformInstitution?.country,
      ]
        .map((line) => (typeof line === "string" ? line.trim() : ""))
        .filter(Boolean)
    )
  );

  const logoBuffer = await loadLogo(
    institutionId,
    branding.logoUrl || receipt.institution?.logoUrl || null
  );

  let signatureBuffer = decodeBase64Image(receipt.signatureAsset?.imageBase64);
  if (!signatureBuffer && config.defaultSignatureAssetId) {
    try {
      const asset = await db.feeSignatureAsset.findFirst({
        where: {
          id: config.defaultSignatureAssetId,
          institutionId,
          isActive: true,
        },
      });
      signatureBuffer = decodeBase64Image(asset?.imageBase64);
    } catch {
      signatureBuffer = null;
    }
  }

  const guardianLink = Array.isArray(student.guardians)
    ? student.guardians.find((link: any) => link?.guardian) || null
    : null;

  const items = (Array.isArray(invoice.items) ? invoice.items : [])
    .map((item: any) => ({
      description:
        firstNonEmpty(item?.description) || invoice.title || "Fee payment",
      amount: Number(item?.amount || 0),
    }))
    .filter((item: { description: string; amount: number }) => item.amount > 0);

  const academicYearName =
    firstNonEmpty(invoice.academicYear?.name) ||
    firstNonEmpty(student.currentAcademicYear?.name) ||
    null;

  const copyMode: ReceiptCopyMode =
    String(receipt.copyMode || config.defaultCopyMode).toUpperCase() === "SINGLE"
      ? "SINGLE"
      : "DUAL";

  return {
    institution: {
      id: institutionId,
      name:
        branding.displayName ||
        receipt.institution?.name ||
        platformInstitution?.name ||
        "SST ERP",
      code:
        firstNonEmpty(receipt.institution?.code, platformInstitution?.code) ||
        null,
      addressLines,
      city:
        firstNonEmpty(receipt.institution?.city, platformInstitution?.city) ||
        null,
      state:
        firstNonEmpty(receipt.institution?.state, platformInstitution?.state) ||
        null,
      country:
        firstNonEmpty(
          receipt.institution?.country,
          platformInstitution?.country
        ) || null,
      phone:
        firstNonEmpty(
          receipt.institution?.phone,
          platformInstitution?.phone
        ) || null,
      email:
        firstNonEmpty(
          receipt.institution?.email,
          platformInstitution?.email
        ) || null,
      website: firstNonEmpty(platformInstitution?.website) || null,
      logoUrl: branding.logoUrl || receipt.institution?.logoUrl || null,
      logoBuffer,
    },
    student: {
      id: student.id || payment.studentId || "",
      fullName: studentDisplayName(student),
      admissionNumber:
        firstNonEmpty(student.admissionNumber, student.studentUniqueId) || "N/A",
      rollNumber: firstNonEmpty(student.rollNumber) || "N/A",
      studentUniqueId: firstNonEmpty(student.studentUniqueId),
      className: firstNonEmpty(student.currentClass?.name),
      sectionName:
        firstNonEmpty(student.currentSectionRel?.name) ||
        firstNonEmpty(student.currentSection),
      courseName:
        firstNonEmpty(student.currentCourse?.name) ||
        firstNonEmpty(student.currentClass?.name),
      academicYearName,
      guardianName: firstNonEmpty(guardianLink?.guardian?.fullName),
      guardianPhone: firstNonEmpty(guardianLink?.guardian?.phone),
      guardianRelationship: firstNonEmpty(guardianLink?.relationship),
    },
    invoice: {
      invoiceNumber: firstNonEmpty(invoice.invoiceNumber) || "N/A",
      title: firstNonEmpty(invoice.title) || "Fee payment",
      items,
      totalAmount: Number(invoice.totalAmount || 0),
      paidAmount: Number(invoice.paidAmount || 0),
      outstandingAmount: Math.max(0, Number(invoice.outstandingAmount || 0)),
    },
    payment: {
      status: firstNonEmpty(payment.status) || "SUCCESS",
      paymentMode: firstNonEmpty(receipt.paymentMode, payment.paymentMethod) || "N/A",
      transactionRef: firstNonEmpty(payment.transactionRef) || "N/A",
      gatewayOrderId: firstNonEmpty(payment.gatewayOrderId),
      paymentDate: payment.paymentDate ? new Date(payment.paymentDate) : null,
      verifiedAt: payment.verifiedAt ? new Date(payment.verifiedAt) : null,
      referenceBank: firstNonEmpty(payment.referenceBank),
      remarks: firstNonEmpty(payment.remarks),
    },
    receipt: {
      receiptNumber: receipt.receiptNumber,
      issuedDate: new Date(receipt.issuedDate),
      amountPaid: Number(receipt.amountPaid || 0),
      paymentMode: firstNonEmpty(receipt.paymentMode) || "N/A",
      copyMode,
      amountInWords:
        firstNonEmpty(receipt.amountInWords) ||
        amountInWords(Number(receipt.amountPaid || 0)),
      generatedByName: firstNonEmpty(receipt.generatedByName),
    },
    config,
    signatureBuffer,
  };
}

function inr(value: number | null | undefined): string {
  return `INR ${Number(value || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatDate(value: Date | null, withTime = false): string {
  if (!value || Number.isNaN(value.getTime())) return "N/A";
  return withTime
    ? value.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })
    : value.toLocaleDateString("en-IN", { dateStyle: "medium" });
}

function safeText(doc: any, text: string, x: number, y: number, options: any) {
  doc.text(text, x, y, {
    lineBreak: false,
    ellipsis: true,
    ...options,
  });
}

export async function renderFeeReceiptPdf(model: ReceiptPdfModel): Promise<Buffer> {
  const { default: PDFDocument } = await import("pdfkit");

  const doc = new PDFDocument({
    size: "A4",
    margin: 0,
    info: {
      Title: `Fee Receipt ${model.receipt.receiptNumber}`,
      Author: model.institution.name,
      Subject: "Institutional fee payment receipt",
    },
  });

  const chunks: Buffer[] = [];
  doc.on("data", (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
  const completed = new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  const pageWidth = doc.page.width as number;
  const x = 28;
  const width = pageWidth - x * 2;

  const drawCopy = (top: number, height: number, copyLabel: string, compact: boolean) => {
    const bottom = top + height;

    // Subtle PAID watermark (rendered before the content so text stays crisp).
    if (model.config.showWatermark) {
      doc.save();
      doc.fillOpacity(0.12);
      doc.rotate(-32, { origin: [x + width / 2, top + height / 2] });
      doc
        .font("Helvetica-Bold")
        .fontSize(compact ? 54 : 68)
        .fillColor("#0F172A")
        .text("PAID", x, top + height / 2 - 32, {
          width,
          align: "center",
          lineBreak: false,
        });
      doc.restore();
      doc.fillOpacity(1);
    }

    doc.rect(x, top, width, height).lineWidth(1).stroke("#1E293B");

    // Header
    let headerTextX = x + 12;
    const logo = model.institution.logoBuffer;
    if (logo) {
      try {
        doc.image(logo, x + 12, top + 10, { fit: [46, 46] });
        headerTextX = x + 68;
      } catch {
        headerTextX = x + 12;
      }
    }

    doc
      .font("Helvetica-Bold")
      .fontSize(compact ? 13 : 15)
      .fillColor("#123B5A")
      .text(model.institution.name, headerTextX, top + 10, {
        width: width - (headerTextX - x) - 170,
        lineBreak: false,
        ellipsis: true,
      });

    doc.font("Helvetica").fontSize(7).fillColor("#475569");
    let headerY = top + 28;
    for (const line of model.institution.addressLines.slice(0, 2)) {
      safeText(doc, line, headerTextX, headerY, {
        width: width - (headerTextX - x) - 170,
      });
      headerY += 8.5;
    }
    const contact = [model.institution.phone, model.institution.email, model.institution.website]
      .filter(Boolean)
      .join("  |  ");
    if (contact) {
      safeText(doc, contact, headerTextX, headerY, {
        width: width - (headerTextX - x) - 170,
      });
    }

    doc
      .font("Helvetica-Bold")
      .fontSize(7.5)
      .fillColor("#334155")
      .text(copyLabel, x + width - 175, top + 12, {
        width: 163,
        align: "right",
        lineBreak: false,
        ellipsis: true,
      });

    // Heading
    doc
      .font("Helvetica-Bold")
      .fontSize(compact ? 11 : 12.5)
      .fillColor("#0F172A")
      .text(model.config.receiptHeading || "Academic Fee", x, top + 58, {
        width,
        align: "center",
        lineBreak: false,
        ellipsis: true,
      });
    if (model.config.headerSubtitle) {
      doc
        .font("Helvetica")
        .fontSize(7.5)
        .fillColor("#475569")
        .text(model.config.headerSubtitle, x, top + 72, {
          width,
          align: "center",
          lineBreak: false,
          ellipsis: true,
        });
    }

    doc
      .moveTo(x, top + 86)
      .lineTo(x + width, top + 86)
      .stroke("#94A3B8");

    // Detail grid
    const classSection = [model.student.className, model.student.sectionName]
      .filter(Boolean)
      .join(" / ");
    const detailRows: Array<[string, string, string, string]> = [
      [
        "Student Name",
        model.student.fullName,
        "Admission No.",
        model.student.admissionNumber,
      ],
      [
        "Roll No.",
        model.student.rollNumber,
        "Class / Section",
        classSection || "N/A",
      ],
      [
        "Course / Program",
        model.student.courseName || "N/A",
        "Academic Year",
        model.student.academicYearName || "N/A",
      ],
      [
        "Receipt No.",
        model.receipt.receiptNumber,
        "Receipt Date",
        formatDate(model.receipt.issuedDate),
      ],
      [
        "Invoice No.",
        model.invoice.invoiceNumber,
        "Payment Date",
        formatDate(model.payment.verifiedAt || model.payment.paymentDate || model.receipt.issuedDate),
      ],
    ];
    if (!compact && model.student.guardianName) {
      detailRows.push([
        "Guardian",
        model.student.guardianName,
        "Guardian Phone",
        model.student.guardianPhone || "N/A",
      ]);
    }

    const gridTop = top + 92;
    const rowH = 15;
    const gridHeight = detailRows.length * rowH;
    const mid = x + width / 2;
    doc.rect(x, gridTop, width, gridHeight).lineWidth(0.7).stroke("#94A3B8");
    doc
      .moveTo(mid, gridTop)
      .lineTo(mid, gridTop + gridHeight)
      .stroke("#94A3B8");

    detailRows.forEach((row, index) => {
      const rowY = gridTop + index * rowH;
      if (index > 0) {
        doc
          .moveTo(x, rowY)
          .lineTo(x + width, rowY)
          .stroke("#CBD5E1");
      }
      const drawCell = (label: string, value: string, cellX: number) => {
        doc
          .font("Helvetica-Bold")
          .fontSize(6.8)
          .fillColor("#475569")
          .text(`${label}:`, cellX + 4, rowY + 4, {
            width: 62,
            lineBreak: false,
            ellipsis: true,
          });
        doc
          .font("Helvetica")
          .fontSize(7.2)
          .fillColor("#0F172A")
          .text(value, cellX + 64, rowY + 4, {
            width: width / 2 - 70,
            lineBreak: false,
            ellipsis: true,
          });
      };
      drawCell(row[0], row[1], x);
      drawCell(row[2], row[3], mid);
    });

    // Fee particulars table
    let tableTop = gridTop + gridHeight + 7;
    const particularsWidth = width * 0.68;
    const amountWidth = width - particularsWidth;
    const maxItems = compact ? 4 : 9;
    const visibleItems = model.invoice.items.slice(0, maxItems);
    const hiddenCount = model.invoice.items.length - visibleItems.length;
    const itemRows = Math.max(1, visibleItems.length);

    doc
      .rect(x, tableTop, particularsWidth, 14)
      .fillAndStroke("#E9EEF3", "#64748B");
    doc
      .rect(x + particularsWidth, tableTop, amountWidth, 14)
      .fillAndStroke("#E9EEF3", "#64748B");
    doc
      .font("Helvetica-Bold")
      .fontSize(7)
      .fillColor("#0F172A")
      .text("Fee Particulars", x + 5, tableTop + 4, {
        width: particularsWidth - 10,
        lineBreak: false,
      });
    doc
      .font("Helvetica-Bold")
      .fontSize(7)
      .fillColor("#0F172A")
      .text("Amount (INR)", x + particularsWidth + 5, tableTop + 4, {
        width: amountWidth - 10,
        align: "right",
        lineBreak: false,
      });

    let itemY = tableTop + 14;
    for (let i = 0; i < itemRows; i += 1) {
      const item = visibleItems[i];
      doc
        .rect(x, itemY, particularsWidth, 12)
        .lineWidth(0.6)
        .stroke("#CBD5E1");
      doc
        .rect(x + particularsWidth, itemY, amountWidth, 12)
        .lineWidth(0.6)
        .stroke("#CBD5E1");
      const label =
        item?.description ||
        (i === 0
          ? `${model.invoice.title}${hiddenCount > 0 ? ` (+${hiddenCount} more)` : ""}`
          : "");
      doc
        .font("Helvetica")
        .fontSize(7)
        .fillColor("#0F172A")
        .text(label, x + 4, itemY + 3, {
          width: particularsWidth - 8,
          lineBreak: false,
          ellipsis: true,
        });
      doc
        .font("Helvetica")
        .fontSize(7)
        .fillColor("#0F172A")
        .text(item ? inr(item.amount) : "", x + particularsWidth + 4, itemY + 3, {
          width: amountWidth - 8,
          align: "right",
          lineBreak: false,
          ellipsis: true,
        });
      itemY += 12;
    }

    doc
      .rect(x, itemY, particularsWidth, 14)
      .lineWidth(0.6)
      .stroke("#64748B");
    doc
      .rect(x + particularsWidth, itemY, amountWidth, 14)
      .lineWidth(0.6)
      .stroke("#64748B");
    doc
      .font("Helvetica-Bold")
      .fontSize(7)
      .fillColor("#0F172A")
      .text("Total Invoice Amount", x + 4, itemY + 4, {
        width: particularsWidth - 8,
        lineBreak: false,
      });
    doc
      .font("Helvetica-Bold")
      .fontSize(7)
      .fillColor("#0F172A")
      .text(inr(model.invoice.totalAmount), x + particularsWidth + 4, itemY + 4, {
        width: amountWidth - 8,
        align: "right",
        lineBreak: false,
      });
    tableTop = itemY + 14;

    // Amount in words
    doc.rect(x, tableTop + 5, width, 20).stroke("#94A3B8");
    doc
      .font("Helvetica-Bold")
      .fontSize(7)
      .fillColor("#475569")
      .text("Amount in Words:", x + 5, tableTop + 10, {
        width: 86,
        lineBreak: false,
      });
    doc
      .font("Helvetica")
      .fontSize(7)
      .fillColor("#0F172A")
      .text(model.receipt.amountInWords, x + 92, tableTop + 10, {
        width: width - 98,
        lineBreak: false,
        ellipsis: true,
      });

    // Payment strip
    const paymentTop = tableTop + 31;
    doc.rect(x, paymentTop, width, 30).stroke("#94A3B8");
    doc
      .moveTo(mid, paymentTop)
      .lineTo(mid, paymentTop + 30)
      .stroke("#94A3B8");
    doc
      .moveTo(x, paymentTop + 15)
      .lineTo(x + width, paymentTop + 15)
      .stroke("#CBD5E1");

    const paymentCell = (
      label: string,
      value: string,
      cellX: number,
      cellY: number
    ) => {
      doc
        .font("Helvetica-Bold")
        .fontSize(6.8)
        .fillColor("#475569")
        .text(`${label}:`, cellX + 4, cellY + 3, {
          width: 56,
          lineBreak: false,
          ellipsis: true,
        });
      doc
        .font("Helvetica")
        .fontSize(7.2)
        .fillColor("#0F172A")
        .text(value, cellX + 60, cellY + 3, {
          width: width / 2 - 66,
          lineBreak: false,
          ellipsis: true,
        });
    };

    paymentCell("Payment Mode", model.receipt.paymentMode, x, paymentTop);
    paymentCell("Amount Paid", inr(model.receipt.amountPaid), mid, paymentTop);
    paymentCell(
      "Reference / UTR",
      model.payment.transactionRef,
      x,
      paymentTop + 15
    );
    paymentCell(
      "Remaining Balance",
      inr(model.invoice.outstandingAmount),
      mid,
      paymentTop + 15
    );

    // Notes + signature footer
    let noteY = paymentTop + 38;
    const noteWidth = width - 170;
    if (model.config.computerGeneratedNote) {
      doc
        .font("Helvetica")
        .fontSize(6.5)
        .fillColor("#64748B")
        .text(model.config.computerGeneratedNote, x + 2, noteY, {
          width: noteWidth,
          lineBreak: false,
          ellipsis: true,
        });
      noteY += 8;
    }
    if (!compact && model.config.jurisdictionText) {
      doc
        .font("Helvetica")
        .fontSize(6.5)
        .fillColor("#64748B")
        .text(model.config.jurisdictionText, x + 2, noteY, {
          width: noteWidth,
          lineBreak: false,
          ellipsis: true,
        });
      noteY += 8;
    }
    if (!compact && model.config.legalExemptionNote) {
      doc
        .font("Helvetica")
        .fontSize(6.5)
        .fillColor("#64748B")
        .text(model.config.legalExemptionNote, x + 2, noteY, {
          width: noteWidth,
          lineBreak: false,
          ellipsis: true,
        });
    }

    const footerY = bottom - 40;
    if (model.config.showGeneratedBy) {
      doc
        .font("Helvetica")
        .fontSize(6.8)
        .fillColor("#475569")
        .text(
          `Generated by: ${model.receipt.generatedByName || "Finance Accounts"}`,
          x + 4,
          footerY,
          { width: width - 190, lineBreak: false, ellipsis: true }
        );
    }

    const sigX = x + width - 172;
    if (model.signatureBuffer) {
      try {
        doc.image(model.signatureBuffer, sigX, footerY - 22, {
          fit: [120, 28],
          align: "right",
        });
      } catch {
        // Invalid signature image: fall back to a signature line.
      }
    }
    doc
      .moveTo(sigX, footerY + 8)
      .lineTo(sigX + 160, footerY + 8)
      .stroke("#64748B");
    doc
      .font("Helvetica-Bold")
      .fontSize(6.8)
      .fillColor("#334155")
      .text(model.config.signatoryLabel || "Authorised Signatory", sigX, footerY + 11, {
        width: 160,
        align: "center",
        lineBreak: false,
        ellipsis: true,
      });
  };

  if (model.receipt.copyMode === "SINGLE") {
    drawCopy(28, 540, model.config.singleCopyTopLabel, false);
  } else {
    drawCopy(26, 382, `FIRST COPY: ${model.config.copyLabelPrimary}`, true);
    doc
      .moveTo(28, 416)
      .lineTo(pageWidth - 28, 416)
      .dash(3, { space: 3 })
      .stroke("#64748B")
      .undash();
    doc
      .font("Helvetica")
      .fontSize(6.5)
      .fillColor("#64748B")
      .text("CUT HERE", 28, 409, {
        width: pageWidth - 56,
        align: "center",
        lineBreak: false,
      });
    drawCopy(424, 382, `SECOND COPY: ${model.config.copyLabelSecondary}`, true);
  }

  doc.end();
  return completed;
}

function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (char) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[char]!)
  );
}

function imageMime(buffer: Buffer): string {
  if (buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50) return "image/png";
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8) return "image/jpeg";
  if (
    buffer.length >= 12 &&
    buffer.toString("ascii", 0, 4) === "RIFF" &&
    buffer.toString("ascii", 8, 12) === "WEBP"
  ) {
    return "image/webp";
  }
  return "image/png";
}

function bufferToDataUri(buffer: Buffer | null): string | null {
  if (!buffer || buffer.length === 0) return null;
  return `data:${imageMime(buffer)};base64,${buffer.toString("base64")}`;
}

function htmlDate(value: Date | null): string {
  if (!value || Number.isNaN(value.getTime())) return "N/A";
  return value.toLocaleDateString("en-IN", { dateStyle: "medium" });
}

function htmlInr(value: number | null | undefined): string {
  return `INR ${Number(value || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * Renders the shared receipt model as a print-ready HTML document. Used by the
 * student/parent receipt route (print + HTML formats) so HTML and PDF output
 * stay in sync with the same data + template configuration.
 */
export function renderFeeReceiptHtml(
  model: ReceiptPdfModel,
  options: { autoPrint?: boolean } = {}
): string {
  const logo = bufferToDataUri(model.institution.logoBuffer);
  const signature = bufferToDataUri(model.signatureBuffer);
  const classSection = [model.student.className, model.student.sectionName]
    .filter(Boolean)
    .join(" / ");
  const contact = [model.institution.phone, model.institution.email, model.institution.website]
    .filter(Boolean)
    .map((line) => escapeHtml(line))
    .join(" | ");

  const detailRows: Array<[string, string, string, string]> = [
    ["Student Name", model.student.fullName, "Admission No.", model.student.admissionNumber],
    ["Roll No.", model.student.rollNumber, "Class / Section", classSection || "N/A"],
    [
      "Course / Program",
      model.student.courseName || "N/A",
      "Academic Year",
      model.student.academicYearName || "N/A",
    ],
    ["Receipt No.", model.receipt.receiptNumber, "Receipt Date", htmlDate(model.receipt.issuedDate)],
    [
      "Invoice No.",
      model.invoice.invoiceNumber,
      "Payment Date",
      htmlDate(model.payment.verifiedAt || model.payment.paymentDate || model.receipt.issuedDate),
    ],
  ];
  if (model.student.guardianName) {
    detailRows.push([
      "Guardian",
      model.student.guardianName,
      "Guardian Phone",
      model.student.guardianPhone || "N/A",
    ]);
  }

  const detailGrid = detailRows
    .map(
      ([l1, v1, l2, v2]) =>
        `<tr><td><b>${escapeHtml(l1)}:</b> ${escapeHtml(v1)}</td><td><b>${escapeHtml(l2)}:</b> ${escapeHtml(v2)}</td></tr>`
    )
    .join("");

  const feeRows = model.invoice.items.length
    ? model.invoice.items
        .map(
          (item) =>
            `<tr><td>${escapeHtml(item.description)}</td><td>${escapeHtml(htmlInr(item.amount))}</td></tr>`
        )
        .join("")
    : `<tr><td>${escapeHtml(model.invoice.title)}</td><td>${escapeHtml(htmlInr(model.invoice.totalAmount))}</td></tr>`;

  const copyHtml = (copyLabel: string) => `
    <section class="copy">
      <div class="title-row">
        <div class="institution-block">
          ${logo ? `<img class="logo" src="${logo}" alt="Institution logo" />` : ""}
          <div>
            <div class="institution">${escapeHtml(model.institution.name)}</div>
            ${model.institution.addressLines
              .slice(0, 2)
              .map((line) => `<div class="meta">${escapeHtml(line)}</div>`)
              .join("")}
            ${contact ? `<div class="meta">${contact}</div>` : ""}
          </div>
        </div>
        <div class="copy-name">${escapeHtml(copyLabel)}</div>
      </div>
      <h1>${escapeHtml(model.config.receiptHeading || "Academic Fee")}</h1>
      ${model.config.headerSubtitle ? `<p class="subtitle">${escapeHtml(model.config.headerSubtitle)}</p>` : ""}
      <table class="grid">${detailGrid}</table>
      <table class="fees">
        <thead><tr><th>Fee Particulars</th><th>Amount (INR)</th></tr></thead>
        <tbody>${feeRows}</tbody>
        <tfoot>
          <tr><td>Total Invoice Amount</td><td>${escapeHtml(htmlInr(model.invoice.totalAmount))}</td></tr>
          <tr><td>Amount Paid</td><td>${escapeHtml(htmlInr(model.receipt.amountPaid))}</td></tr>
          <tr><td>Remaining Balance</td><td>${escapeHtml(htmlInr(model.invoice.outstandingAmount))}</td></tr>
        </tfoot>
      </table>
      <p class="words"><b>Amount in Words:</b> ${escapeHtml(model.receipt.amountInWords)}</p>
      <table class="grid payment">
        <tr><td><b>Payment Mode:</b> ${escapeHtml(model.receipt.paymentMode)}</td><td><b>Reference / UTR:</b> ${escapeHtml(model.payment.transactionRef)}</td></tr>
        <tr><td><b>Payment Status:</b> ${escapeHtml(model.payment.status)}</td><td><b>Invoice Title:</b> ${escapeHtml(model.invoice.title)}</td></tr>
      </table>
      <div class="footer">
        <div>
          ${model.config.computerGeneratedNote ? `<div class="note">${escapeHtml(model.config.computerGeneratedNote)}</div>` : ""}
          ${model.config.jurisdictionText ? `<div class="note">${escapeHtml(model.config.jurisdictionText)}</div>` : ""}
          ${model.config.legalExemptionNote ? `<div class="note">${escapeHtml(model.config.legalExemptionNote)}</div>` : ""}
          ${model.config.showGeneratedBy ? `<div class="note">Generated by: ${escapeHtml(model.receipt.generatedByName || "Finance Accounts")}</div>` : ""}
        </div>
        <div class="signatory">
          ${signature ? `<img class="signature" src="${signature}" alt="Authorised signature" />` : ""}
          <div class="signature-line"></div>
          <div class="signatory-label">${escapeHtml(model.config.signatoryLabel || "Authorised Signatory")}</div>
        </div>
      </div>
    </section>`;

  const copies =
    model.receipt.copyMode === "SINGLE"
      ? copyHtml(model.config.singleCopyTopLabel)
      : `${copyHtml(`FIRST COPY: ${model.config.copyLabelPrimary}`)}
         <div class="cut">&#9986; - - - - - - - - - - - - - - - - - - CUT HERE - - - - - - - - - - - - - - - - - -</div>
         ${copyHtml(`SECOND COPY: ${model.config.copyLabelSecondary}`)}`;

  const watermark = model.config.showWatermark ? `<div class="watermark">PAID</div>` : "";
  const printScript = options.autoPrint
    ? "<script>window.addEventListener('load',()=>{window.print();});</script>"
    : "";

  return `<!doctype html><html><head><meta charset="utf-8"><title>Fee Receipt ${escapeHtml(
    model.receipt.receiptNumber
  )}</title><style>
    @page{size:A4;margin:10mm}
    *{box-sizing:border-box}
    body{margin:0;font-family:Arial,Helvetica,sans-serif;color:#0f172a;background:#fff}
    .page{position:relative;width:190mm;margin:0 auto;padding:2mm 0}
    .watermark{position:absolute;top:35%;left:50%;transform:translate(-50%,-50%) rotate(-32deg);font-size:110px;font-weight:bold;color:rgba(15,23,42,0.08);letter-spacing:8px;pointer-events:none;z-index:0}
    .copy{position:relative;z-index:1;height:132mm;border:1.5px solid #1f2937;padding:5mm;overflow:hidden}
    .cut{height:12mm;line-height:12mm;text-align:center;color:#475569;font-size:9pt}
    .title-row{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:1px solid #475569;padding-bottom:2.5mm;gap:4mm}
    .institution-block{display:flex;gap:3mm;align-items:flex-start}
    .logo{width:14mm;height:14mm;object-fit:contain}
    .institution{font-size:15pt;font-weight:bold;color:#123b5a}
    .meta{font-size:7.5pt;color:#475569;margin-top:0.8mm}
    .copy-name{font-size:8pt;font-weight:bold;border:1px solid #334155;padding:2mm;white-space:nowrap}
    .copy h1{text-align:center;font-size:12.5pt;margin:2.5mm 0 0}
    .subtitle{text-align:center;font-size:7.5pt;color:#475569;margin:1mm 0 0}
    table{border-collapse:collapse;width:100%}
    .grid{margin-top:2.5mm}
    .grid td{border:1px solid #94a3b8;padding:1.3mm;width:50%;font-size:8pt}
    .fees{margin-top:2.5mm}
    .fees th,.fees td{border:1px solid #94a3b8;padding:1.3mm;font-size:8pt;text-align:left}
    .fees th{background:#eef2f7}
    .fees th:last-child,.fees td:last-child{text-align:right}
    .fees tfoot td{font-weight:bold}
    .words{border:1px solid #94a3b8;padding:1.4mm;font-size:8pt;margin:2.5mm 0 0}
    .payment{margin-top:2mm}
    .footer{display:flex;justify-content:space-between;align-items:flex-end;gap:4mm;margin-top:3mm;border-top:1px solid #94a3b8;padding-top:2mm;min-height:16mm}
    .note{font-size:6.6pt;color:#64748b;margin-top:0.5mm}
    .signatory{text-align:center;min-width:50mm}
    .signature{height:10mm;object-fit:contain;margin-bottom:0.5mm}
    .signature-line{border-top:1px solid #64748b;height:0;margin-top:2mm}
    .signatory-label{font-size:7pt;font-weight:bold;color:#334155;margin-top:1mm}
  </style></head><body><main class="page">${watermark}${copies}</main>${printScript}</body></html>`;
}
