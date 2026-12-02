import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

export interface PdfStudentRow {
  page: number;
  name: string;
  rollNumber: string;
  admissionNumber: string;
  sourceAdmission: string;
  phone: string;
  dateOfBirth: string;
  fatherName: string;
  course: string;
  academicFee: string;
  feePaid: string;
  feeBalance: string;
  paidToPrincipal: string;
  photoFragment: string;
}

export interface PdfPaymentRow {
  page: number;
  kind: string;
  studentName: string;
  studentId: string;
  year: string;
  program: string;
  amount: string;
  paymentMode: string;
  referenceDate: string;
  receiptNumber: string;
  referenceNumber: string;
  status: string;
  paymentId: string;
  phone: string;
  amountInWords: string;
  createdBy: string;
  sourceNote: string;
  smsSent: string;
  receiptLink: string;
  paymentLink: string;
  paidTime: string;
  webhookStatus: string;
}

export interface PdfStudentDocument {
  students: PdfStudentRow[];
  payments: PdfPaymentRow[];
  academicYear: string;
}

interface TextItem {
  text: string;
  x: number;
  y: number;
}

const MAX_PAGES = 200;
const MAX_ROWS = 5000;

function valueAt(items: TextItem[], y: number, minX: number, maxX: number): string {
  return items.filter((item) => Math.abs(item.y - y) < 3 && item.x >= minX && item.x < maxX)
    .sort((a, b) => a.x - b.x).map((item) => item.text).join(" ").trim();
}

export function isMissingPdfValue(value: string): boolean {
  return !value.trim() || /^(?:to be updated|tbg|na|n\/a|-|temp(?:orary)?(?:[-\s].*)?)$/i.test(value.trim());
}

function isRosterHeader(items: TextItem[]): boolean {
  const text = items.map((item) => item.text.toLowerCase());
  return text.includes("academic fee") && text.includes("fee paid") && text.includes("balance") &&
    (text.includes("student name") || text.includes("column 1"));
}

function rosterNames(items: TextItem[]): TextItem[] {
  return items.filter((item) =>
    item.x >= 50 && item.x < 150 && !/^(?:student name|column 1)$/i.test(item.text) &&
    items.some((other) =>
      Math.abs(other.y - item.y) < 3 && other.x >= 220 && other.x < 260 && /^\d[\d,]*$/.test(other.text)
    ),
  ).sort((a, b) => b.y - a.y);
}

function emptyStudent(page: number, name: string): PdfStudentRow {
  return {
    page, name, rollNumber: "", admissionNumber: "", sourceAdmission: "", phone: "",
    dateOfBirth: "", fatherName: "", course: "", academicFee: "", feePaid: "",
    feeBalance: "", paidToPrincipal: "", photoFragment: "",
  };
}

function paymentNames(items: TextItem[]): TextItem[] {
  return items.filter((item) =>
    item.x >= 50 && item.x < 145 && !/^student name$/i.test(item.text) &&
    items.some((other) => Math.abs(other.y - item.y) < 3 && other.x >= 335 && other.x < 405 && /^\d[\d,.]*$/.test(other.text)),
  ).sort((a, b) => b.y - a.y);
}

