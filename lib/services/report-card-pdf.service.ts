import db from "@/lib/db"
import { resolveInstitutionBranding } from "@/lib/services/institution-branding.service"
import type { StudentReportCard } from "@/types/teacher"

const MAX_IMAGE_BYTES = 2 * 1024 * 1024

function decodeBase64Image(value: unknown): Buffer | null {
  if (typeof value !== "string" || !value.trim()) return null
  const raw = value.replace(/^data:image\/[a-z0-9.+-]+;base64,/i, "").trim()
  if (!raw) return null
  try {
    const buffer = Buffer.from(raw, "base64")
    return buffer.length > 0 && buffer.length <= MAX_IMAGE_BYTES ? buffer : null
  } catch {
    return null
  }
}

async function fetchImageBuffer(url: string | null): Promise<Buffer | null> {
  if (!url) return null
  const decoded = decodeBase64Image(url)
  if (decoded) return decoded
  if (!/^https?:\/\//i.test(url)) return null
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(3500) })
    if (!response.ok) return null
    const contentType = response.headers.get("content-type") || ""
    if (!contentType.startsWith("image/")) return null
    const buffer = Buffer.from(await response.arrayBuffer())
    return buffer.length > 0 && buffer.length <= MAX_IMAGE_BYTES ? buffer : null
  } catch {
    return null
  }
}

