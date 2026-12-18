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

const VALID_ATTENDANCE_MODES = new Set(["DAILY", "PERIOD_WISE", "HYBRID"]);
const VALID_GRADING_PATTERNS = new Set([
  "CBSE_A1_E",
  "PERCENTAGE_GRADE",
  "GPA_10",
  "MARKS_ONLY",
]);
const VALID_WEEKDAYS = new Set([
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
  "SUNDAY",
]);

const DEFAULT_WORKING_DAYS = [
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
];

function serializePolicy(row: any | null, divisionId: string | null) {
  let workingDays = DEFAULT_WORKING_DAYS;
  if (row?.workingDaysJson) {
    try {
      const parsed = JSON.parse(row.workingDaysJson);
      if (Array.isArray(parsed) && parsed.length > 0) {
        workingDays = parsed;
      }
    } catch {
      // Fallback to default working days
    }
  }
  return {
    id: row?.id || null,
    divisionId: row?.divisionId ?? divisionId,
    attendanceMode: row?.attendanceMode || "DAILY",
    workingDays,
    lateArrivalGraceMinutes: row?.lateArrivalGraceMinutes ?? 10,
    halfDayCutoffTime: row?.halfDayCutoffTime || "11:30",
    autoNotifyLowAttendance: row?.autoNotifyLowAttendance ?? true,
    gradingPattern: row?.gradingPattern || "PERCENTAGE_GRADE",
    showRankOnReportCard: row?.showRankOnReportCard ?? false,
    minPassPercentage: row ? Number(row.minPassPercentage) : 33,
    iaWeightage: row?.iaWeightage ?? 20,
    examWeightage: row?.examWeightage ?? 80,
    feeGraceDays: row?.feeGraceDays ?? 7,
    lateFeePerDay: row ? Number(row.lateFeePerDay) : 0,
    allowPartialFeePayment: row?.allowPartialFeePayment ?? true,
    promotionMinAttendance: row ? Number(row.promotionMinAttendance) : 75,
    promotionMinPassPct: row ? Number(row.promotionMinPassPct) : 33,
    autoPromoteWithGrace: row?.autoPromoteWithGrace ?? false,
    notifyOnAbsence: row?.notifyOnAbsence ?? true,
    notifyOnFeeDue: row?.notifyOnFeeDue ?? true,
    notifyOnResultPublish: row?.notifyOnResultPublish ?? true,
    enableSmsNotifications: row?.enableSmsNotifications ?? false,
    enableWhatsappNotifications: row?.enableWhatsappNotifications ?? false,
    enableEmailNotifications: row?.enableEmailNotifications ?? true,
  };
}

