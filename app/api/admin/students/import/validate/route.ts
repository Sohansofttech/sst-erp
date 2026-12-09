import { NextRequest, NextResponse } from "next/server";
import { requireActiveSubscription, handleAdminApiError } from "@/lib/security/admin-auth";
import { PERMISSIONS } from "@/lib/security/rbac";
import {
  applyColumnMapping,
  normalizeMappedImportRows,
  parseImportFileBuffer,
  validateStudentImportRows,
  type ImportTargetField,
  type MappedStudentRow,
} from "@/lib/services/student-import.service";
import { requireWriteReq } from "@/lib/security/support-access";
import { MAX_IMPORT_ROWS } from "@/lib/constants/student-import";


export async function POST(req: NextRequest) {
  try {
    const { institutionId } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.STUDENTS_IMPORT,
    });
    await requireWriteReq(req, institutionId);

    const contentType = req.headers.get("content-type") || "";
    let fileType: "CSV" | "XLSX" | "XLS" = "CSV";
    let fileName = "upload.csv";
    let headers: string[] = [];
    let mapped: MappedStudentRow[] = [];
    let mapping: Partial<Record<ImportTargetField, string>> = {};
    let worksheetCount = 1;
    let worksheetNames: string[] = ["CSV"];
    let worksheetSummaries: unknown[] = [];

    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      const file = formData.get("file");
      if (!file || !(file instanceof File)) {
        return NextResponse.json({ success: false, error: "Please upload a .csv, .xlsx or .xls file." }, { status: 400 });
      }
      fileName = file.name || "upload.csv";
      const arrayBuf = await file.arrayBuffer();
      const parsed = await parseImportFileBuffer(fileName, file.type || "", Buffer.from(arrayBuf));
      fileType = parsed.fileType;
      headers = parsed.headers;
      mapping = parsed.suggestedMapping;
      worksheetCount = parsed.worksheetCount;
      worksheetNames = parsed.worksheetNames;
      worksheetSummaries = parsed.worksheetSummaries;

      const customMappingRaw = formData.get("mapping");
      if (typeof customMappingRaw === "string" && customMappingRaw.trim()) {
        try {
          mapping = JSON.parse(customMappingRaw);
        } catch {
          return NextResponse.json({ success: false, error: "Invalid column mapping JSON." }, { status: 400 });
        }
      }
      mapped = applyColumnMapping(parsed.rows, mapping);
    } else {
      const body = await req.json();
      fileName = body.fileName || "upload.csv";
      fileType = body.fileType === "XLSX" ? "XLSX" : body.fileType === "XLS" ? "XLS" : "CSV";
      mapping = body.mapping && typeof body.mapping === "object" ? body.mapping : {};

      if (Array.isArray(body.mappedRows)) {
        if (body.mappedRows.length > MAX_IMPORT_ROWS) {
          return NextResponse.json(
            { success: false, error: `Maximum ${MAX_IMPORT_ROWS.toLocaleString()} rows supported per validation request.` },
            { status: 400 }
          );
        }
        headers = Array.isArray(body.headers) ? body.headers : [];
        mapped = normalizeMappedImportRows(body.mappedRows);
      } else if (Array.isArray(body.rawRows) && body.mapping) {
        if (body.rawRows.length > MAX_IMPORT_ROWS) {
          return NextResponse.json(
            { success: false, error: `Maximum ${MAX_IMPORT_ROWS.toLocaleString()} rows supported per validation request.` },
            { status: 400 }
          );
        }
        headers = Array.isArray(body.headers) ? body.headers : Object.keys(body.rawRows[0] || {});
        mapped = applyColumnMapping(body.rawRows, mapping);
      } else {
        return NextResponse.json(
          { success: false, error: "Either multipart file upload, mappedRows, or { rawRows, mapping } is required." },
          { status: 400 }
        );
      }
    }

    const validation = await validateStudentImportRows(institutionId, mapped);

    return NextResponse.json({
      success: true,
      data: {
        fileName,
        fileType,
        headers,
        mapping,
        results: validation.results,
        summary: validation.summary,
        worksheetCount,
        worksheetNames,
        worksheetSummaries,
      },
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
