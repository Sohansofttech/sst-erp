import { NextRequest, NextResponse } from "next/server";
import { PeriodType } from "@prisma/client";
import db from "@/lib/db";
import { handleAdminApiError, resolveAdminContext } from "@/lib/security/admin-auth";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";
import {
  persistPeriodSchedule,
  validatePeriodSchedule,
  type PeriodKind,
  type PeriodScheduleEntry,
} from "@/lib/timetable/period-schedule";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TYPE_MAP: Record<PeriodType, PeriodKind> = {
  TEACHING: "Teaching",
  BREAK: "Break",
  ASSEMBLY: "Assembly",
  LAB: "Lab",
};
const TYPE_VALUES = new Set<PeriodKind>(["Teaching", "Break", "Assembly", "Lab"]);

function isPeriodConfigTableMissing(error: unknown): boolean {
  if (!error) return false;
  const msg = error instanceof Error ? error.message : String(error);
  const code = (error as Record<string, unknown>)?.code;
  return (
    code === "P2021" ||
    msg.includes('relation "period_configs"') ||
    msg.includes('Table `public.period_configs` does not exist') ||
    msg.includes('period_configs" does not exist')
  );
}

function periodConfigUnavailableResponse() {
  return NextResponse.json(
    {
      success: false,
      error: "Bell schedule tables are not installed on this database. Please contact your system administrator to apply the pending period configuration migration.",
      code: "PERIOD_CONFIG_TABLE_MISSING",
    },
    { status: 503 }
  );
}

function toPeriodScheduleEntry(value: unknown): PeriodScheduleEntry | null {
  if (!value || typeof value !== "object") return null;
  const period = value as Record<string, unknown>;
  if (
    typeof period.id !== "string" ||
    typeof period.label !== "string" ||
    typeof period.startTime !== "string" ||
    typeof period.endTime !== "string" ||
    typeof period.type !== "string" ||
    !TYPE_VALUES.has(period.type as PeriodKind)
  ) {
    return null;
  }
  return {
    id: period.id,
    periodNumber: typeof period.periodNumber === "number" ? period.periodNumber : 0,
    label: period.label,
    startTime: period.startTime,
    endTime: period.endTime,
    type: period.type as PeriodKind,
    durationMinutes: typeof period.durationMinutes === "number" ? period.durationMinutes : 0,
    isBreak: period.type === "Break",
  };
}

function toResponsePeriod(period: {
  id: string;
  periodNumber: number;
  name: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  type: PeriodType;
  isBreak: boolean;
}): PeriodScheduleEntry {
  return {
    id: period.id,
    periodNumber: period.periodNumber,
    label: period.name,
    startTime: period.startTime,
    endTime: period.endTime,
    durationMinutes: period.durationMinutes,
    type: TYPE_MAP[period.type],
    isBreak: period.isBreak,
  };
}

export async function GET(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req);
    await requireReadReq(req, institutionId);
    const academicYearId = req.nextUrl.searchParams.get("academicYearId") || "";
    if (!UUID_PATTERN.test(academicYearId)) {
      return NextResponse.json({ success: false, error: "A valid academic year is required." }, { status: 400 });
    }

    const academicYear = await db.academicYear.findFirst({
      where: { id: academicYearId, institutionId },
      select: { id: true },
    });
    if (!academicYear) {
      return NextResponse.json({ success: false, error: "Academic year not found." }, { status: 404 });
    }

    const periods = await db.periodConfig.findMany({
      where: { institutionId, academicYearId, isActive: true },
      orderBy: [{ startTime: "asc" }, { periodNumber: "asc" }],
      select: {
        id: true,
        periodNumber: true,
        name: true,
        startTime: true,
        endTime: true,
        durationMinutes: true,
        type: true,
        isBreak: true,
      },
    });
    return NextResponse.json(
      { success: true, data: periods.map(toResponsePeriod) },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (error) {
    if (isPeriodConfigTableMissing(error)) {
      return periodConfigUnavailableResponse();
    }
    return handleAdminApiError(error);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req);
    await requireWriteReq(req, institutionId);
    const body = await req.json();
    const academicYearId = typeof body.academicYearId === "string" ? body.academicYearId : "";
    if (!UUID_PATTERN.test(academicYearId) || !Array.isArray(body.periods)) {
      return NextResponse.json(
        { success: false, error: "A valid academic year and period list are required." },
        { status: 400 }
      );
    }

    const periods = body.periods.map(toPeriodScheduleEntry);
    if (periods.some((period: PeriodScheduleEntry | null) => period === null)) {
      return NextResponse.json({ success: false, error: "One or more period entries are invalid." }, { status: 400 });
    }
    const schedule = periods as PeriodScheduleEntry[];
    const validation = validatePeriodSchedule(schedule);
    if (!validation.valid) {
      return NextResponse.json({ success: false, error: validation.error }, { status: 400 });
    }

    const academicYear = await db.academicYear.findFirst({
      where: { id: academicYearId, institutionId },
      select: { id: true },
    });
    if (!academicYear) {
      return NextResponse.json({ success: false, error: "Academic year not found." }, { status: 404 });
    }

    await persistPeriodSchedule(
      {
        findExisting: async (scope) =>
          db.periodConfig.findMany({
            where: { ...scope, isActive: true },
            select: { id: true, periodNumber: true },
          }),
        save: async (scope, writes) => {
          await db.$transaction(async (tx) => {
            for (const period of writes) {
              const { id, ...data } = period;
              if (id) {
                const result = await tx.periodConfig.updateMany({
                  where: { id, institutionId: scope.institutionId, academicYearId: scope.academicYearId, isActive: true },
                  data,
                });
                if (result.count !== 1) {
                  throw new Error("A period was changed or removed while saving. Reload and try again.");
                }
              } else {
                await tx.periodConfig.create({
                  data: { ...scope, academicTermId: null, ...data, isActive: true },
                });
              }
            }
          });
        },
      },
      { institutionId, academicYearId },
      schedule
    );

    const saved = await db.periodConfig.findMany({
      where: { institutionId, academicYearId, isActive: true },
      orderBy: [{ startTime: "asc" }, { periodNumber: "asc" }],
      select: {
        id: true,
        periodNumber: true,
        name: true,
        startTime: true,
        endTime: true,
        durationMinutes: true,
        type: true,
        isBreak: true,
      },
    });
    return NextResponse.json({ success: true, data: saved.map(toResponsePeriod) });
  } catch (error) {
    if (isPeriodConfigTableMissing(error)) {
      return periodConfigUnavailableResponse();
    }
    return handleAdminApiError(error);
  }
}
