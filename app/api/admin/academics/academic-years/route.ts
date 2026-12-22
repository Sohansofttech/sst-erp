import { NextRequest, NextResponse } from "next/server";
import { resolveAdminContext, handleAdminApiError } from "@/lib/security/admin-auth";
import { ADMIN_PORTAL_ROLES, hasPermission, PERMISSIONS } from "@/lib/security/rbac";
import { ForbiddenError } from "@/lib/auth/session";
import { isSchoolInstitution } from "@/lib/institution-type-config";
import { isSchoolInstitutionId } from "@/lib/security/school-gate";
import {
  getAcademicYears,
  createAcademicYear,
  updateAcademicYear,
  adminAcademicYearsCache,
} from "@/lib/services/institution-admin.service";
import db from "@/lib/db";
import { parseDateSafely, DateValidationError } from "@/lib/utils/date-parser";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";

class ApiError extends Error {
  statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.name = "ApiError";
  }
}

function mapSubmittedTerms(terms: any) {
  if (terms === undefined) return undefined;
  if (!Array.isArray(terms)) {
    throw new ApiError(400, "Terms must be an array.");
  }

  return terms.map((t: any, index: number) => {
    const tName = typeof t?.name === "string" ? t.name.trim() : "";
    if (!tName) {
      throw new ApiError(400, `Term #${index + 1} must have a valid title.`);
    }

    const tStart = parseDateSafely(t?.startDate, `Term "${tName}" start date`);
    const tEnd = parseDateSafely(t?.endDate, `Term "${tName}" end date`);

    return {
      ...(typeof t?.id === "string" && t.id.trim() ? { id: t.id.trim() } : {}),
      name: tName,
      termNumber: t?.termNumber || index + 1,
      startDate: tStart,
      endDate: tEnd,
      isCurrent: Boolean(t?.isCurrent),
    };
  });
}

