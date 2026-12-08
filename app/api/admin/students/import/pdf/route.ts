import { NextRequest, NextResponse } from "next/server";
import { requireActiveSubscription, handleAdminApiError } from "@/lib/security/admin-auth";
import { PERMISSIONS } from "@/lib/security/rbac";
import { requireWriteReq } from "@/lib/security/support-access";
import { parseStudentPdf } from "@/lib/student-pdf-import";
import { getPdfStudentImportSchemaIssue, importPdfStudents, pdfStudentRowsSchema, validatePdfStudents } from "@/lib/services/student-pdf-import.service";
import db from "@/lib/db";

export async function POST(req: NextRequest) {
  try {
    const { institutionId, userId } = await requireActiveSubscription(req, { requiredPermission: PERMISSIONS.STUDENTS_IMPORT });
    await requireWriteReq(req, institutionId);
    if (!userId) return NextResponse.json({ success: false, error: "The authenticated user is unavailable." }, { status: 401 });
    if ((req.headers.get("content-type") || "").includes("multipart/form-data")) {
      const contentLength = Number(req.headers.get("content-length"));
      if (contentLength > 11 * 1024 * 1024) {
        return NextResponse.json({ success: false, error: "PDF exceeds the 10 MB limit." }, { status: 413 });
      }
      const file = (await req.formData()).get("file");
      if (!(file instanceof File) || !file.name.toLowerCase().endsWith(".pdf")) {
        return NextResponse.json({ success: false, error: "Select a PDF file." }, { status: 400 });
      }
      if (file.size === 0 || file.size > 10 * 1024 * 1024) {
        return NextResponse.json({ success: false, error: "PDF must be between 1 byte and 10 MB." }, { status: 400 });
      }
      let document;
      try {
        document = await parseStudentPdf(new Uint8Array(await file.arrayBuffer()));
      } catch (error) {
        console.error("[student-pdf-import] PDF parsing failed:", error);
        return NextResponse.json({ success: false, error: error instanceof Error ? error.message : "Could not read the PDF." }, { status: 400 });
      }
      const importBlockReason = await getPdfStudentImportSchemaIssue();
      const [results, institution] = await Promise.all([
        validatePdfStudents(institutionId, document.students, !importBlockReason),
        db.institution.findUnique({ where: { id: institutionId }, select: { id: true, name: true, code: true } }),
      ]);
      if (!institution) throw new Error("The authenticated institution is unavailable.");
      return NextResponse.json({ success: true, results, payments: document.payments, academicYear: document.academicYear, institution, importBlockReason });
    }

    const body = await req.json();
    const parsed = pdfStudentRowsSchema.safeParse(body.rows);
    if (!parsed.success || (body.action !== "validate" && body.action !== "import")) {
      return NextResponse.json({ success: false, error: "Invalid student rows or action." }, { status: 400 });
    }
    if (typeof body.expectedInstitutionId !== "string" || body.expectedInstitutionId !== institutionId) {
      return NextResponse.json({ success: false, error: "The active institution changed. Upload the PDF again before importing." }, { status: 409 });
    }
    const importBlockReason = await getPdfStudentImportSchemaIssue();
    if (importBlockReason) {
      return NextResponse.json({ success: false, error: importBlockReason }, { status: 409 });
    }
    if (body.action === "validate") {
      return NextResponse.json({ success: true, results: await validatePdfStudents(institutionId, parsed.data) });
    }
    return NextResponse.json({ success: true, data: await importPdfStudents(institutionId, parsed.data, userId) });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
