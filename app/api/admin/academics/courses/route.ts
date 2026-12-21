import { NextRequest, NextResponse } from "next/server";
import { resolveAdminContext, handleAdminApiError } from "@/lib/security/admin-auth";
import {
  getCourses,
  createCourse,
  updateCourse,
  adminCoursesCache,
} from "@/lib/services/institution-admin.service";
import db from "@/lib/db";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";


const normalizeDegreeType = (val?: string) => {
  if (!val) return "UNDERGRADUATE";
  const upper = String(val).toUpperCase().trim().replace(/\s+/g, "_");
  const valid = ["UNDERGRADUATE", "POSTGRADUATE", "DIPLOMA", "DOCTORAL", "CERTIFICATE"];
  return valid.includes(upper) ? upper : "UNDERGRADUATE";
};

function parseCourseInt(
  value: unknown,
  label: string,
  opts: { min: number; max: number; defaultValue?: number }
): { value?: number; error?: string } {
  if (value === undefined || value === null || value === "") {
    if (opts.defaultValue !== undefined) {
      return { value: opts.defaultValue };
    }
    return { error: `${label} must be a whole number between ${opts.min} and ${opts.max}.` };
  }
  const num = typeof value === "number" ? value : Number(String(value).trim());
  if (!Number.isInteger(num) || num < opts.min || num > opts.max) {
    return { error: `${label} must be a whole number between ${opts.min} and ${opts.max}.` };
  }
  return { value: num };
}

