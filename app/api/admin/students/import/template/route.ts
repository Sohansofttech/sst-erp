import { NextRequest, NextResponse } from "next/server";
import { resolveAdminContext, handleAdminApiError } from "@/lib/security/admin-auth";
import { PERMISSIONS } from "@/lib/security/rbac";
import { buildCsvTemplate, buildXlsxTemplateBuffer } from "@/lib/services/student-import.service";
import { requireReadReq } from "@/lib/security/support-access";

let cachedCsvTemplate: string | null = null;
let cachedXlsxBufferPromise: Promise<Buffer> | null = null;

function getCachedCsvTemplate(): string {
  if (cachedCsvTemplate === null) {
    cachedCsvTemplate = buildCsvTemplate();
  }
  return cachedCsvTemplate;
}

function getCachedXlsxTemplate(): Promise<Buffer> {
  if (!cachedXlsxBufferPromise) {
    cachedXlsxBufferPromise = buildXlsxTemplateBuffer().catch((err) => {
      cachedXlsxBufferPromise = null;
      throw err;
    });
  }
  return cachedXlsxBufferPromise;
}

export async function GET(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req, { requiredPermission: PERMISSIONS.STUDENTS_IMPORT });
    await requireReadReq(req, institutionId);
    const format = (req.nextUrl.searchParams.get("format") || "csv").toLowerCase();

    if (format === "xlsx") {
      const buffer = await getCachedXlsxTemplate();
      return new NextResponse(new Uint8Array(buffer), {
        status: 200,
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": 'attachment; filename="sst-erp-student-import-template.xlsx"',
          "Cache-Control": "private, max-age=3600",
        },
      });
    }

    const csv = getCachedCsvTemplate();
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="sst-erp-student-import-template.csv"',
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