export async function renderReportCardPdf(params: {
  institutionId: string
  reportCard: StudentReportCard
}): Promise<Buffer> {
  const { institutionId, reportCard } = params
  const [institution, branding] = await Promise.all([
    db.institution.findUnique({
      where: { id: institutionId },
      select: {
        name: true,
        address: true,
        city: true,
        state: true,
        phone: true,
        email: true,
        website: true,
      },
    }),
    resolveInstitutionBranding(institutionId, "Campus Institution").catch(() => null),
  ])

  const institutionName = branding?.displayName || institution?.name || "Campus Institution"
  const logoBuffer = await fetchImageBuffer(branding?.logoUrl ?? null)
  const addressParts = [institution?.address, institution?.city, institution?.state].filter(Boolean)
  const contactParts = [institution?.phone, institution?.email, institution?.website].filter(Boolean)

  const { default: PDFDocument } = await import("pdfkit")
  const doc = new PDFDocument({
    size: "A4",
    margin: 36,
    info: {
      Title: `Report Card - ${reportCard.student.fullName} (${reportCard.examName})`,
      Author: institutionName,
      Subject: "Official Academic Report Card",
    },
  })

  const chunks: Buffer[] = []
  doc.on("data", (chunk: Buffer) => chunks.push(Buffer.from(chunk)))
  const completed = new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)))
    doc.on("error", reject)
  })

  const left = 36
  const pageWidth = doc.page.width - left * 2
  const primaryNavy = "#123B5A"
  const accentAmber = "#F5A000"
  const slateMuted = "#475569"
  const borderGray = "#CBD5E1"

  // Outer border
  doc.rect(24, 24, doc.page.width - 48, doc.page.height - 48).lineWidth(1.2).stroke(primaryNavy)

  // Header
  let y = 40
  if (logoBuffer) {
    try {
      doc.image(logoBuffer, left, y, { fit: [48, 48] })
    } catch {}
  }

  doc
    .font("Helvetica-Bold")
    .fontSize(16)
    .fillColor(primaryNavy)
    .text(institutionName.toUpperCase(), left, y, {
      width: pageWidth,
      align: "center",
    })

  y += 20
  if (addressParts.length > 0) {
    doc
      .font("Helvetica")
      .fontSize(8.5)
      .fillColor(slateMuted)
      .text(addressParts.join(", "), left, y, { width: pageWidth, align: "center" })
    y += 12
  }
  if (contactParts.length > 0) {
    doc
      .font("Helvetica")
      .fontSize(8)
      .fillColor(slateMuted)
      .text(contactParts.join("  |  "), left, y, { width: pageWidth, align: "center" })
    y += 12
  }

  y += 4
  doc.rect(left, y, pageWidth, 24).fill(primaryNavy)
  doc
    .font("Helvetica-Bold")
    .fontSize(11)
    .fillColor("#FFFFFF")
    .text(
      `OFFICIAL REPORT CARD  •  ${reportCard.examName.toUpperCase()}  •  AY ${reportCard.academicYearName}`,
      left + 8,
      y + 7,
      { width: pageWidth - 16, align: "center" }
    )

  y += 34

  // Student Metadata Grid
  doc.rect(left, y, pageWidth, 62).lineWidth(0.8).stroke(borderGray)
  const col1X = left + 10
  const col2X = left + pageWidth * 0.36
  const col3X = left + pageWidth * 0.7

  const drawMeta = (label: string, val: string, x: number, rowY: number, width: number) => {
    doc.font("Helvetica").fontSize(7.5).fillColor(slateMuted).text(label.toUpperCase(), x, rowY, { width })
    doc.font("Helvetica-Bold").fontSize(9.5).fillColor("#0F172A").text(val || "—", x, rowY + 10, { width, ellipsis: true })
  }

  drawMeta("Student Name", reportCard.student.fullName, col1X, y + 8, pageWidth * 0.32)
  drawMeta("Roll Number", reportCard.student.rollNumber, col2X, y + 8, pageWidth * 0.3)
  drawMeta("Admission No", reportCard.student.admissionNumber, col3X, y + 8, pageWidth * 0.27)

  drawMeta("Class & Section", `${reportCard.className} - ${reportCard.section}`, col1X, y + 35, pageWidth * 0.32)
  drawMeta(
    "Attendance",
    reportCard.attendance.percentage !== null
      ? `${reportCard.attendance.presentDays}/${reportCard.attendance.totalDays} (${reportCard.attendance.percentage}%)`
      : "N/A",
    col2X,
    y + 35,
    pageWidth * 0.3
  )
  drawMeta("Academic Standing", reportCard.standingTag, col3X, y + 35, pageWidth * 0.27)

  y += 74

  // Subject Marks Table
  const cols = [
    { label: "SUBJECT", w: pageWidth * 0.33, align: "left" as const },
    { label: "THEORY", w: pageWidth * 0.11, align: "center" as const },
    { label: "PRAC / IA", w: pageWidth * 0.11, align: "center" as const },
    { label: "TOTAL", w: pageWidth * 0.13, align: "center" as const },
    { label: "GRADE", w: pageWidth * 0.09, align: "center" as const },
    { label: "STATUS", w: pageWidth * 0.1, align: "center" as const },
    { label: "REMARKS", w: pageWidth * 0.13, align: "left" as const },
  ]

  doc.rect(left, y, pageWidth, 22).fill("#EEF1F5")
  doc.rect(left, y, pageWidth, 22).lineWidth(0.8).stroke(borderGray)
  let cx = left
  for (const col of cols) {
    doc
      .font("Helvetica-Bold")
      .fontSize(7.5)
      .fillColor(primaryNavy)
      .text(col.label, cx + 4, y + 7, { width: col.w - 8, align: col.align })
    cx += col.w
  }
  y += 22

  for (let i = 0; i < reportCard.subjects.length; i++) {
    const sub = reportCard.subjects[i]
    const rowH = 24
    if (i % 2 === 1) {
      doc.rect(left, y, pageWidth, rowH).fill("#F8FAFC")
    }
    doc.rect(left, y, pageWidth, rowH).lineWidth(0.5).stroke("#E2E8F0")

    const values = [
      `${sub.subjectName} (${sub.subjectCode})`,
      sub.isAbsent ? "AB" : sub.theoryMarks !== null ? `${sub.theoryMarks}/${sub.maxTheoryMarks}` : "—",
      sub.isAbsent ? "AB" : sub.practicalMarks !== null ? `${sub.practicalMarks}/${sub.maxPracticalMarks}` : "—",
      sub.isAbsent ? "AB" : sub.totalMarks !== null ? `${sub.totalMarks}/${sub.maxMarks}` : "—",
      sub.grade || "—",
      sub.isAbsent ? "AB" : sub.totalMarks === null ? "PENDING" : sub.isPassed ? "PASS" : "FAIL",
      sub.remarks || "—",
    ]

    cx = left
    for (let j = 0; j < cols.length; j++) {
      doc
        .font(j === 0 || j === 3 || j === 4 ? "Helvetica-Bold" : "Helvetica")
        .fontSize(8)
        .fillColor(
          j === 5 && values[5] === "FAIL"
            ? "#B91C1C"
            : j === 5 && values[5] === "PASS"
              ? "#047857"
              : "#1E293B"
        )
        .text(values[j], cx + 4, y + 7, {
          width: cols[j].w - 8,
          align: cols[j].align,
          ellipsis: true,
          lineBreak: false,
        })
      cx += cols[j].w
    }
    y += rowH
  }

  // Grand Total Strip
  doc.rect(left, y, pageWidth, 26).fill(primaryNavy)
  doc
    .font("Helvetica-Bold")
    .fontSize(9)
    .fillColor("#FFFFFF")
    .text("GRAND TOTAL", left + 8, y + 8, { width: 140 })
  const rankText = reportCard.totals.rank
    ? `   |   Rank: #${reportCard.totals.rank}/${reportCard.totals.sectionSize}`
    : ""
  doc
    .font("Helvetica-Bold")
    .fontSize(9.5)
    .fillColor(accentAmber)
    .text(
      `${reportCard.totals.obtainedMarks} / ${reportCard.totals.maxMarks} (${reportCard.totals.percentage}%)   |   Grade: ${reportCard.totals.overallGrade}   |   SGPA: ${reportCard.totals.sgpa.toFixed(2)}${rankText}   |   Result: ${reportCard.totals.resultStatus}`,
      left + 115,
      y + 8,
      { width: pageWidth - 123, align: "right" }
    )

  y += 38

  // Remarks Box
  doc.rect(left, y, pageWidth, 68).lineWidth(0.8).stroke(borderGray)
  doc
    .font("Helvetica-Bold")
    .fontSize(8.5)
    .fillColor(primaryNavy)
    .text("CLASS TEACHER'S REMARKS & RECOMMENDATION", left + 10, y + 8)
  doc
    .font("Helvetica")
    .fontSize(9)
    .fillColor("#1E293B")
    .text(
      reportCard.classTeacherRemark || "Consistent progress observed during the academic term.",
      left + 10,
      y + 22,
      { width: pageWidth - 20, height: 38 }
    )

  y += 80

  if (reportCard.hodRemarks) {
    doc.rect(left, y, pageWidth, 44).lineWidth(0.6).stroke(borderGray)
    doc
      .font("Helvetica-Bold")
      .fontSize(8)
      .fillColor(primaryNavy)
      .text("HEAD OF DEPARTMENT ENDORSEMENT", left + 10, y + 7)
    doc
      .font("Helvetica")
      .fontSize(8.5)
      .fillColor(slateMuted)
      .text(reportCard.hodRemarks, left + 10, y + 19, { width: pageWidth - 20 })
    y += 56
  }

  // Signatures & Verification Footer
  const sigY = Math.max(y + 24, doc.page.height - 108)
  const sigWidth = (pageWidth - 40) / 3

  const drawSig = (x: number, name: string, roleLabel: string) => {
    doc.moveTo(x, sigY).lineTo(x + sigWidth, sigY).lineWidth(0.8).stroke("#64748B")
    doc.font("Helvetica-Bold").fontSize(8.5).fillColor("#0F172A").text(name, x, sigY + 5, { width: sigWidth, align: "center" })
    doc.font("Helvetica").fontSize(7.5).fillColor(slateMuted).text(roleLabel, x, sigY + 17, { width: sigWidth, align: "center" })
  }

  drawSig(left, reportCard.classTeacherName || "Class Teacher", "Class Teacher")
  drawSig(left + sigWidth + 20, reportCard.hodName || "Head of Department", "Head of Department")
  drawSig(left + (sigWidth + 20) * 2, institutionName, "Controller of Examinations")

  doc
    .font("Helvetica")
    .fontSize(7)
    .fillColor(slateMuted)
    .text(
      `Published: ${new Date(reportCard.publishedAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}   •   Status: ${reportCard.status.toUpperCase()}   •   Ref: ${reportCard.id}`,
      left,
      doc.page.height - 42,
      { width: pageWidth, align: "center" }
    )

  doc.end()
  return completed
}
