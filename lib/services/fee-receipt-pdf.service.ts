import db from "@/lib/db";
import { amountInWords } from "@/lib/fees/amount-in-words";
import { detectFeeSchemaCapabilities } from "@/lib/fees/schema-capabilities";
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
const ACTOR_UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function firstNonEmpty(...values: Array<string | null | undefined>): string | null {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

function sanitizeActorName(
  ...values: Array<string | null | undefined>
): string | null {
  for (const value of values) {
    if (typeof value !== "string") continue;
    const trimmed = value.trim();
    if (!trimmed) continue;
    if (trimmed.toLowerCase() === "admin") continue;
    if (ACTOR_UUID_REGEX.test(trimmed)) continue;
    return trimmed.slice(0, 120);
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
    const inlineDecoded = decodeBase64Image(logoUrl);
    if (inlineDecoded) return inlineDecoded;
    const fetched = await fetchImageBuffer(logoUrl);
    if (fetched) return fetched;
  }
  // Some institutions only have a stored branding logo; resolveInstitutionBranding
  // already covers that, so nothing else to do here.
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
  const caps = await detectFeeSchemaCapabilities(db);
  const fullSchemaReady =
    caps.feeReceiptExtended &&
    caps.feePaymentExtended &&
    caps.feeInvoiceAcademicYear &&
    caps.receiptConfigTables;

  if (fullSchemaReady) {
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
      receipt = null;
    }
  }

  if (!receipt) {
    // Stage 1 columns/relations may not exist until the migration is applied.
    // Query only legacy-safe fields so existing receipts remain printable/downloadable.
    receipt = (await db.feeReceipt.findFirst({
      where,
      select: {
        id: true,
        receiptNumber: true,
        amountPaid: true,
        paymentMode: true,
        issuedDate: true,
        pdfUrl: true,
        institution: {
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
        },
        feePayment: {
          select: {
            id: true,
            studentId: true,
            status: true,
            backendVerified: true,
            verifiedAt: true,
            createdAt: true,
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

  let auditGeneratedBy: string | null = null;
  if (
    !sanitizeActorName(receipt.generatedByName, payment.collectedByName) &&
    typeof (db as any).auditLog?.findFirst === "function" &&
    payment.id
  ) {
    try {
      const auditRow = (await db.auditLog.findFirst({
        where: {
          institutionId,
          entityType: "FEE_PAYMENT",
          entityId: payment.id,
          action: {
            in: [
              "OFFLINE_FEE_PAYMENT_CONFIRMED",
              "OFFLINE_FEE_PAYMENT_VERIFIED",
              "PAYMENT_VERIFIED",
              "FEE_PAYMENT_PROCESSED_VIA_WEBHOOK",
            ],
          },
        },
        select: { actorUserId: true, userId: true, newValuesJson: true },
        orderBy: { createdAt: "desc" },
      })) as
        | {
            actorUserId?: string | null;
            userId?: string | null;
            newValuesJson?: string | null;
          }
        | null;

      let parsedAudit: Record<string, unknown> | null = null;
      if (typeof auditRow?.newValuesJson === "string" && auditRow.newValuesJson.trim()) {
        try {
          parsedAudit = JSON.parse(auditRow.newValuesJson) as Record<string, unknown>;
        } catch {
          parsedAudit = null;
        }
      }

      auditGeneratedBy = sanitizeActorName(
        typeof parsedAudit?.generatedByName === "string"
          ? parsedAudit.generatedByName
          : null
      );

      if (!auditGeneratedBy) {
        const actorId = firstNonEmpty(
          auditRow?.actorUserId,
          auditRow?.userId,
          typeof parsedAudit?.cashierUserId === "string"
            ? parsedAudit.cashierUserId
            : null,
          typeof parsedAudit?.verifiedByUserId === "string"
            ? parsedAudit.verifiedByUserId
            : null
        );
        if (actorId && actorId.toLowerCase() !== "admin") {
          let actor: { fullName?: string | null; name?: string | null } | null = null;
          if (typeof (db as any).user?.findFirst === "function") {
            actor = await (db as any).user.findFirst({
              where: {
                id: actorId,
                OR: [{ institutionId }, { role: "SUPER_ADMIN" }],
              },
              select: { fullName: true, name: true },
            });
          } else if (typeof (db as any).user?.findUnique === "function") {
            actor = await db.user.findUnique({
              where: { id: actorId },
              select: { fullName: true, name: true },
            });
          }
          auditGeneratedBy = sanitizeActorName(actor?.fullName, actor?.name);
        }
      }
    } catch {
      auditGeneratedBy = null;
    }
  }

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
  if (!signatureBuffer && config.defaultSignatureAssetId && caps.receiptConfigTables) {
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
      website:
        firstNonEmpty(
          receipt.institution?.website,
          platformInstitution?.website
        ) || null,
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
      paymentDate: payment.paymentDate
        ? new Date(payment.paymentDate)
        : payment.createdAt
          ? new Date(payment.createdAt)
          : null,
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
      generatedByName: sanitizeActorName(
        receipt.generatedByName,
        payment.collectedByName,
        auditGeneratedBy
      ),
    },
    config,
    signatureBuffer,
  };
}

function formatReceiptNumberAmount(value: number | null | undefined): string {
  const num = Number(value || 0);
  const rounded = Math.round(num * 100) / 100;
  const hasPaise = Math.abs(rounded - Math.trunc(rounded)) > 0.001;
  return rounded.toLocaleString("en-IN", {
    minimumFractionDigits: hasPaise ? 2 : 0,
    maximumFractionDigits: 2,
  });
}

function pdfCurrency(value: number | null | undefined): string {
  return `Rs. ${formatReceiptNumberAmount(value)}`;
}

function htmlCurrency(value: number | null | undefined): string {
  return `\u20B9 ${formatReceiptNumberAmount(value)}`;
}

function formatDateDDMMYYYY(value: Date | null): string {
  if (!value || Number.isNaN(value.getTime())) return "-";
  const day = String(value.getDate()).padStart(2, "0");
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const year = value.getFullYear();
  return `${day}-${month}-${year}`;
}

function fullFinancialYearLabel(date: Date | null): string {
  if (!date || Number.isNaN(date.getTime())) return "-";
  const y = date.getFullYear();
  const start = date.getMonth() >= 3 ? y : y - 1;
  return `${start}-${start + 1}`;
}

function formatPaymentModeLabel(mode: string): string {
  const raw = (mode || "").trim().toUpperCase();
  if (!raw) return "-";
  return raw.replace(/_/g, " ");
}

const DEFAULT_STAMP_EXEMPTION_NOTE =
  "Under Schedule 1 articles 53 Exemption(B) of the India Stamp Act Charitable Institutions are not required to issue Stamp.";

function buildReceiptPresentation(model: ReceiptPdfModel) {
  const contactSegments: string[] = [];
  if (model.institution.email) contactSegments.push(model.institution.email);
  const phoneAndWeb = [model.institution.phone, model.institution.website]
    .filter(Boolean)
    .join(" | ");
  if (phoneAndWeb) contactSegments.push(phoneAndWeb);

  const yearParts = [
    model.student.className,
    model.student.academicYearName ? `(${model.student.academicYearName})` : null,
  ].filter(Boolean);
  const yearDisplay =
    yearParts.join(" ") || model.student.academicYearName || "N/A";
  const programDisplay =
    firstNonEmpty(model.student.courseName, model.student.className) || "N/A";

  const rawItems = Array.isArray(model.invoice.items)
    ? model.invoice.items.filter((item) => Number(item.amount) > 0)
    : [];
  const itemsTotalPaise = rawItems.reduce(
    (sum, item) => sum + Math.round(Number(item.amount || 0) * 100),
    0
  );
  const paidPaise = Math.round(Number(model.receipt.amountPaid || 0) * 100);
  const particularRows =
    rawItems.length > 0 && Math.abs(itemsTotalPaise - paidPaise) <= 1
      ? rawItems.map((item) => ({
          description: item.description,
          amount: Number(item.amount),
        }))
      : [
          {
            description:
              rawItems.length > 0
                ? `${model.invoice.title} (${rawItems.map((i) => i.description).join(", ")})`
                : `${model.invoice.title}${model.invoice.invoiceNumber && model.invoice.invoiceNumber !== "N/A" ? ` (${model.invoice.invoiceNumber})` : ""}`,
            amount: Number(model.receipt.amountPaid || 0),
          },
        ];

  const refDate = formatDateDDMMYYYY(
    model.payment.paymentDate || model.payment.verifiedAt || model.receipt.issuedDate
  );

  const jurisdictionLine =
    firstNonEmpty(model.config.jurisdictionText) ||
    (model.institution.city
      ? `Subject to ${model.institution.city} Jurisdiction`
      : "Subject to Bengaluru Jurisdiction");

  return {
    contactLines: contactSegments,
    yearDisplay,
    programDisplay,
    receiptDateStr: formatDateDDMMYYYY(model.receipt.issuedDate),
    financialYearStr: fullFinancialYearLabel(model.receipt.issuedDate),
    particularRows,
    wordsLine: `(INR: ${model.receipt.amountInWords})`,
    paymentModeLabel: formatPaymentModeLabel(model.receipt.paymentMode),
    refNo: firstNonEmpty(model.payment.transactionRef) || "-",
    refDate,
    refBank: firstNonEmpty(model.payment.referenceBank) || "-",
    generatedBy: model.config.showGeneratedBy
      ? sanitizeActorName(model.receipt.generatedByName) || "Not Recorded"
      : null,
    jurisdictionLine,
    legalExemptionLine:
      firstNonEmpty(model.config.legalExemptionNote) || DEFAULT_STAMP_EXEMPTION_NOTE,
    computerNote: firstNonEmpty(model.config.computerGeneratedNote),
    signOffLine: `For, ${model.institution.name}`,
    signatoryTitle: firstNonEmpty(model.config.signatoryLabel),
  };
}

function drawPdfScissorsIcon(doc: any, cx: number, cy: number, flip = false) {
  const dir = flip ? -1 : 1;
  doc.save();
  doc.lineWidth(0.9).strokeColor("#334155");
  // Finger loops
  doc.circle(cx - 3.5 * dir, cy - 2.6, 1.9).stroke();
  doc.circle(cx - 3.5 * dir, cy + 2.6, 1.9).stroke();
  // Crossed cutting blades
  doc.moveTo(cx - 1.8 * dir, cy - 1.8).lineTo(cx + 5 * dir, cy + 2.4).stroke();
  doc.moveTo(cx - 1.8 * dir, cy + 1.8).lineTo(cx + 5 * dir, cy - 2.4).stroke();
  doc.restore();
}

export async function renderFeeReceiptPdf(model: ReceiptPdfModel): Promise<Buffer> {
  const { default: PDFDocument } = await import("pdfkit");

  const doc = new PDFDocument({
    size: "A4",
    layout: "portrait",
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
  const pageHeight = doc.page.height as number;
  const pres = buildReceiptPresentation(model);

  const drawCopy = (
    x: number,
    top: number,
    width: number,
    height: number,
    copyLabel: string | null,
    compact: boolean,
    isSingleMode: boolean
  ) => {
    const bottom = top + height;
    const pad = compact ? 12 : 14;
    const innerWidth = width - pad * 2;

    if (model.config.showWatermark) {
      doc.save();
      if (model.institution.logoBuffer) {
        try {
          doc.opacity(0.08);
          const wmSize = compact ? 145 : 175;
          doc.image(
            model.institution.logoBuffer,
            x + (width - wmSize) / 2,
            top + (height - wmSize) / 2 + 24,
            { fit: [wmSize, wmSize] }
          );
        } catch {
          // Skip invalid logo watermark
        }
      } else {
        doc.fillOpacity(0.06);
        doc.rotate(-26, { origin: [x + width / 2, top + height * 0.57] });
        doc
          .font("Helvetica-Bold")
          .fontSize(compact ? 50 : 60)
          .fillColor("#0F172A")
          .text("PAID", x, top + height * 0.57 - 24, {
            width,
            align: "center",
            lineBreak: false,
          });
      }
      doc.restore();
      doc.fillOpacity(1);
    }

    // Outer copy border
    doc.rect(x, top, width, height).lineWidth(1).stroke("#1E293B");

    // Top-right external copy tag if SINGLE mode
    if (isSingleMode && copyLabel) {
      doc
        .font("Helvetica-Bold")
        .fontSize(7.5)
        .fillColor("#334155")
        .text(copyLabel.toUpperCase(), x, top - 12, {
          width,
          align: "right",
          lineBreak: false,
        });
    }

    // Header: Top-left logo + Top-right institution details
    const logo = model.institution.logoBuffer;
    const logoSize = compact ? 54 : 60;
    if (logo) {
      try {
        doc.image(logo, x + pad, top + 8, { fit: [logoSize, logoSize] });
      } catch {
        // Ignore broken raster logo bytes
      }
    }

    const rightHeaderX = x + pad + (logo ? logoSize + 10 : 0);
    const rightHeaderW = x + width - pad - rightHeaderX;
    let headerY = top + 7;

    if (!isSingleMode && copyLabel) {
      doc
        .font("Helvetica-Bold")
        .fontSize(7)
        .fillColor("#334155")
        .text(copyLabel.toUpperCase(), rightHeaderX, headerY, {
          width: rightHeaderW,
          align: "right",
          lineBreak: false,
        });
      headerY += 9.5;
    }

    doc.font("Helvetica-Bold").fontSize(compact ? 11 : 12.5).fillColor("#0F172A");
    const instNameUpper = model.institution.name.toUpperCase();
    doc.text(instNameUpper, rightHeaderX, headerY, {
      width: rightHeaderW,
      align: "right",
    });
    headerY += Math.max(13, doc.heightOfString(instNameUpper, { width: rightHeaderW }) + 2);

    doc.font("Helvetica").fontSize(compact ? 7.8 : 8.5).fillColor("#334155");
    for (const line of model.institution.addressLines.slice(0, 3)) {
      doc.text(line, rightHeaderX, headerY, { width: rightHeaderW, align: "right" });
      headerY += Math.max(9.5, doc.heightOfString(line, { width: rightHeaderW }) + 1);
    }
    doc.fillColor("#1D4ED8");
    for (const contactLine of pres.contactLines) {
      doc.text(contactLine, rightHeaderX, headerY, { width: rightHeaderW, align: "right" });
      headerY += Math.max(9.5, doc.heightOfString(contactLine, { width: rightHeaderW }) + 1);
    }
    if (model.config.headerSubtitle) {
      doc.font("Helvetica-Bold").fontSize(compact ? 8.8 : 10).fillColor("#1E293B");
      doc.text(model.config.headerSubtitle, rightHeaderX, headerY + 1, {
        width: rightHeaderW,
        align: "right",
      });
      headerY += Math.max(11, doc.heightOfString(model.config.headerSubtitle, { width: rightHeaderW }) + 2);
    }

    // Heading: "Academic Fee"
    const headingY = Math.max(headerY + 3, top + (logo ? logoSize + 10 : 60));
    doc
      .font("Helvetica-Bold")
      .fontSize(compact ? 9.8 : 11)
      .fillColor("#475569")
      .text(model.config.receiptHeading || "Academic Fee", x + pad, headingY, {
        width: innerWidth,
        lineBreak: false,
      });

    // Metadata box (Student Name / Year / Program | Receipt No / Receipt Date / Financial Year)
    const metaTop = headingY + 14;
    const leftMetaW = innerWidth * 0.56;
    const rightMetaW = innerWidth - leftMetaW;
    const labelWLeft = compact ? 70 : 78;
    const labelWRight = compact ? 72 : 80;

    const leftRows: Array<[string, string]> = [
      ["Student Name", model.student.fullName],
      ["Year", pres.yearDisplay],
      ["Program", pres.programDisplay],
    ];
    const rightRows: Array<[string, string]> = [
      ["Receipt No.", model.receipt.receiptNumber],
      ["Receipt Date", pres.receiptDateStr],
      ["Financial Year", pres.financialYearStr],
    ];

    doc.font("Helvetica-Bold").fontSize(compact ? 8 : 8.6);
    const metaRowHeights = leftRows.map((lr, idx) => {
      const rr = rightRows[idx];
      const lh = doc.heightOfString(lr[1], { width: leftMetaW - labelWLeft - 10 });
      const rh = doc.heightOfString(rr[1], { width: rightMetaW - labelWRight - 10 });
      return Math.max(compact ? 14 : 16, lh + 4, rh + 4);
    });
    const metaHeight = metaRowHeights.reduce((a, b) => a + b, 8);

    doc.rect(x + pad, metaTop, innerWidth, metaHeight).lineWidth(0.9).stroke("#1E293B");
    let metaRowY = metaTop + 4;
    leftRows.forEach((lr, idx) => {
      const rr = rightRows[idx];
      doc.font("Helvetica").fontSize(compact ? 7.8 : 8.5).fillColor("#1E293B");
      doc.text(`${lr[0]} :`, x + pad + 6, metaRowY, { width: labelWLeft, lineBreak: false });
      doc.font("Helvetica-Bold").text(lr[1], x + pad + 6 + labelWLeft, metaRowY, {
        width: leftMetaW - labelWLeft - 10,
      });

      const rx = x + pad + leftMetaW;
      doc.font("Helvetica").text(`${rr[0]} :`, rx + 4, metaRowY, { width: labelWRight, lineBreak: false });
      doc.font("Helvetica-Bold").text(rr[1], rx + 4 + labelWRight, metaRowY, {
        width: rightMetaW - labelWRight - 10,
      });
      metaRowY += metaRowHeights[idx];
    });

    // 3-Column Fee Particulars & Payment Details Table
    const tblTop = metaTop + metaHeight + 4;
    const partColW = innerWidth * 0.44;
    const amtColW = innerWidth * 0.17;
    const payColW = innerWidth - partColW - amtColW;
    const headerRowH = compact ? 18 : 21;

    doc.rect(x + pad, tblTop, partColW, headerRowH).lineWidth(0.9).stroke("#1E293B");
    doc.rect(x + pad + partColW, tblTop, amtColW, headerRowH).lineWidth(0.9).stroke("#1E293B");
    doc.rect(x + pad + partColW + amtColW, tblTop, payColW, headerRowH).lineWidth(0.9).stroke("#1E293B");

    doc.font("Helvetica-Bold").fontSize(compact ? 8 : 8.8).fillColor("#0F172A");
    doc.text("Particular", x + pad + 6, tblTop + 5, { width: partColW - 12, lineBreak: false });
    doc.text("Amount (Rs.)", x + pad + partColW + 4, tblTop + 5, {
      width: amtColW - 8,
      align: "center",
      lineBreak: false,
    });
    doc.text("Payment Details", x + pad + partColW + amtColW + 6, tblTop + 5, {
      width: payColW - 12,
      lineBreak: false,
    });

    const footerReserved = compact ? 54 : 62;
    const maxTblBottom = bottom - footerReserved - 6;
    const bodyTop = tblTop + headerRowH;

    // Measure Payment Details block height so the right cell never overflows
    const payDetailRows: Array<[string, string]> = [
      ["Pay. Mode", pres.paymentModeLabel],
      ["Ref. No.", pres.refNo],
      ["Ref. Date", pres.refDate],
      ["Ref. Bank", pres.refBank],
      ...(pres.generatedBy ? [["Generated By", pres.generatedBy] as [string, string]] : []),
    ];
    doc.font("Helvetica-Bold").fontSize(compact ? 7.8 : 8.5);
    const payLabelW = compact ? 62 : 68;
    const payValueW = payColW - payLabelW - 14;
    const measuredPayHeight =
      payDetailRows.reduce(
        (acc, [, val]) => acc + Math.max(12.5, doc.heightOfString(val, { width: payValueW }) + 3),
        10
      ) + 6;

    // Measure Particulars rows
    const measuredItemHeights = pres.particularRows.map((item) =>
      Math.max(compact ? 15 : 18, doc.heightOfString(item.description, { width: partColW - 12 }) + 5)
    );
    const totalRowH = compact ? 18 : 21;
    const wordsRowH = Math.max(
      compact ? 18 : 21,
      doc.heightOfString(pres.wordsLine, { width: partColW + amtColW - 12 }) + 8
    );
    const availForTable = Math.max(108, maxTblBottom - bodyTop);
    const targetItemsH = Math.max(
      measuredItemHeights.reduce((a, b) => a + b, 0) + 8,
      measuredPayHeight - totalRowH,
      availForTable - totalRowH - wordsRowH
    );
    const itemsAreaH = Math.max(46, Math.min(targetItemsH, availForTable - totalRowH - wordsRowH));
    const tableBodyH = itemsAreaH + totalRowH;

    // Draw Particulars + Amount columns
    doc.rect(x + pad, bodyTop, partColW, itemsAreaH).lineWidth(0.9).stroke("#1E293B");
    doc.rect(x + pad + partColW, bodyTop, amtColW, itemsAreaH).lineWidth(0.9).stroke("#1E293B");
    let itemCursorY = bodyTop + 5;
    pres.particularRows.forEach((item, idx) => {
      if (itemCursorY + 10 > bodyTop + itemsAreaH) return;
      doc.font("Helvetica-Bold").fontSize(compact ? 7.8 : 8.5).fillColor("#0F172A");
      doc.text(item.description, x + pad + 6, itemCursorY, { width: partColW - 12 });
      doc.text(pdfCurrency(item.amount), x + pad + partColW + 4, itemCursorY, {
        width: amtColW - 10,
        align: "right",
        lineBreak: false,
      });
      itemCursorY += measuredItemHeights[idx];
    });

    // Total Row
    const totY = bodyTop + itemsAreaH;
    doc.rect(x + pad, totY, partColW, totalRowH).lineWidth(0.9).stroke("#1E293B");
    doc.rect(x + pad + partColW, totY, amtColW, totalRowH).lineWidth(0.9).stroke("#1E293B");
    doc.font("Helvetica-Bold").fontSize(compact ? 8 : 8.8).fillColor("#0F172A");
    doc.text("Total", x + pad + 6, totY + 5, { width: partColW - 14, align: "right", lineBreak: false });
    doc.text(pdfCurrency(model.receipt.amountPaid), x + pad + partColW + 4, totY + 5, {
      width: amtColW - 10,
      align: "right",
      lineBreak: false,
    });

    // Payment Details cell spanning particulars + total
    doc
      .rect(x + pad + partColW + amtColW, bodyTop, payColW, tableBodyH)
      .lineWidth(0.9)
      .stroke("#1E293B");
    let payCursorY = bodyTop + 6;
    for (const [label, val] of payDetailRows) {
      if (payCursorY + 10 > bodyTop + tableBodyH) break;
      const rx = x + pad + partColW + amtColW + 6;
      doc.font("Helvetica").fontSize(compact ? 7.6 : 8.4).fillColor("#1E293B");
      doc.text(`${label} :`, rx, payCursorY, { width: payLabelW, lineBreak: false });
      doc.font("Helvetica-Bold").text(val, rx + payLabelW, payCursorY, { width: payValueW });
      payCursorY += Math.max(compact ? 11.5 : 13.5, doc.heightOfString(val, { width: payValueW }) + 3);
    }

    // Words Row spanning Particular + Amount columns + right empty cell border
    const wordsY = totY + totalRowH;
    doc.rect(x + pad, wordsY, partColW + amtColW, wordsRowH).lineWidth(0.9).stroke("#1E293B");
    doc.rect(x + pad + partColW + amtColW, wordsY, payColW, wordsRowH).lineWidth(0.9).stroke("#1E293B");
    doc.font("Helvetica-Bold").fontSize(compact ? 7.8 : 8.5).fillColor("#0F172A");
    doc.text(pres.wordsLine, x + pad + 6, wordsY + 5, {
      width: partColW + amtColW - 12,
      align: "center",
    });

    // Footer Notes + Authorised Signatory
    const footerTop = wordsY + wordsRowH + 7;
    const footerNoteW = innerWidth * 0.63;
    let noteY = footerTop;
    doc.font("Helvetica").fontSize(compact ? 7 : 7.6).fillColor("#334155");
    if (pres.jurisdictionLine) {
      doc.text(pres.jurisdictionLine, x + pad, noteY, { width: footerNoteW });
      noteY += doc.heightOfString(pres.jurisdictionLine, { width: footerNoteW }) + 1.5;
    }
    if (pres.legalExemptionLine) {
      doc.text(pres.legalExemptionLine, x + pad, noteY, { width: footerNoteW });
      noteY += doc.heightOfString(pres.legalExemptionLine, { width: footerNoteW }) + 1.5;
    }
    if (!isSingleMode && pres.computerNote && noteY + 9 < bottom - 4) {
      doc.fillColor("#64748B").fontSize(6.6).text(pres.computerNote, x + pad, noteY, { width: footerNoteW });
    }

    const sigBoxW = innerWidth * 0.34;
    const sigX = x + width - pad - sigBoxW;
    if (model.signatureBuffer) {
      try {
        doc.image(model.signatureBuffer, sigX + sigBoxW - 92, bottom - 42, {
          fit: [88, 20],
        });
      } catch {
        // Ignore broken signature bytes
      }
    }
    doc
      .font("Helvetica-Bold")
      .fontSize(compact ? 7.8 : 8.5)
      .fillColor("#0F172A")
      .text(pres.signOffLine, sigX, bottom - 21, { width: sigBoxW, align: "right" });
    if (pres.signatoryTitle) {
      doc
        .font("Helvetica")
        .fontSize(compact ? 6.6 : 7.2)
        .fillColor("#475569")
        .text(pres.signatoryTitle, sigX, bottom - 11, { width: sigBoxW, align: "right" });
    }

    if (isSingleMode && pres.computerNote) {
      doc
        .font("Helvetica-Bold")
        .fontSize(8.2)
        .fillColor("#0F172A")
        .text(`Note: ${pres.computerNote}`, x, bottom + 6, { width });
    }
  };

  const marginX = 24;
  const copyW = pageWidth - marginX * 2;

  if (model.receipt.copyMode === "SINGLE") {
    drawCopy(marginX, 32, copyW, 408, model.config.singleCopyTopLabel, false, true);
  } else {
    const marginY = 20;
    const cutGap = 24;
    const copyH = Math.floor((pageHeight - marginY * 2 - cutGap) / 2);
    const cutY = marginY + copyH + cutGap / 2;
    const bottomCopyTop = marginY + copyH + cutGap;

    drawCopy(
      marginX,
      marginY,
      copyW,
      copyH,
      model.config.copyLabelPrimary || "COLLEGE COPY",
      true,
      false
    );

    // Horizontal dashed cutting line with scissors and centered label between top & bottom copies
    drawPdfScissorsIcon(doc, marginX + 6, cutY, false);
    drawPdfScissorsIcon(doc, pageWidth - marginX - 6, cutY, true);

    const cutBadgeW = 68;
    const centerX = pageWidth / 2;
    doc
      .moveTo(marginX + 16, cutY)
      .lineTo(centerX - cutBadgeW / 2 - 4, cutY)
      .dash(4, { space: 3 })
      .lineWidth(0.9)
      .stroke("#475569")
      .moveTo(centerX + cutBadgeW / 2 + 4, cutY)
      .lineTo(pageWidth - marginX - 16, cutY)
      .stroke()
      .undash();
    doc
      .font("Helvetica-Bold")
      .fontSize(6.5)
      .fillColor("#475569")
      .text("CUT HERE", centerX - cutBadgeW / 2, cutY - 3, {
        width: cutBadgeW,
        align: "center",
        lineBreak: false,
      });

    drawCopy(
      marginX,
      bottomCopyTop,
      copyW,
      copyH,
      model.config.copyLabelSecondary || "STUDENT COPY",
      true,
      false
    );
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
 * Renders the shared receipt model as a print-ready HTML document formatted for
 * A4 portrait output: two vertically stacked identical copies (College Copy on
 * top, Student Copy below) separated by a horizontal dashed cutting line with
 * scissors, or a single full-width receipt when explicitly configured.
 */
export function renderFeeReceiptHtml(
  model: ReceiptPdfModel,
  options: { autoPrint?: boolean } = {}
): string {
  const logoSrc =
    bufferToDataUri(model.institution.logoBuffer) ||
    (model.institution.logoUrl ? escapeHtml(model.institution.logoUrl) : null);
  const signatureSrc = bufferToDataUri(model.signatureBuffer);
  const pres = buildReceiptPresentation(model);
  const isSingle = model.receipt.copyMode === "SINGLE";

  const watermarkHtml = model.config.showWatermark
    ? logoSrc
      ? `<div class="watermark watermark-logo" aria-hidden="true"><img src="${logoSrc}" alt="" /></div>`
      : `<div class="watermark watermark-text" aria-hidden="true">PAID</div>`
    : "";

  const renderCopyCard = (copyLabel: string | null) => {
    const feeRowsHtml = pres.particularRows
      .map(
        (item) => `
          <div class="p-item-row">
            <span class="p-item-name">${escapeHtml(item.description)}</span>
          </div>`
      )
      .join("");
    const amtRowsHtml = pres.particularRows
      .map(
        (item) => `
          <div class="p-amt-row">
            <span>${escapeHtml(htmlCurrency(item.amount))}</span>
          </div>`
      )
      .join("");

    return `
      <section class="copy-wrap ${isSingle ? "copy-wrap-single" : "copy-wrap-dual"}">
        ${isSingle && copyLabel ? `<div class="single-copy-top">${escapeHtml(copyLabel.toUpperCase())}</div>` : ""}
        <article class="copy-card">
          ${watermarkHtml}
          <header class="receipt-header">
            <div class="logo-slot">
              ${logoSrc ? `<img class="logo" src="${logoSrc}" alt="${escapeHtml(model.institution.name)} logo" />` : ""}
            </div>
            <div class="inst-details">
              ${!isSingle && copyLabel ? `<div class="copy-badge">${escapeHtml(copyLabel.toUpperCase())}</div>` : ""}
              <div class="inst-name">${escapeHtml(model.institution.name.toUpperCase())}</div>
              ${model.institution.addressLines
                .slice(0, 3)
                .map((line) => `<div class="inst-address">${escapeHtml(line)}</div>`)
                .join("")}
              ${pres.contactLines
                .map((line) => `<div class="inst-contact">${escapeHtml(line)}</div>`)
                .join("")}
              ${model.config.headerSubtitle ? `<div class="inst-subtitle">${escapeHtml(model.config.headerSubtitle)}</div>` : ""}
            </div>
          </header>

          <div class="receipt-heading">${escapeHtml(model.config.receiptHeading || "Academic Fee")}</div>

          <div class="meta-box">
            <div class="meta-col">
              <div class="meta-row"><span class="meta-lbl">Student Name</span><span class="meta-sep">:</span><strong class="meta-val">${escapeHtml(model.student.fullName)}</strong></div>
              <div class="meta-row"><span class="meta-lbl">Year</span><span class="meta-sep">:</span><strong class="meta-val">${escapeHtml(pres.yearDisplay)}</strong></div>
              <div class="meta-row"><span class="meta-lbl">Program</span><span class="meta-sep">:</span><strong class="meta-val">${escapeHtml(pres.programDisplay)}</strong></div>
            </div>
            <div class="meta-col">
              <div class="meta-row"><span class="meta-lbl">Receipt No.</span><span class="meta-sep">:</span><strong class="meta-val">${escapeHtml(model.receipt.receiptNumber)}</strong></div>
              <div class="meta-row"><span class="meta-lbl">Receipt Date</span><span class="meta-sep">:</span><strong class="meta-val">${escapeHtml(pres.receiptDateStr)}</strong></div>
              <div class="meta-row"><span class="meta-lbl">Financial Year</span><span class="meta-sep">:</span><strong class="meta-val">${escapeHtml(pres.financialYearStr)}</strong></div>
            </div>
          </div>

          <table class="receipt-table">
            <colgroup>
              <col class="col-w-part" />
              <col class="col-w-amt" />
              <col class="col-w-pay" />
            </colgroup>
            <thead>
              <tr>
                <th class="th-part">Particular</th>
                <th class="th-amt">Amount (&#8377;)</th>
                <th class="th-pay">Payment Details</th>
              </tr>
            </thead>
            <tbody>
              <tr class="items-body-row">
                <td class="td-part">${feeRowsHtml}</td>
                <td class="td-amt">${amtRowsHtml}</td>
                <td class="td-pay" rowspan="2">
                  <div class="pay-body">
                    <div class="pay-row"><span class="pay-lbl">Pay. Mode</span><span class="pay-sep">:</span><strong class="pay-val">${escapeHtml(pres.paymentModeLabel)}</strong></div>
                    <div class="pay-row"><span class="pay-lbl">Ref. No.</span><span class="pay-sep">:</span><strong class="pay-val wrap-any">${escapeHtml(pres.refNo)}</strong></div>
                    <div class="pay-row"><span class="pay-lbl">Ref. Date</span><span class="pay-sep">:</span><strong class="pay-val">${escapeHtml(pres.refDate)}</strong></div>
                    <div class="pay-row"><span class="pay-lbl">Ref. Bank</span><span class="pay-sep">:</span><strong class="pay-val wrap-any">${escapeHtml(pres.refBank)}</strong></div>
                    ${pres.generatedBy ? `<div class="pay-row"><span class="pay-lbl">Generated By</span><span class="pay-sep">:</span><strong class="pay-val">${escapeHtml(pres.generatedBy)}</strong></div>` : ""}
                  </div>
                </td>
              </tr>
              <tr class="total-row">
                <td class="td-total-lbl">Total</td>
                <td class="td-total-amt">${escapeHtml(htmlCurrency(model.receipt.amountPaid))}</td>
              </tr>
              <tr class="words-row">
                <td class="td-words" colspan="2">${escapeHtml(pres.wordsLine)}</td>
                <td class="td-words-spacer"></td>
              </tr>
            </tbody>
          </table>

          <footer class="receipt-footer">
            <div class="legal-notes">
              ${pres.jurisdictionLine ? `<div>${escapeHtml(pres.jurisdictionLine)}</div>` : ""}
              ${pres.legalExemptionLine ? `<div>${escapeHtml(pres.legalExemptionLine)}</div>` : ""}
              ${!isSingle && pres.computerNote ? `<div class="muted-note">${escapeHtml(pres.computerNote)}</div>` : ""}
            </div>
            <div class="signatory-box">
              ${signatureSrc ? `<img class="signature-img" src="${signatureSrc}" alt="Authorised signature" />` : '<div class="signature-space"></div>'}
              <div class="sign-off">${escapeHtml(pres.signOffLine)}</div>
              ${pres.signatoryTitle ? `<div class="signatory-title">${escapeHtml(pres.signatoryTitle)}</div>` : ""}
            </div>
          </footer>
        </article>
        ${isSingle && pres.computerNote ? `<div class="single-footer-note">Note: ${escapeHtml(pres.computerNote)}</div>` : ""}
      </section>`;
  };

  const bodyMarkup = isSingle
    ? renderCopyCard(model.config.singleCopyTopLabel)
    : `<div class="copy-stack">
        ${renderCopyCard(model.config.copyLabelPrimary || "COLLEGE COPY")}
        <div class="cut-divider-row" aria-label="Horizontal dashed cutting line">
          <span class="scissors">&#9986;</span>
          <span class="cut-line"></span>
          <span class="cut-label">CUT HERE</span>
          <span class="cut-line"></span>
          <span class="scissors scissors-flip">&#9986;</span>
        </div>
        ${renderCopyCard(model.config.copyLabelSecondary || "STUDENT COPY")}
      </div>`;

  const printScript = options.autoPrint
    ? "<script>window.addEventListener('load',()=>{window.print();});</script>"
    : "";

  return `<!doctype html><html><head><meta charset="utf-8"><title>Fee Receipt ${escapeHtml(
    model.receipt.receiptNumber
  )}</title><style>
    @page{size:A4 portrait;margin:7mm 8mm}
    *{box-sizing:border-box}
    html,body{margin:0;padding:0;background:#fff;color:#0f172a;font-family:"Segoe UI",Arial,Helvetica,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}
    .sheet{width:100%;max-width:194mm;margin:0 auto;padding:2mm 0}
    .copy-stack{display:flex;flex-direction:column;gap:0;width:100%}
    .cut-divider-row{display:flex;align-items:center;gap:2.5mm;height:7.5mm;padding:0 1mm;color:#475569;user-select:none}
    .cut-line{flex:1;height:0;border-top:1.5px dashed #475569}
    .cut-label{font-size:7pt;font-weight:700;letter-spacing:1.2px;color:#475569;white-space:nowrap}
    .scissors{font-size:11pt;line-height:1;display:inline-block}
    .scissors-flip{transform:scaleX(-1)}
    .copy-wrap{min-width:0;display:flex;flex-direction:column;break-inside:avoid;page-break-inside:avoid}
    .copy-wrap-dual .copy-card{min-height:127mm}
    .copy-wrap-single .copy-card{min-height:136mm}
    .single-copy-top{text-align:right;font-size:8pt;font-weight:700;letter-spacing:0.6px;color:#334155;margin-bottom:1.5mm}
    .copy-card{position:relative;display:flex;flex-direction:column;border:1.2px solid #0f172a;background:#fff;overflow:hidden}
    .watermark{position:absolute;inset:0;padding-top:22mm;display:flex;align-items:center;justify-content:center;pointer-events:none;z-index:0}
    .watermark-logo img{width:56mm;height:56mm;object-fit:contain;opacity:0.08}
    .watermark-text{font-size:48pt;font-weight:800;letter-spacing:8px;color:rgba(15,23,42,0.06);transform:rotate(-26deg)}
    .receipt-header{position:relative;z-index:1;display:flex;justify-content:space-between;align-items:flex-start;gap:4mm;padding:3mm 4mm 1.8mm}
    .logo-slot{flex:0 0 auto}
    .logo{width:20mm;height:20mm;object-fit:contain;display:block}
    .inst-details{flex:1;min-width:0;text-align:right}
    .copy-badge{display:inline-block;font-size:7pt;font-weight:700;letter-spacing:0.7px;color:#334155;background:#f8fafc;border:1px solid #cbd5e1;border-radius:2px;padding:0.35mm 2mm;margin-bottom:0.8mm}
    .inst-name{font-size:11pt;font-weight:800;color:#0f172a;letter-spacing:0.2px;line-height:1.2;overflow-wrap:break-word}
    .inst-address{font-size:8pt;color:#1e293b;line-height:1.28;margin-top:0.4mm;overflow-wrap:break-word}
    .inst-contact{font-size:7.8pt;color:#1d4ed8;line-height:1.28;margin-top:0.4mm;overflow-wrap:anywhere}
    .inst-subtitle{font-size:9.5pt;font-weight:700;color:#0f172a;letter-spacing:0.8px;margin-top:0.8mm}
    .receipt-heading{position:relative;z-index:1;padding:0.8mm 4mm 1.5mm;font-size:10pt;font-weight:600;color:#475569;border-bottom:1px solid #0f172a}
    .meta-box{position:relative;z-index:1;display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,0.95fr);gap:4mm;padding:2.2mm 4mm;border-bottom:1px solid #0f172a;font-size:8.4pt}
    .meta-col{min-width:0;display:flex;flex-direction:column;gap:0.9mm}
    .meta-row{display:flex;align-items:baseline;gap:1.5mm;min-width:0}
    .meta-lbl{flex:0 0 24mm;color:#1e293b;white-space:nowrap}
    .meta-sep{flex:0 0 auto;color:#1e293b}
    .meta-val{flex:1;min-width:0;color:#0f172a;font-weight:700;overflow-wrap:anywhere;word-break:break-word}
    .receipt-table{position:relative;z-index:1;width:100%;flex:1;border-collapse:collapse;table-layout:fixed;font-size:8.4pt}
    .col-w-part{width:44%}
    .col-w-amt{width:17%}
    .col-w-pay{width:39%}
    .receipt-table thead th{padding:1.6mm 2.8mm;border-bottom:1px solid #0f172a;text-align:left;font-weight:700;color:#0f172a;background:rgba(248,250,252,0.7)}
    .receipt-table thead th.th-amt{text-align:center;border-left:1px solid #0f172a;border-right:1px solid #0f172a}
    .items-body-row{height:100%}
    .td-part,.td-amt{padding:2mm 2.8mm;vertical-align:top;color:#0f172a;font-weight:700;min-height:22mm}
    .td-part{overflow-wrap:anywhere;word-break:break-word}
    .td-amt{text-align:right;border-left:1px solid #0f172a;border-right:1px solid #0f172a;white-space:nowrap}
    .p-item-row + .p-item-row,.p-amt-row + .p-amt-row{margin-top:1.4mm}
    .td-pay{padding:2mm 3mm;vertical-align:top}
    .pay-body{display:flex;flex-direction:column;gap:1mm;font-size:8.3pt}
    .pay-row{display:flex;align-items:baseline;gap:1.2mm;min-width:0}
    .pay-lbl{flex:0 0 21mm;color:#1e293b;white-space:nowrap}
    .pay-sep{flex:0 0 auto}
    .pay-val{flex:1;min-width:0;color:#0f172a;font-weight:700}
    .wrap-any{overflow-wrap:anywhere;word-break:break-word}
    .total-row td{border-top:1px solid #0f172a;font-weight:700;padding:1.5mm 2.8mm}
    .td-total-lbl{text-align:right}
    .td-total-amt{text-align:right;border-left:1px solid #0f172a;border-right:1px solid #0f172a;white-space:nowrap}
    .words-row td{border-top:1px solid #0f172a;border-bottom:1px solid #0f172a;padding:1.7mm 2.8mm;font-weight:700;font-size:8.2pt}
    .td-words{text-align:center;border-right:1px solid #0f172a;overflow-wrap:anywhere}
    .receipt-footer{position:relative;z-index:1;display:flex;justify-content:space-between;align-items:flex-end;gap:4mm;padding:2.5mm 4mm 2.8mm}
    .legal-notes{flex:1;min-width:0;font-size:7.6pt;line-height:1.35;color:#1e293b}
    .muted-note{color:#64748b;margin-top:0.8mm;font-size:7.1pt}
    .signatory-box{flex:0 0 auto;text-align:right;min-width:44mm}
    .signature-img{max-height:10mm;max-width:34mm;object-fit:contain;margin-left:auto;display:block;margin-bottom:1mm}
    .signature-space{height:6mm}
    .sign-off{font-size:8.6pt;font-weight:700;color:#0f172a}
    .signatory-title{font-size:7pt;color:#475569;margin-top:0.4mm}
    .single-footer-note{margin-top:2mm;font-size:8.4pt;font-weight:700;color:#0f172a}
    @media print{
      html,body{width:auto;height:auto;margin:0;padding:0;background:#fff !important}
      .sheet{width:100% !important;max-width:none !important;margin:0 !important;padding:0 !important}
      .no-print{display:none !important}
      .copy-stack,.copy-wrap,.copy-card{break-inside:avoid;page-break-inside:avoid}
    }
  </style></head><body><main class="sheet">${bodyMarkup}</main>${printScript}</body></html>`;
}