export async function GET(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.POLICIES_READ,
    });
    await requireSchoolInstitution(institutionId, "School Policies");
    await requireReadReq(req, institutionId);

    const divisionId = req.nextUrl.searchParams.get("divisionId") || null;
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

    const row =
      (divisionId
        ? await db.schoolPolicy.findFirst({ where: { institutionId, divisionId } })
        : null) ||
      (await db.schoolPolicy.findFirst({ where: { institutionId, divisionId: null } }));

    return NextResponse.json({
      success: true,
      data: serializePolicy(row, divisionId),
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { institutionId, userId } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.POLICIES_WRITE,
    });
    await requireSchoolInstitution(institutionId, "School Policies");
    await requireWriteReq(req, institutionId);
    const body = await req.json();

    const divisionId =
      typeof body?.divisionId === "string" && body.divisionId.trim()
        ? body.divisionId.trim()
        : null;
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

    const attendanceMode = String(body?.attendanceMode || "DAILY").trim().toUpperCase();
    if (!VALID_ATTENDANCE_MODES.has(attendanceMode)) {
      return NextResponse.json(
        { success: false, error: "attendanceMode must be DAILY, PERIOD_WISE, or HYBRID." },
        { status: 400 }
      );
    }

    const gradingPattern = String(body?.gradingPattern || "PERCENTAGE_GRADE").trim().toUpperCase();
    if (!VALID_GRADING_PATTERNS.has(gradingPattern)) {
      return NextResponse.json(
        { success: false, error: "Invalid gradingPattern value." },
        { status: 400 }
      );
    }

    const workingDaysInput = Array.isArray(body?.workingDays)
      ? body.workingDays
          .map((d: any) => String(d).trim().toUpperCase())
          .filter((d: string) => VALID_WEEKDAYS.has(d))
      : DEFAULT_WORKING_DAYS;
    if (workingDaysInput.length === 0) {
      return NextResponse.json(
        { success: false, error: "At least one working day must be selected." },
        { status: 400 }
      );
    }

    const iaWeightage = Number(body?.iaWeightage ?? 20);
    const examWeightage = Number(body?.examWeightage ?? 80);
    if (
      !Number.isFinite(iaWeightage) ||
      !Number.isFinite(examWeightage) ||
      iaWeightage < 0 ||
      examWeightage < 0 ||
      iaWeightage + examWeightage !== 100
    ) {
      return NextResponse.json(
        { success: false, error: "iaWeightage + examWeightage must equal 100." },
        { status: 400 }
      );
    }

    const parseBounded = (raw: unknown, fallback: number, min: number, max: number, label: string) => {
      if (raw === undefined || raw === null || raw === "") return fallback;
      const n = Number(raw);
      if (!Number.isFinite(n)) {
        throw new Error(`Invalid numeric value for ${label}.`);
      }
      return Math.max(min, Math.min(max, n));
    };

    const lateArrivalGraceMinutes = parseBounded(body?.lateArrivalGraceMinutes, 10, 0, 180, "lateArrivalGraceMinutes");
    const minPassPercentage = parseBounded(body?.minPassPercentage, 33, 0, 100, "minPassPercentage");
    const feeGraceDays = parseBounded(body?.feeGraceDays, 7, 0, 365, "feeGraceDays");
    const lateFeePerDay = parseBounded(body?.lateFeePerDay, 0, 0, 100000, "lateFeePerDay");
    const promotionMinAttendance = parseBounded(body?.promotionMinAttendance, 75, 0, 100, "promotionMinAttendance");
    const promotionMinPassPct = parseBounded(body?.promotionMinPassPct, 33, 0, 100, "promotionMinPassPct");

    const payload = {
      attendanceMode,
      workingDaysJson: JSON.stringify(Array.from(new Set(workingDaysInput))),
      lateArrivalGraceMinutes,
      halfDayCutoffTime: body?.halfDayCutoffTime ? String(body.halfDayCutoffTime).trim() : "11:30",
      autoNotifyLowAttendance: Boolean(body?.autoNotifyLowAttendance ?? true),
      gradingPattern,
      showRankOnReportCard: Boolean(body?.showRankOnReportCard ?? false),
      minPassPercentage,
      iaWeightage,
      examWeightage,
      feeGraceDays,
      lateFeePerDay,
      allowPartialFeePayment: Boolean(body?.allowPartialFeePayment ?? true),
      promotionMinAttendance,
      promotionMinPassPct,
      autoPromoteWithGrace: Boolean(body?.autoPromoteWithGrace ?? false),
      notifyOnAbsence: Boolean(body?.notifyOnAbsence ?? true),
      notifyOnFeeDue: Boolean(body?.notifyOnFeeDue ?? true),
      notifyOnResultPublish: Boolean(body?.notifyOnResultPublish ?? true),
      enableSmsNotifications: Boolean(body?.enableSmsNotifications ?? false),
      enableWhatsappNotifications: Boolean(body?.enableWhatsappNotifications ?? false),
      enableEmailNotifications: Boolean(body?.enableEmailNotifications ?? true),
    };

    const saved = await db.$transaction(async (tx) => {
      const existing = await tx.schoolPolicy.findFirst({
        where: { institutionId, divisionId },
      });

      const record = existing
        ? await tx.schoolPolicy.update({
            where: { id: existing.id },
            data: payload,
          })
        : await tx.schoolPolicy.create({
            data: {
              institutionId,
              divisionId,
              ...payload,
            },
          });

      await recordAuditLog(tx, {
        institutionId,
        actorUserId: userId || null,
        action: "SCHOOL_POLICY_UPDATED",
        entityType: "SCHOOL_POLICY",
        entityId: record.id,
        newValuesJson: JSON.stringify({ divisionId, attendanceMode, gradingPattern }),
      });

      return record;
    });

    return NextResponse.json({
      success: true,
      message: "School policies saved successfully.",
      data: serializePolicy(saved, divisionId),
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function POST(req: NextRequest) {
  return PUT(req);
}
