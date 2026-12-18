import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import {
  resolveAdminContext,
  requireActiveSubscription,
  handleAdminApiError,
} from "@/lib/security/admin-auth";
import { PERMISSIONS } from "@/lib/security/rbac";
import { requireSchoolInstitution } from "@/lib/security/school-gate";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";
import { recordAuditLog } from "@/lib/services/institution-admin.service";

const VALID_HOLIDAY_TYPES = new Set([
  "PUBLIC_HOLIDAY",
  "VACATION",
  "WEEKEND_OVERRIDE",
  "EXAM_PREP",
  "SCHOOL_EVENT",
]);

export async function GET(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.ACADEMICS_READ,
    });
    await requireSchoolInstitution(institutionId, "Academic Holidays");
    await requireReadReq(req, institutionId);

    const academicYearId = req.nextUrl.searchParams.get("academicYearId") || undefined;
    const divisionId = req.nextUrl.searchParams.get("divisionId") || undefined;

    const holidays = await db.academicHoliday.findMany({
      where: {
        institutionId,
        ...(academicYearId ? { academicYearId } : {}),
        ...(divisionId ? { divisionId } : {}),
      },
      orderBy: { date: "asc" },
    });

    return NextResponse.json({
      success: true,
      data: holidays,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { institutionId, userId } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.ACADEMICS_WRITE,
    });
    await requireSchoolInstitution(institutionId, "Academic Holidays");
    await requireWriteReq(req, institutionId);
    const body = await req.json();

    const title = String(body?.title || "").trim();
    const dateStr = String(body?.date || "").trim();
    const endDateStr = body?.endDate ? String(body.endDate).trim() : "";
    const academicYearId = String(body?.academicYearId || "").trim();
    const divisionId =
      typeof body?.divisionId === "string" && body.divisionId.trim() ? body.divisionId.trim() : null;
    const holidayType = String(body?.holidayType || "PUBLIC_HOLIDAY").trim().toUpperCase();

    if (!title || !dateStr || !academicYearId) {
      return NextResponse.json(
        { success: false, error: "Title, date, and academicYearId are required." },
        { status: 400 }
      );
    }

    if (!VALID_HOLIDAY_TYPES.has(holidayType)) {
      return NextResponse.json(
        { success: false, error: "Invalid holidayType." },
        { status: 400 }
      );
    }

    const startDate = new Date(dateStr);
    if (Number.isNaN(startDate.getTime())) {
      return NextResponse.json({ success: false, error: "Invalid holiday date." }, { status: 400 });
    }
    let endDate: Date | null = null;
    if (endDateStr) {
      endDate = new Date(endDateStr);
      if (Number.isNaN(endDate.getTime()) || endDate < startDate) {
        return NextResponse.json(
          { success: false, error: "Holiday endDate must be on or after start date." },
          { status: 400 }
        );
      }
    }

    const ownedAy = await db.academicYear.findFirst({
      where: { id: academicYearId, institutionId },
      select: { id: true },
    });
    if (!ownedAy) {
      return NextResponse.json(
        { success: false, error: "Academic year not found in this institution." },
        { status: 404 }
      );
    }

    if (divisionId) {
      const ownedDiv = await db.institutionDivision.findFirst({
        where: { id: divisionId, institutionId },
        select: { id: true },
      });
      if (!ownedDiv) {
        return NextResponse.json(
          { success: false, error: "Division not found in this institution." },
          { status: 404 }
        );
      }
    }

    const created = await db.$transaction(async (tx) => {
      const holiday = await tx.academicHoliday.create({
        data: {
          institutionId,
          academicYearId,
          divisionId,
          title,
          date: startDate,
          endDate,
          holidayType,
          description: body?.description ? String(body.description).trim() : null,
          isRecurringAnnual: Boolean(body?.isRecurringAnnual),
        },
      });

      await recordAuditLog(tx, {
        institutionId,
        actorUserId: userId || null,
        action: "ACADEMIC_HOLIDAY_CREATED",
        entityType: "ACADEMIC_HOLIDAY",
        entityId: holiday.id,
        newValuesJson: JSON.stringify({ title, date: dateStr, holidayType, academicYearId }),
      });

      return holiday;
    });

    return NextResponse.json({
      success: true,
      message: `Holiday "${created.title}" added to academic calendar.`,
      data: created,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { institutionId, userId } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.ACADEMICS_WRITE,
    });
    await requireSchoolInstitution(institutionId, "Academic Holidays");
    await requireWriteReq(req, institutionId);

    const id = req.nextUrl.searchParams.get("id");
    if (!id) {
      return NextResponse.json({ success: false, error: "Holiday ID is required." }, { status: 400 });
    }

    const result = await db.academicHoliday.deleteMany({
      where: { id, institutionId },
    });

    if (result.count === 0) {
      return NextResponse.json(
        { success: false, error: "Holiday not found or access denied." },
        { status: 404 }
      );
    }

    await recordAuditLog(db, {
      institutionId,
      actorUserId: userId || null,
      action: "ACADEMIC_HOLIDAY_DELETED",
      entityType: "ACADEMIC_HOLIDAY",
      entityId: id,
    });

    return NextResponse.json({ success: true, message: "Holiday removed from calendar." });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
