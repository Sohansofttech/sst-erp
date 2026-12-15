import { NextRequest, NextResponse } from "next/server";
import { DayOfWeek } from "@prisma/client";
import db from "@/lib/db";
import { handleAdminApiError } from "@/lib/security/admin-auth";
import { resolveAuthorizedDivisionFilter } from "@/lib/security/division-context";
import { requireWriteReq } from "@/lib/security/support-access";
import { clearTimetableDay } from "@/lib/timetable/clear-day";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY_MAP: Record<string, DayOfWeek> = {
  MONDAY: DayOfWeek.MONDAY,
  TUESDAY: DayOfWeek.TUESDAY,
  WEDNESDAY: DayOfWeek.WEDNESDAY,
  THURSDAY: DayOfWeek.THURSDAY,
  FRIDAY: DayOfWeek.FRIDAY,
  SATURDAY: DayOfWeek.SATURDAY,
};

export async function DELETE(req: NextRequest) {
  try {
    const {
      context: { institutionId },
      divisionId,
    } = await resolveAuthorizedDivisionFilter(req);
    await requireWriteReq(req, institutionId);

    const params = req.nextUrl.searchParams;
    const classId = params.get("classId") || "";
    const sectionId = params.get("sectionId") || "";
    const academicYearId = params.get("academicYearId") || "";
    const termValue = params.get("academicTermId");
    const academicTermId = termValue || null;
    const dayOfWeek = DAY_MAP[(params.get("dayOfWeek") || "").toUpperCase()];

    if (
      !UUID_PATTERN.test(classId) ||
      !UUID_PATTERN.test(sectionId) ||
      !UUID_PATTERN.test(academicYearId) ||
      (academicTermId !== null && !UUID_PATTERN.test(academicTermId)) ||
      !dayOfWeek
    ) {
      return NextResponse.json(
        { success: false, error: "Valid class, section, day and academic year are required." },
        { status: 400 }
      );
    }

    const academicYear = await db.academicYear.findFirst({
      where: { id: academicYearId, institutionId },
      select: { id: true },
    });
    if (!academicYear) {
      return NextResponse.json({ success: false, error: "Academic year not found." }, { status: 404 });
    }
    if (academicTermId) {
      const academicTerm = await db.academicTerm.findFirst({
        where: { id: academicTermId, institutionId, academicYearId },
        select: { id: true },
      });
      if (!academicTerm) {
        return NextResponse.json({ success: false, error: "Academic term not found for this year." }, { status: 404 });
      }
    }

    const retainedUnscopedCount = await db.timetableSlot.count({
      where: {
        institutionId,
        sectionId,
        dayOfWeek,
        sectionRel: { is: { id: sectionId, classId, institutionId } },
        OR: [
          { academicYearId: null },
          ...(academicTermId ? [{ academicYearId, academicTermId: null }] : []),
        ],
      },
    });

    const result = await clearTimetableDay(
      {
        findClass: ({ institutionId: scopedInstitutionId, divisionId: scopedDivisionId, classId: scopedClassId }) =>
          db.class.findFirst({
            where: {
              id: scopedClassId,
              institutionId: scopedInstitutionId,
              ...(scopedDivisionId ? { divisionId: scopedDivisionId } : {}),
            },
            select: { id: true },
          }),
        findSection: ({ institutionId: scopedInstitutionId, classId: scopedClassId, sectionId: scopedSectionId }) =>
          db.section.findFirst({
            where: { id: scopedSectionId, institutionId: scopedInstitutionId, classId: scopedClassId },
            select: { id: true },
          }),
        deleteSlots: (where) => db.timetableSlot.deleteMany({ where }),
      },
      {
        institutionId,
        divisionId,
        classId,
        sectionId,
        dayOfWeek,
        academicYearId,
        academicTermId,
      }
    );

    if (!result.success) {
      return NextResponse.json(
        { success: false, error: result.error },
        { status: result.status }
      );
    }

    return NextResponse.json({
      success: true,
      data: {
        deletedCount: result.deletedCount,
        retainedUnscopedCount,
      },
      message: `Removed ${result.deletedCount} timetable session${result.deletedCount === 1 ? "" : "s"}.`,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
