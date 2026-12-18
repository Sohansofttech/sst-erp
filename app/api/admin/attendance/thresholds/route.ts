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

export async function GET(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.ATTENDANCE_READ,
    });
    await requireSchoolInstitution(institutionId, "Attendance Thresholds");
    await requireReadReq(req, institutionId);

    const academicYearId = req.nextUrl.searchParams.get("academicYearId") || undefined;
    const classId = req.nextUrl.searchParams.get("classId") || undefined;

    const config = await db.attendanceThresholdConfig.findFirst({
      where: {
        institutionId,
        isActive: true,
        ...(academicYearId ? { academicYearId } : {}),
        ...(classId ? { classId } : { classId: null }),
      },
      orderBy: [{ isDefault: "desc" }, { updatedAt: "desc" }],
    });

    const fallback = config
      ? config
      : await db.attendanceThresholdConfig.findFirst({
          where: { institutionId, isActive: true },
          orderBy: [{ isDefault: "desc" }, { updatedAt: "desc" }],
        });

    return NextResponse.json({
      success: true,
      data: {
        id: fallback?.id || null,
        minimumPercentage: fallback ? Number(fallback.minAttendancePercentage) : 75,
        warningPercentage: fallback ? Number(fallback.warningAttendancePercentage) : 80,
        medicalConcessionPercentage:
          fallback?.medicalConcessionPercentage != null
            ? Number(fallback.medicalConcessionPercentage)
            : 5,
        academicYearId: fallback?.academicYearId || null,
        classId: fallback?.classId || null,
      },
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { institutionId, userId } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.ATTENDANCE_WRITE,
    });
    await requireSchoolInstitution(institutionId, "Attendance Thresholds");
    await requireWriteReq(req, institutionId);
    const body = await req.json();

    const minimumPercentage = Number(body?.minimumPercentage);
    const warningPercentage =
      body?.warningPercentage !== undefined
        ? Number(body.warningPercentage)
        : Math.min(100, minimumPercentage + 5);
    const medicalConcessionPercentage =
      body?.medicalConcessionPercentage !== undefined && body?.medicalConcessionPercentage !== null
        ? Number(body.medicalConcessionPercentage)
        : 5;

    if (
      !Number.isFinite(minimumPercentage) ||
      minimumPercentage < 1 ||
      minimumPercentage > 100 ||
      !Number.isFinite(warningPercentage) ||
      warningPercentage < minimumPercentage ||
      warningPercentage > 100
    ) {
      return NextResponse.json(
        {
          success: false,
          error:
            "minimumPercentage (1-100) and warningPercentage (>= minimumPercentage, <= 100) must be valid percentages.",
        },
        { status: 400 }
      );
    }

    if (
      !Number.isFinite(medicalConcessionPercentage) ||
      medicalConcessionPercentage < 0 ||
      medicalConcessionPercentage > 50
    ) {
      return NextResponse.json(
        { success: false, error: "medicalConcessionPercentage must be between 0 and 50." },
        { status: 400 }
      );
    }

    const academicYearId = typeof body?.academicYearId === "string" && body.academicYearId.trim()
      ? body.academicYearId.trim()
      : null;
    const classId = typeof body?.classId === "string" && body.classId.trim()
      ? body.classId.trim()
      : null;

    if (academicYearId) {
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
    }

    if (classId) {
      const ownedClass = await db.class.findFirst({
        where: { id: classId, institutionId },
        select: { id: true },
      });
      if (!ownedClass) {
        return NextResponse.json(
          { success: false, error: "Class not found in this institution." },
          { status: 404 }
        );
      }
    }

    const saved = await db.$transaction(async (tx) => {
      const existing = await tx.attendanceThresholdConfig.findFirst({
        where: {
          institutionId,
          academicYearId,
          classId,
          isActive: true,
        },
      });

      const record = existing
        ? await tx.attendanceThresholdConfig.update({
            where: { id: existing.id },
            data: {
              minAttendancePercentage: minimumPercentage,
              warningAttendancePercentage: warningPercentage,
              medicalConcessionPercentage,
              isDefault: !classId,
            },
          })
        : await tx.attendanceThresholdConfig.create({
            data: {
              institutionId,
              academicYearId,
              classId,
              minAttendancePercentage: minimumPercentage,
              warningAttendancePercentage: warningPercentage,
              medicalConcessionPercentage,
              isDefault: !classId,
              isActive: true,
            },
          });

      await recordAuditLog(tx, {
        institutionId,
        actorUserId: userId || null,
        action: "ATTENDANCE_THRESHOLD_UPDATED",
        entityType: "ATTENDANCE_THRESHOLD_CONFIG",
        entityId: record.id,
        newValuesJson: JSON.stringify({
          minimumPercentage,
          warningPercentage,
          medicalConcessionPercentage,
          academicYearId,
          classId,
        }),
      });

      return record;
    });

    return NextResponse.json({
      success: true,
      message: "Attendance threshold policy saved.",
      data: {
        id: saved.id,
        minimumPercentage: Number(saved.minAttendancePercentage),
        warningPercentage: Number(saved.warningAttendancePercentage),
        medicalConcessionPercentage:
          saved.medicalConcessionPercentage != null
            ? Number(saved.medicalConcessionPercentage)
            : 0,
        academicYearId: saved.academicYearId,
        classId: saved.classId,
      },
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function POST(req: NextRequest) {
  return PUT(req);
}