export async function GET(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req, {
      allowedRoles: [...ADMIN_PORTAL_ROLES],
    });
    await requireReadReq(req, institutionId);
    const academicYears = await getAcademicYears(institutionId);

    return NextResponse.json({
      success: true,
      data: academicYears,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { institutionId, permissions, userRole, institutionType } = await resolveAdminContext(req);
    await requireWriteReq(req, institutionId);
    const isSchool =
      institutionType !== undefined
        ? isSchoolInstitution(institutionType)
        : await isSchoolInstitutionId(institutionId);
    if (isSchool && !hasPermission(permissions, PERMISSIONS.ACADEMICS_WRITE, userRole)) {
      throw new ForbiddenError("Forbidden: Missing academics:write permission.");
    }
    const body = await req.json();

    const trimmedName = typeof body?.name === "string" ? body.name.trim() : "";
    if (!trimmedName || !body?.startDate || !body?.endDate) {
      return NextResponse.json(
        { success: false, error: "Academic year name, start date, and end date are required." },
        { status: 400 }
      );
    }

    const parsedAYStart = parseDateSafely(body.startDate, "Academic year start date");
    const parsedAYEnd = parseDateSafely(body.endDate, "Academic year end date");
    if (parsedAYStart >= parsedAYEnd) {
      return NextResponse.json(
        { success: false, error: "Academic year start date must precede end date." },
        { status: 400 }
      );
    }

    const mappedTerms = mapSubmittedTerms(body.terms);
    const isCurr = body.isCurrent ?? body.isActive;
    const ay = await createAcademicYear(institutionId, {
      name: trimmedName,
      startDate: parsedAYStart,
      endDate: parsedAYEnd,
      isCurrent: isCurr,
      terms: mappedTerms,
    });

    return NextResponse.json({
      success: true,
      message: "Academic year created successfully.",
      data: ay,
    });
  } catch (error: any) {
    if (error instanceof ApiError || error instanceof DateValidationError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.statusCode });
    }
    return handleAdminApiError(error);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { institutionId, permissions, userRole, institutionType } = await resolveAdminContext(req);
    await requireWriteReq(req, institutionId);
    const isSchool =
      institutionType !== undefined
        ? isSchoolInstitution(institutionType)
        : await isSchoolInstitutionId(institutionId);
    if (isSchool && !hasPermission(permissions, PERMISSIONS.ACADEMICS_WRITE, userRole)) {
      throw new ForbiddenError("Forbidden: Missing academics:write permission.");
    }
    const body = await req.json();
    const { id, isCurrent, isActive, name, startDate, endDate, terms } = body ?? {};

    if (typeof id !== "string" || !id.trim()) {
      return NextResponse.json({ success: false, error: "Academic Year ID required." }, { status: 400 });
    }

    if (name !== undefined && (typeof name !== "string" || !name.trim())) {
      return NextResponse.json({ success: false, error: "Academic year name is required." }, { status: 400 });
    }

    const parsedAYStart = startDate !== undefined ? parseDateSafely(startDate, "Academic year start date") : undefined;
    const parsedAYEnd = endDate !== undefined ? parseDateSafely(endDate, "Academic year end date") : undefined;
    const mappedTerms = mapSubmittedTerms(terms);
    const currentFlag =
      typeof isCurrent === "boolean" ? isCurrent : (typeof isActive === "boolean" ? isActive : undefined);

    const updated = await updateAcademicYear(institutionId, {
      id: id.trim(),
      name: typeof name === "string" ? name.trim() : undefined,
      startDate: parsedAYStart,
      endDate: parsedAYEnd,
      isCurrent: currentFlag,
      terms: mappedTerms,
    });

    return NextResponse.json({
      success: true,
      message: "Academic year updated successfully.",
      data: updated,
    });
  } catch (error: any) {
    if (error instanceof ApiError || error instanceof DateValidationError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.statusCode });
    }
    return handleAdminApiError(error);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { institutionId, permissions, userRole, institutionType } = await resolveAdminContext(req);
    await requireWriteReq(req, institutionId);
    const isSchool =
      institutionType !== undefined
        ? isSchoolInstitution(institutionType)
        : await isSchoolInstitutionId(institutionId);
    if (isSchool && !hasPermission(permissions, PERMISSIONS.ACADEMICS_WRITE, userRole)) {
      throw new ForbiddenError("Forbidden: Missing academics:write permission.");
    }
    const id = req.nextUrl.searchParams.get("id");

    if (!id || !id.trim()) {
      return NextResponse.json({ success: false, error: "Academic Year ID required." }, { status: 400 });
    }
    const cleanId = id.trim();

    await db.$transaction(async (tx) => {
      const [academicYear] = await tx.$queryRaw<Array<{ isCurrent: boolean }>>`
        SELECT "isCurrent"
        FROM academic_years
        WHERE id = ${cleanId} AND "institutionId" = ${institutionId}
        FOR UPDATE
      `;

      if (!academicYear) {
        throw new ApiError(404, "Academic year not found or access denied.");
      }
      if (academicYear.isCurrent) {
        throw new ApiError(409, "The active academic year cannot be deleted. Set another year as active first.");
      }

      const tableCheck: any[] = await tx.$queryRaw`SELECT to_regclass('public.academic_terms')::text as tbl;`;
      try {
        if (tableCheck && tableCheck[0]?.tbl !== null) {
          await tx.$executeRaw`
            DELETE FROM academic_terms
            WHERE "academicYearId" = ${cleanId} AND "institutionId" = ${institutionId}
          `;
        }

        const result = await tx.academicYear.deleteMany({
          where: { id: cleanId, institutionId, isCurrent: false },
        });

        if (result.count === 0) {
          throw new ApiError(404, "Academic year not found or access denied.");
        }
      } catch (err: any) {
        const code = err?.code || err?.cause?.code || err?.meta?.driverAdapterError?.cause?.originalCode;
        if (code === "P2003" || code === "23503") {
          throw new ApiError(
            409,
            "Academic year cannot be deleted because it has linked enrollments, fee assignments, or academic records."
          );
        }
        throw err;
      }
    });

    adminAcademicYearsCache.delete(institutionId);

    return NextResponse.json({
      success: true,
      message: "Academic year deleted successfully.",
    });
  } catch (error: any) {
    if (error instanceof ApiError || error instanceof DateValidationError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.statusCode });
    }
    return handleAdminApiError(error);
  }
}
