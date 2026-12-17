import db from "@/lib/db";

export interface AtRiskStudentIndicator {
  studentId: string;
  fullName: string;
  rollNumber: string | null;
  className: string | null;
  sectionName: string | null;
  attendancePct: number | null;
  avgExamPct: number | null;
  overdueFeeAmount: number;
  openWelfareAlerts: number;
  riskReasons: string[];
  riskLevel: "CRITICAL" | "HIGH" | "WATCH";
}

export interface ExecutiveDashboardSummary {
  thresholds: {
    minAttendancePct: number;
    minPassPct: number;
  };
  kpis: {
    activeStudents: number;
    atRiskStudentsCount: number;
    criticalRiskCount: number;
    overdueFeeStudentsCount: number;
    libraryOverdueCount: number;
    inventoryLowStockCount: number;
    transportComplianceAlertsCount: number;
    openWelfareIncidentsCount: number;
  };
  atRiskStudents: AtRiskStudentIndicator[];
}

export async function getExecutiveAnalytics(params: {
  institutionId: string;
  divisionId?: string | null;
}): Promise<ExecutiveDashboardSummary> {
  const { institutionId, divisionId } = params;

  const policy = await db.schoolPolicy
    .findFirst({
      where: { institutionId },
      select: { promotionMinAttendance: true, minPassPercentage: true },
    })
    .catch(() => null);

  const minAttendancePct = Number(policy?.promotionMinAttendance ?? 75);
  const minPassPct = Number(policy?.minPassPercentage ?? 33);

  const studentRows = await db.student
    .findMany({
      where: {
        institutionId,
        status: "ACTIVE",
        ...(divisionId ? { currentDivisionId: divisionId } : {}),
      },
      select: {
        id: true,
        fullName: true,
        rollNumber: true,
        currentSection: true,
        currentClass: { select: { name: true } },
      },
      orderBy: { fullName: "asc" },
      take: 400,
    })
    .catch(() => []);

  const studentIds = studentRows.map((s) => s.id);
  const studentMap = new Map(studentRows.map((s) => [s.id, s]));

  // Concurrent safe queries across modules (Phase 8 tables degrade cleanly if pending migration)
  const [
    attStatsRes,
    examStatsRes,
    overdueFeeRes,
    libraryOverdueRes,
    inventoryLowRes,
    transportComplianceRes,
    healthAlertsRes,
    disciplineAlertsRes,
  ] = await Promise.allSettled([
    studentIds.length > 0
      ? db.$queryRaw<
          Array<{ studentId: string; countable: number; attended: number }>
        >`
          SELECT "studentId"::text as "studentId",
                 COUNT(*) FILTER (WHERE UPPER(status) IN ('PRESENT', 'LATE', 'ON_DUTY', 'HALF_DAY', 'ABSENT'))::int as countable,
                 (
                   COUNT(*) FILTER (WHERE UPPER(status) IN ('PRESENT', 'LATE', 'ON_DUTY')) +
                   0.5 * COUNT(*) FILTER (WHERE UPPER(status) = 'HALF_DAY')
                 )::float as attended
          FROM attendance_records
          WHERE "institutionId" = ${institutionId}
          GROUP BY "studentId"
        `
      : Promise.resolve([]),
    studentIds.length > 0
      ? db.$queryRaw<Array<{ studentId: string; avg_pct: number }>>`
          SELECT "studentId"::text as "studentId",
                 AVG(CASE WHEN "maxMarks" > 0 THEN ("totalMarks" / "maxMarks") * 100 ELSE NULL END)::float as avg_pct
          FROM exam_results
          WHERE "institutionId" = ${institutionId}
          GROUP BY "studentId"
        `
      : Promise.resolve([]),
    db.$queryRaw<Array<{ studentId: string; overdue_total: number }>>`
      SELECT "studentId"::text as "studentId",
             COALESCE(SUM("outstandingAmount"), 0)::float as overdue_total
      FROM fee_invoices
      WHERE "institutionId" = ${institutionId}
        AND (status = 'OVERDUE' OR (status != 'PAID' AND "dueDate" < NOW()))
        AND "outstandingAmount" > 0
      GROUP BY "studentId"
    `,
    db.libraryIssue.count({
      where: {
        institutionId,
        status: { in: ["ISSUED", "OVERDUE"] },
        dueDate: { lt: new Date() },
      },
    }),
    db.$queryRaw<Array<{ count: number }>>`
      SELECT COUNT(*)::int as count
      FROM inventory_items
      WHERE "institutionId" = ${institutionId}
        AND "isActive" = true
        AND "currentStock" <= "minStockLevel"
    `,
    db.$queryRaw<Array<{ count: number }>>`
      SELECT COUNT(*)::int as count
      FROM transport_vehicles
      WHERE "institutionId" = ${institutionId}
        AND UPPER(COALESCE("status", 'ACTIVE')) = 'ACTIVE'
        AND (
          ("insuranceExpiry" IS NOT NULL AND "insuranceExpiry" <= NOW() + INTERVAL '30 days')
          OR ("permitExpiry" IS NOT NULL AND "permitExpiry" <= NOW() + INTERVAL '30 days')
          OR ("fitnessExpiry" IS NOT NULL AND "fitnessExpiry" <= NOW() + INTERVAL '30 days')
        )
    `,
    db.$queryRaw<Array<{ studentId: string; count: number }>>`
      SELECT "studentId"::text as "studentId", COUNT(*)::int as count
      FROM student_health_incidents
      WHERE "institutionId" = ${institutionId} AND status != 'RESOLVED'
      GROUP BY "studentId"
    `,
    db.$queryRaw<Array<{ studentId: string; count: number }>>`
      SELECT "studentId"::text as "studentId", COUNT(*)::int as count
      FROM student_discipline_records
      WHERE "institutionId" = ${institutionId} AND status != 'RESOLVED'
      GROUP BY "studentId"
    `,
  ]);

  const attMap = new Map<string, number>();
  if (attStatsRes.status === "fulfilled") {
    for (const row of attStatsRes.value) {
      if (row.countable > 0) {
        attMap.set(row.studentId, Math.round((row.attended / row.countable) * 1000) / 10);
      }
    }
  }

  const examMap = new Map<string, number>();
  if (examStatsRes.status === "fulfilled") {
    for (const row of examStatsRes.value) {
      if (row.avg_pct !== null && row.avg_pct !== undefined && Number.isFinite(Number(row.avg_pct))) {
        examMap.set(row.studentId, Math.round(Number(row.avg_pct) * 10) / 10);
      }
    }
  }

  const overdueMap = new Map<string, number>();
  if (overdueFeeRes.status === "fulfilled") {
    for (const row of overdueFeeRes.value) {
      overdueMap.set(row.studentId, Math.round(Number(row.overdue_total || 0) * 100) / 100);
    }
  }

  const welfareMap = new Map<string, number>();
  let totalOpenWelfare = 0;
  for (const res of [healthAlertsRes, disciplineAlertsRes]) {
    if (res.status === "fulfilled") {
      for (const row of res.value) {
        const count = Number(row.count || 0);
        totalOpenWelfare += count;
        welfareMap.set(row.studentId, (welfareMap.get(row.studentId) || 0) + count);
      }
    }
  }

  const atRiskStudents: AtRiskStudentIndicator[] = [];
  for (const stu of studentRows) {
    const attendancePct = attMap.has(stu.id) ? attMap.get(stu.id)! : null;
    const avgExamPct = examMap.has(stu.id) ? examMap.get(stu.id)! : null;
    const overdueFeeAmount = overdueMap.get(stu.id) || 0;
    const openWelfareAlerts = welfareMap.get(stu.id) || 0;

    const reasons: string[] = [];
    if (attendancePct !== null && attendancePct < minAttendancePct) {
      reasons.push(`Attendance ${attendancePct}% (< ${minAttendancePct}%)`);
    }
    if (avgExamPct !== null && avgExamPct < minPassPct) {
      reasons.push(`Exam avg ${avgExamPct}% (< ${minPassPct}%)`);
    }
    if (overdueFeeAmount > 0) {
      reasons.push(`Overdue fee ₹${overdueFeeAmount.toLocaleString("en-IN")}`);
    }
    if (openWelfareAlerts > 0) {
      reasons.push(`${openWelfareAlerts} open welfare alert${openWelfareAlerts > 1 ? "s" : ""}`);
    }

    if (reasons.length === 0) continue;

    const isCritical =
      (attendancePct !== null && attendancePct < Math.max(50, minAttendancePct - 15)) ||
      (avgExamPct !== null && avgExamPct < minPassPct) ||
      reasons.length >= 2;

    const riskLevel: "CRITICAL" | "HIGH" | "WATCH" = isCritical
      ? "CRITICAL"
      : reasons.length === 1 && (overdueFeeAmount > 0 || openWelfareAlerts > 0)
        ? "WATCH"
        : "HIGH";

    atRiskStudents.push({
      studentId: stu.id,
      fullName: stu.fullName || "Unnamed Student",
      rollNumber: stu.rollNumber || null,
      className: stu.currentClass?.name || null,
      sectionName: stu.currentSection || null,
      attendancePct,
      avgExamPct,
      overdueFeeAmount,
      openWelfareAlerts,
      riskReasons: reasons,
      riskLevel,
    });
  }

  const priorityOrder = { CRITICAL: 0, HIGH: 1, WATCH: 2 };
  atRiskStudents.sort((a, b) => priorityOrder[a.riskLevel] - priorityOrder[b.riskLevel]);

  const libraryOverdueCount =
    libraryOverdueRes.status === "fulfilled" ? Number(libraryOverdueRes.value || 0) : 0;
  const inventoryLowStockCount =
    inventoryLowRes.status === "fulfilled" ? Number(inventoryLowRes.value[0]?.count || 0) : 0;
  const transportComplianceAlertsCount =
    transportComplianceRes.status === "fulfilled"
      ? Number(transportComplianceRes.value[0]?.count || 0)
      : 0;

  return {
    thresholds: {
      minAttendancePct,
      minPassPct,
    },
    kpis: {
      activeStudents: studentMap.size,
      atRiskStudentsCount: atRiskStudents.length,
      criticalRiskCount: atRiskStudents.filter((s) => s.riskLevel === "CRITICAL").length,
      overdueFeeStudentsCount: overdueMap.size,
      libraryOverdueCount,
      inventoryLowStockCount,
      transportComplianceAlertsCount,
      openWelfareIncidentsCount: totalOpenWelfare,
    },
    atRiskStudents: atRiskStudents.slice(0, 50),
  };
}