export async function GET(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req);
    await requireReadReq(req, institutionId);
    const courses = await getCourses(institutionId);

    return NextResponse.json({
      success: true,
      data: courses,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req);
    await requireWriteReq(req, institutionId);

    let body: any;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ success: false, error: "Invalid request payload." }, { status: 400 });
    }

    const name = typeof body?.name === "string" ? body.name.trim() : "";
    const code = typeof body?.code === "string" ? body.code.trim().toUpperCase() : "";
    if (!name || !code) {
      return NextResponse.json(
        { success: false, error: "Course name and course code are required." },
        { status: 400 }
      );
    }

    const durationParsed = parseCourseInt(body.durationYears, "Program duration (years)", {
      min: 1,
      max: 20,
      defaultValue: 4,
    });
    if (durationParsed.error) {
      return NextResponse.json({ success: false, error: durationParsed.error }, { status: 400 });
    }

    const semestersParsed = parseCourseInt(body.totalSemesters, "Total semesters", {
      min: 1,
      max: 40,
      defaultValue: 8,
    });
    if (semestersParsed.error) {
      return NextResponse.json({ success: false, error: semestersParsed.error }, { status: 400 });
    }

    const creditsParsed = parseCourseInt(body.totalCredits, "Total graduation credits", {
      min: 0,
      max: 1000,
      defaultValue: 160,
    });
    if (creditsParsed.error) {
      return NextResponse.json({ success: false, error: creditsParsed.error }, { status: 400 });
    }

    const course = await createCourse(institutionId, {
      name,
      code,
      departmentId: body.departmentId || null,
      department: typeof body.departmentName === "string"
        ? body.departmentName
        : typeof body.department === "string"
          ? body.department
          : undefined,
      divisionId: body.divisionId || null,
      degreeType: normalizeDegreeType(body.degreeType),
      durationYears: durationParsed.value!,
      totalSemesters: semestersParsed.value!,
      totalCredits: creditsParsed.value!,
      description: typeof body.description === "string" ? body.description : undefined,
      status: String(body.status || "").toUpperCase() === "INACTIVE" ? "INACTIVE" : "ACTIVE",
    });

    return NextResponse.json({
      success: true,
      message: "Course created successfully.",
      data: course,
    });
  } catch (error: any) {
    if (error?.statusCode) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: error.statusCode }
      );
    }
    return handleAdminApiError(error);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req);
    await requireWriteReq(req, institutionId);

    let body: any;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ success: false, error: "Invalid request payload." }, { status: 400 });
    }

    const { id, name, code, departmentId, departmentName, department, divisionId, degreeType, durationYears, totalSemesters, totalCredits, description, status } = body || {};
    const cleanId = typeof id === "string" ? id.trim() : "";

    if (!cleanId) {
      return NextResponse.json(
        { success: false, error: "Course ID required." },
        { status: 400 }
      );
    }

    let cleanName: string | undefined;
    if (name !== undefined) {
      cleanName = typeof name === "string" ? name.trim() : "";
      if (!cleanName) {
        return NextResponse.json(
          { success: false, error: "Course name cannot be empty." },
          { status: 400 }
        );
      }
    }

    let cleanCode: string | undefined;
    if (code !== undefined) {
      cleanCode = typeof code === "string" ? code.trim().toUpperCase() : "";
      if (!cleanCode) {
        return NextResponse.json(
          { success: false, error: "Course code cannot be empty." },
          { status: 400 }
        );
      }
    }

    let durationVal: number | undefined;
    if (durationYears !== undefined) {
      const parsed = parseCourseInt(durationYears, "Program duration (years)", { min: 1, max: 20 });
      if (parsed.error) {
        return NextResponse.json({ success: false, error: parsed.error }, { status: 400 });
      }
      durationVal = parsed.value;
    }

    let semestersVal: number | undefined;
    if (totalSemesters !== undefined) {
      const parsed = parseCourseInt(totalSemesters, "Total semesters", { min: 1, max: 40 });
      if (parsed.error) {
        return NextResponse.json({ success: false, error: parsed.error }, { status: 400 });
      }
      semestersVal = parsed.value;
    }

    let creditsVal: number | undefined;
    if (totalCredits !== undefined) {
      const parsed = parseCourseInt(totalCredits, "Total graduation credits", { min: 0, max: 1000 });
      if (parsed.error) {
        return NextResponse.json({ success: false, error: parsed.error }, { status: 400 });
      }
      creditsVal = parsed.value;
    }

    const resolvedDeptName = departmentName !== undefined ? departmentName : department;

    const updated = await updateCourse(institutionId, cleanId, {
      name: cleanName,
      code: cleanCode,
      departmentId: departmentId !== undefined ? departmentId : undefined,
      department: resolvedDeptName !== undefined ? resolvedDeptName : undefined,
      divisionId: divisionId !== undefined ? divisionId : undefined,
      degreeType: degreeType ? normalizeDegreeType(degreeType) : undefined,
      durationYears: durationVal,
      totalSemesters: semestersVal,
      totalCredits: creditsVal,
      description: description !== undefined ? (typeof description === "string" ? description : null) : undefined,
      status: status ? (String(status).toUpperCase() === "INACTIVE" ? "INACTIVE" : "ACTIVE") : undefined,
    });

    return NextResponse.json({
      success: true,
      message: "Course updated successfully.",
      data: updated,
    });
  } catch (error: any) {
    if (error?.statusCode) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: error.statusCode }
      );
    }
    return handleAdminApiError(error);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req);
    await requireWriteReq(req, institutionId);
    const id = req.nextUrl.searchParams.get("id")?.trim();

    if (!id) {
      return NextResponse.json({ success: false, error: "Course ID required." }, { status: 400 });
    }

    const result = await db.course.deleteMany({
      where: { id, institutionId },
    });

    if (result.count === 0) {
      return NextResponse.json(
        { success: false, error: "Course not found or access denied." },
        { status: 404 }
      );
    }

    adminCoursesCache.delete(institutionId);

    return NextResponse.json({ success: true, message: "Course removed." });
  } catch (error: any) {
    if (error?.code === "P2003") {
      return NextResponse.json(
        {
          success: false,
          error: "Cannot delete this course because it is referenced by existing classes, subjects, students, or admissions.",
        },
        { status: 409 }
      );
    }
    return handleAdminApiError(error);
  }
}
