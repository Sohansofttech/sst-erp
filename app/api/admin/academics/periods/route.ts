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

const VALID_PERIOD_TYPES = new Set(["TEACHING", "BREAK", "ASSEMBLY", "LAB"]);

function parseMinutes(hhmm: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec((hhmm || "").trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

function normalizePeriodType(raw?: string, isBreak?: boolean): "TEACHING" | "BREAK" | "ASSEMBLY" | "LAB" {
  if (isBreak) return "BREAK";
  const upper = (raw || "").trim().toUpperCase();
  if (upper === "BREAK") return "BREAK";
  if (upper === "ASSEMBLY") return "ASSEMBLY";
  if (upper === "LAB" || upper === "PRACTICAL") return "LAB";
  return VALID_PERIOD_TYPES.has(upper) ? (upper as "TEACHING" | "BREAK" | "ASSEMBLY" | "LAB") : "TEACHING";
}

function toUiPeriodType(type: string, isBreak: boolean): "Teaching" | "Break" | "Lab" | "Assembly" {
  if (isBreak || type === "BREAK") return "Break";
  if (type === "LAB") return "Lab";
  if (type === "ASSEMBLY") return "Assembly";
  return "Teaching";
}

export async function GET(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.TIMETABLE_READ,
    });
    await requireSchoolInstitution(institutionId, "School Period Timings");
    await requireReadReq(req, institutionId);

    let academicYearId = req.nextUrl.searchParams.get("academicYearId") || undefined;
    if (!academicYearId) {
      const activeAy = await db.academicYear.findFirst({
        where: { institutionId },
        orderBy: [{ isCurrent: "desc" }, { startDate: "desc" }],
        select: { id: true },
      });
      academicYearId = activeAy?.id;
    }

    const rows = academicYearId
      ? await db.periodConfig.findMany({
          where: { institutionId, academicYearId, isActive: true },
          orderBy: [{ periodNumber: "asc" }, { startTime: "asc" }],
        })
      : [];

    const data = rows.map((row) => ({
      id: row.id,
      academicYearId: row.academicYearId,
      academicTermId: row.academicTermId || undefined,
      periodNumber: row.periodNumber,
      label: row.name,
      startTime: row.startTime,
      endTime: row.endTime,
      durationMinutes: row.durationMinutes,
      type: toUiPeriodType(row.type, row.isBreak),
      isBreak: row.isBreak,
    }));

    return NextResponse.json({
      success: true,
      academicYearId: academicYearId || null,
      data,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { institutionId, userId } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.TIMETABLE_WRITE,
    });
    await requireSchoolInstitution(institutionId, "School Period Timings");
    await requireWriteReq(req, institutionId);
    const body = await req.json();

    const periodsInput = Array.isArray(body?.periods) ? body.periods : null;
    if (!periodsInput || periodsInput.length === 0) {
      return NextResponse.json(
        { success: false, error: "At least one period configuration entry is required." },
        { status: 400 }
      );
    }

    let academicYearId = typeof body.academicYearId === "string" ? body.academicYearId.trim() : "";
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
    } else {
      const activeAy = await db.academicYear.findFirst({
        where: { institutionId },
        orderBy: [{ isCurrent: "desc" }, { startDate: "desc" }],
        select: { id: true },
      });
      if (!activeAy) {
        return NextResponse.json(
          { success: false, error: "Create an Academic Year before saving bell schedule periods." },
          { status: 400 }
        );
      }
      academicYearId = activeAy.id;
    }

    let academicTermId: string | null = null;
    if (typeof body.academicTermId === "string" && body.academicTermId.trim()) {
      const ownedTerm = await db.academicTerm.findFirst({
        where: { id: body.academicTermId.trim(), institutionId, academicYearId },
        select: { id: true },
      });
      if (!ownedTerm) {
        return NextResponse.json(
          { success: false, error: "Academic term not found for the selected academic year." },
          { status: 404 }
        );
      }
      academicTermId = ownedTerm.id;
    }

    const normalized = periodsInput.map((item: any, idx: number) => {
      const label = String(item?.label || item?.name || "").trim();
      const startTime = String(item?.startTime || "").trim();
      const endTime = String(item?.endTime || "").trim();
      const startMins = parseMinutes(startTime);
      const endMins = parseMinutes(endTime);
      if (!label || startMins === null || endMins === null || endMins <= startMins) {
        throw new Error(
          `Invalid period entry at row ${idx + 1}: label, valid startTime (HH:MM), and endTime after startTime are required.`
        );
      }
      const isBreak = Boolean(item?.isBreak) || String(item?.type || "").toUpperCase() === "BREAK";
      return {
        // Sequential index guarantees @@unique([academicYearId, periodNumber]) even when multiple breaks exist
        periodNumber: idx + 1,
        name: label,
        startTime,
        endTime,
        durationMinutes: endMins - startMins,
        type: normalizePeriodType(item?.type, isBreak),
        isBreak,
      };
    });

    const saved = await db.$transaction(async (tx) => {
      await tx.periodConfig.deleteMany({
        where: { institutionId, academicYearId },
      });

      const created = await Promise.all(
        normalized.map((p: (typeof normalized)[number]) =>
          tx.periodConfig.create({
            data: {
              institutionId,
              academicYearId,
              academicTermId,
              periodNumber: p.periodNumber,
              name: p.name,
              startTime: p.startTime,
              endTime: p.endTime,
              durationMinutes: p.durationMinutes,
              type: p.type,
              isBreak: p.isBreak,
              isActive: true,
            },
          })
        )
      );

      await recordAuditLog(tx, {
        institutionId,
        actorUserId: userId || null,
        action: "PERIOD_CONFIG_UPDATED",
        entityType: "PERIOD_CONFIG",
        entityId: academicYearId,
        newValuesJson: JSON.stringify({ academicYearId, count: created.length }),
      });

      return created;
    });

    return NextResponse.json({
      success: true,
      message: `Saved ${saved.length} period schedule entries.`,
      academicYearId,
      data: saved.map((row) => ({
        id: row.id,
        academicYearId: row.academicYearId,
        academicTermId: row.academicTermId || undefined,
        periodNumber: row.periodNumber,
        label: row.name,
        startTime: row.startTime,
        endTime: row.endTime,
        durationMinutes: row.durationMinutes,
        type: toUiPeriodType(row.type, row.isBreak),
        isBreak: row.isBreak,
      })),
    });
  } catch (error: any) {
    if (typeof error?.message === "string" && error.message.startsWith("Invalid period entry")) {
      return NextResponse.json({ success: false, error: error.message }, { status: 400 });
    }
    return handleAdminApiError(error);
  }
}

export async function POST(req: NextRequest) {
  return PUT(req);
}
