import { NextRequest, NextResponse } from "next/server";
import { resolveDivisionContext } from "@/lib/security/division-context";
import { handleAdminApiError } from "@/lib/security/admin-auth";
import { getClasses, createClass, updateClass } from "@/lib/services/institution-admin.service";
import db from "@/lib/db";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";

function parseClassSemester(
  value: unknown,
  defaultValue: number | null
): { value: number | null; error?: string } {
  if (value === undefined || value === null || value === "") {
    return { value: defaultValue };
  }
  const num = typeof value === "number" ? value : Number(String(value).trim());
  if (!Number.isInteger(num) || num < 1 || num > 16) {
    return { value: null, error: "Semester number must be a whole number between 1 and 16." };
  }
  return { value: num };
}

function normalizeOptionalDivisionId(raw: unknown): string | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  const trimmed = String(raw).trim();
  if (!trimmed || trimmed === "__ALL__") return null;
  return trimmed;
}

export async function GET(req: NextRequest) {
  try {
    const context = await resolveDivisionContext(req, undefined, { allowUnscoped: true });
    await requireReadReq(req, context.institutionId);
    const institutionId = context.institutionId;
    const requestedDiv = context.activeDivisionId;

    const classes = await getClasses(institutionId, requestedDiv);

    return NextResponse.json({
      success: true,
      data: classes,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const context = await resolveDivisionContext(req, undefined, { allowUnscoped: true });
    await requireWriteReq(req, context.institutionId);
    const institutionId = context.institutionId;

    let body: any;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ success: false, error: "Invalid request payload." }, { status: 400 });
    }

    const divisionType =
      context.activeDivisionType ||
      (context.institutionType === "SCHOOL" ? "SCHOOL" : "COLLEGE");
    const isNonCollege =
      divisionType === "SCHOOL" ||
      divisionType === "HIGHER_SECONDARY" ||
      divisionType === "MONTESSORI";

    const name = typeof body?.name === "string" ? body.name.trim() : "";
    const academicYearId = typeof body?.academicYearId === "string" ? body.academicYearId.trim() : "";
    const courseId = typeof body?.courseId === "string" ? body.courseId.trim() : "";

    if (isNonCollege) {
      if (!name || !academicYearId) {
        return NextResponse.json(
          { success: false, error: "Class name and academic year are required." },
          { status: 400 }
        );
      }
    } else {
      if (!name || !courseId || !academicYearId) {
        return NextResponse.json(
          { success: false, error: "Class name, course, and academic year are required." },
          { status: 400 }
        );
      }
    }

    const semParsed = parseClassSemester(body?.semester, isNonCollege ? null : 1);
    if (semParsed.error) {
      return NextResponse.json({ success: false, error: semParsed.error }, { status: 400 });
    }

    const newClass = await createClass(institutionId, {
      name,
      code: typeof body?.code === "string" ? body.code.trim().toUpperCase() : undefined,
      courseId: courseId || null,
      academicYearId,
      semester: semParsed.value,
      gradeLevel: typeof body?.gradeLevel === "string" ? body.gradeLevel.trim() || null : null,
      stream: typeof body?.stream === "string" ? body.stream.trim() || null : null,
      divisionId:
        normalizeOptionalDivisionId(context.activeDivisionId) ??
        normalizeOptionalDivisionId(body?.divisionId) ??
        null,
    });

    return NextResponse.json(
      {
        success: true,
        message: "Class created successfully.",
        data: newClass,
      },
      { status: 201 }
    );
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const context = await resolveDivisionContext(req, undefined, { allowUnscoped: true });
    await requireWriteReq(req, context.institutionId);
    const institutionId = context.institutionId;

    let body: any;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ success: false, error: "Invalid request payload." }, { status: 400 });
    }

    const { id, name, code, courseId, academicYearId, semester, gradeLevel, stream, divisionId } = body || {};
    const cleanId = typeof id === "string" ? id.trim() : "";

    if (!cleanId) {
      return NextResponse.json({ success: false, error: "Class ID required." }, { status: 400 });
    }

    let parsedSem: number | null | undefined = undefined;
    if (semester !== undefined) {
      const semResult = parseClassSemester(semester, null);
      if (semResult.error) {
        return NextResponse.json({ success: false, error: semResult.error }, { status: 400 });
      }
      parsedSem = semResult.value;
    }

    const updated = await updateClass(institutionId, cleanId, {
      ...(name !== undefined ? { name: typeof name === "string" ? name : "" } : {}),
      ...(code !== undefined ? { code: typeof code === "string" ? code : "" } : {}),
      ...(courseId !== undefined ? { courseId: courseId || null } : {}),
      ...(academicYearId !== undefined ? { academicYearId } : {}),
      ...(semester !== undefined ? { semester: parsedSem } : {}),
      ...(gradeLevel !== undefined ? { gradeLevel: typeof gradeLevel === "string" ? gradeLevel : null } : {}),
      ...(stream !== undefined ? { stream: typeof stream === "string" ? stream : null } : {}),
      ...(divisionId !== undefined ? { divisionId: normalizeOptionalDivisionId(divisionId) ?? null } : {}),
    });

    return NextResponse.json({
      success: true,
      message: "Class updated successfully.",
      data: updated,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const context = await resolveDivisionContext(req, undefined, { allowUnscoped: true });
    await requireWriteReq(req, context.institutionId);
    const institutionId = context.institutionId;
    const id = req.nextUrl.searchParams.get("id")?.trim();

    if (!id) {
      return NextResponse.json({ success: false, error: "Class ID required." }, { status: 400 });
    }

    // Safety guard: Check if active students are enrolled in this class
    const studentCount = await db.student.count({
      where: {
        institutionId,
        currentClassId: id,
        status: "ACTIVE",
      },
    });

    if (studentCount > 0) {
      return NextResponse.json(
        {
          success: false,
          error: `Cannot delete class with ${studentCount} active student enrollment(s).`,
        },
        { status: 400 }
      );
    }

    const deleted = await db.class.deleteMany({
      where: { id, institutionId },
    });

    if (deleted.count === 0) {
      return NextResponse.json(
        { success: false, error: "Class not found or access denied." },
        { status: 404 }
      );
    }

    return NextResponse.json({ success: true, message: "Class removed successfully." });
  } catch (error: any) {
    if (error?.code === "P2003") {
      return NextResponse.json(
        {
          success: false,
          error: "Cannot delete this class because it is still referenced by enrollments, attendance, or examination records.",
        },
        { status: 409 }
      );
    }
    if (error?.code === "P2023") {
      return NextResponse.json(
        { success: false, error: "Valid class ID required." },
        { status: 400 }
      );
    }
    return handleAdminApiError(error);
  }
}