function extractPayments(pages: TextItem[][]): PdfPaymentRow[] {
  const payments: PdfPaymentRow[] = [];
  for (let i = 0; i < pages.length; i++) {
    const headings = pages[i].filter((item) => item.y > 770).map((item) => item.text.toLowerCase());
    if (headings.includes("student name") && headings.includes("year") &&
        headings.includes("program") && headings.includes("amount") &&
        headings.some((text) => text.startsWith("payment"))) {
      const dateOnFirstPage = headings.includes("ref date");
      const width = dateOnFirstPage ? 7 : 5;
      for (let start = i; start + 1 < pages.length; start += width) {
        if (start !== i && pages[start].some((item) => /^student name$/i.test(item.text))) break;
        const names = paymentNames(pages[start]);
        if (!names.length) break;
        for (const item of names) {
          const first = pages[start];
          const second = pages[start + 1];
          payments.push({
            page: start + 1, kind: "Receipt history", studentName: item.text, studentId: "",
            year: valueAt(first, item.y, 145, 235),
            program: valueAt(first, item.y, 235, 335),
            amount: valueAt(first, item.y, 335, 405),
            paymentMode: valueAt(first, item.y, 405, 470),
            referenceDate: dateOnFirstPage ? valueAt(first, item.y, 470, 560) : valueAt(second, item.y, 50, 140),
            receiptNumber: dateOnFirstPage ? valueAt(second, item.y, 50, 140) : valueAt(second, item.y, 140, 225),
            referenceNumber: dateOnFirstPage ? valueAt(second, item.y, 355, 560) : valueAt(second, item.y, 430, 560),
            amountInWords: valueAt(second, item.y, dateOnFirstPage ? 140 : 225, dateOnFirstPage ? 355 : 430),
            sourceNote: valueAt(pages[start + 2] ?? [], item.y, 50, dateOnFirstPage ? 250 : 550),
            createdBy: valueAt(pages[start + (dateOnFirstPage ? 3 : 2)] ?? [], item.y, dateOnFirstPage ? 50 : 250, 550),
            smsSent: valueAt(pages[start + (dateOnFirstPage ? 4 : 3)] ?? [], item.y, 50, dateOnFirstPage ? 550 : 200),
            receiptLink: valueAt(pages[start + (dateOnFirstPage ? 5 : 3)] ?? [], item.y, dateOnFirstPage ? 50 : 250, 550),
            paymentId: valueAt(pages[start + (dateOnFirstPage ? 6 : 4)] ?? [], item.y, 50, 550),
            status: "", phone: "", paymentLink: "", paidTime: "", webhookStatus: "",
          });
        }
      }
    }

    if (headings.includes("payment id") && headings.includes("student id") && headings.includes("status")) {
      const next = pages[i + 1] ?? [];
      for (const item of pages[i].filter((entry) => entry.x >= 50 && entry.x < 125 && entry.y < 770)) {
        const amountAndStatus = valueAt(pages[i], item.y, 350, 550);
        const match = amountAndStatus.match(/^([\d,.]+)\s+(.+)$/);
        payments.push({
          page: i + 1, kind: "Payment status", studentName: valueAt(pages[i], item.y, 200, 280),
          studentId: valueAt(pages[i], item.y, 125, 200), year: "", program: "",
          amount: match?.[1] ?? amountAndStatus, paymentMode: "", referenceDate: valueAt(next, item.y, 200, 280),
          receiptNumber: valueAt(next, item.y, 350, 430), referenceNumber: valueAt(next, item.y, 125, 200),
          status: match?.[2] ?? "", paymentId: item.text, phone: valueAt(pages[i], item.y, 280, 350),
          paymentLink: valueAt(next, item.y, 50, 125), paidTime: valueAt(next, item.y, 280, 350),
          webhookStatus: valueAt(next, item.y, 430, 550),
          amountInWords: "", createdBy: "", sourceNote: "", smsSent: "", receiptLink: "",
        });
      }
    }
  }
  if (payments.length > MAX_ROWS) throw new Error(`PDF exceeds the ${MAX_ROWS}-payment-row limit.`);
  return payments;
}

/** Reads the tiled roster and keeps financial tables separate from student identities. */
export async function parseStudentPdf(buffer: Uint8Array): Promise<PdfStudentDocument> {
  if (!buffer.length || buffer.length > 10 * 1024 * 1024) throw new Error("PDF must be between 1 byte and 10 MB.");
  if (new TextDecoder().decode(buffer.slice(0, 5)) !== "%PDF-") throw new Error("The uploaded file is not a PDF.");

  const task = getDocument({ data: Uint8Array.from(buffer), useSystemFonts: true });
  try {
    const pdf = await task.promise;
    if (pdf.numPages > MAX_PAGES) throw new Error(`PDF exceeds the ${MAX_PAGES}-page limit.`);
    const pages: TextItem[][] = [];
    for (let page = 1; page <= pdf.numPages; page++) {
      const content = await (await pdf.getPage(page)).getTextContent();
      pages.push(content.items.flatMap((item) =>
        "str" in item && item.str.trim()
          ? [{ text: item.str.trim(), x: item.transform[4], y: item.transform[5] }]
          : [],
      ));
    }

    const students: PdfStudentRow[] = [];
    for (let i = 0; i < pages.length; i++) {
      if (!isRosterHeader(pages[i])) continue;
      const inlineAdmission = pages[i].some((item) => /admission\s*\/\s*sats number/i.test(item.text));
      const detailHeadings = pages[i + 1]?.map((item) => item.text.toLowerCase()) ?? [];
      if (!detailHeadings.includes("phone") ||
          (!inlineAdmission && !detailHeadings.some((text) => /admission\s*\/\s*sats number/.test(text)))) {
        throw new Error("The PDF roster column pages could not be matched safely.");
      }
      for (let start = i; start < pages.length; start += 3) {
        if (start !== i && (isRosterHeader(pages[start]) || rosterNames(pages[start]).length === 0)) break;
        if (start + 2 >= pages.length) throw new Error("The PDF roster has incomplete column pages.");
        const details = pages[start + 1];
        const extra = pages[start + 2];
        for (const item of rosterNames(pages[start])) {
          const admission = inlineAdmission
            ? valueAt(pages[start], item.y, 410, 550)
            : valueAt(details, item.y, 50, 180);
          const phoneText = inlineAdmission
            ? valueAt(details, item.y, 70, 135)
            : valueAt(details, item.y, 220, 295);
          const embeddedPhoto = phoneText.match(/https?:\/\/\S+/i)?.[0] ?? "";
          const photo = valueAt(details, item.y, inlineAdmission ? 140 : 295, inlineAdmission ? 220 : 380);
          students.push({
            ...emptyStudent(start + 1, item.text),
            sourceAdmission: admission,
            admissionNumber: isMissingPdfValue(admission) ? "" : admission,
            phone: phoneText.split(/\s+https?:/i)[0].trim(),
            dateOfBirth: inlineAdmission
              ? valueAt(details, item.y, 395, 550)
              : valueAt(extra, item.y, 180, 318),
            fatherName: valueAt(details, item.y, inlineAdmission ? 220 : 380, inlineAdmission ? 310 : 550),
            course: valueAt(inlineAdmission ? details : extra, item.y, inlineAdmission ? 310 : 50, inlineAdmission ? 395 : 180),
            academicFee: valueAt(pages[start], item.y, 160, 262),
            feePaid: valueAt(pages[start], item.y, 262, 330),
            feeBalance: valueAt(pages[start], item.y, 330, 410),
            paidToPrincipal: valueAt(extra, item.y, inlineAdmission ? 50 : 318, 550),
            photoFragment: [embeddedPhoto, photo].filter(Boolean).join(" "),
          });
        }
      }
    }
    if (!students.length) throw new Error("No supported student roster was found. Scanned PDFs and other table layouts are not supported.");

    const names = new Set(students.map((row) => row.name.toLowerCase().replace(/\s+/g, " ").trim()));
    let listStarted = false;
    for (let i = 0; i < pages.length; i++) {
      const heading = pages[i].filter((item) => item.y > 770);
      const nameHeaders = heading.filter((item) => /^name$/i.test(item.text)).length;
      const numberHeaders = heading.filter((item) => /^no$/i.test(item.text)).length;
      const isList: boolean = (nameHeaders >= 2 && numberHeaders >= 2) ||
        (listStarted && nameHeaders === 1 && heading.length === 1);
      listStarted = isList;
      if (!isList) continue;
      for (const item of pages[i].filter((entry) => entry.y < 770 && entry.x >= 50 && entry.x < 400)) {
        const name = item.text.replace(/^\d+\s+/, "").trim();
        if (!name || /^\d+$/.test(name)) continue;
        const key = name.toLowerCase().replace(/\s+/g, " ");
        if (!names.has(key)) {
          students.push(emptyStudent(i + 1, name));
          names.add(key);
        }
      }
    }
    if (students.length > MAX_ROWS) throw new Error(`PDF exceeds the ${MAX_ROWS}-student-row limit.`);
    const yearPage = pages.find((page) =>
      page.some((item) => /^academic year$/i.test(item.text)) && page.some((item) => /^active$/i.test(item.text)),
    );
    const academicYear = yearPage?.find((item) => /^\d{4}\s*[-/]\s*\d{2,4}$/.test(item.text))?.text ?? "";
    return { students, payments: extractPayments(pages), academicYear };
  } finally {
    await task.destroy();
  }
}
