import { Prisma } from "@prisma/client";
import db from "@/lib/db";
import { buildPaginationMeta, PaginationValidationError, type PaginationMeta } from "@/lib/pagination";

export const VALID_ATTENDANCE_CORRECTION_STATUSES = new Set([
  "PRESENT",
  "ABSENT",
  "LATE",
  "EXCUSED",
  "ON_LEAVE",
  "ON_DUTY",
  "HALF_DAY",
]);

interface ParsedAuditValues {
  status?: string;
  oldStatus?: string;
  newStatus?: string;
  reason?: string;
  studentId?: string;
  studentName?: string;
  date?: string;
}

export interface AttendanceAuditEntry {
  id: string;
  attendanceRecordId: string;
  studentId: string;
  studentName: string;
  rollNumber: string;
  attendanceDate: string;
  subjectName: string;
  subjectCode: string;
  periodNumber: number | null;
  previousStatus: string;
  updatedStatus: string;
  reason: string;
  correctedBy: string;
  correctedByUserId: string | null;
  correctedAt: string;
}

export interface AuditLogFilterArgs {
  institutionId: string;
  startDate?: Date;
  endDate?: Date;
  scopedRecordIds?: string[];
  search?: string;
  searchRecordIds?: string[];
  searchUserIds?: string[];
}

export interface AttendanceAuditsQueryDeps {
  findScopedRecordIds: (args: {
    institutionId: string;
    divisionId?: string;
    studentId?: string;
  }) => Promise<string[]>;
  findMatchingRecordIdsBySearch: (args: {
    institutionId: string;
    divisionId?: string;
    studentId?: string;
    search: string;
  }) => Promise<string[]>;
  findMatchingUserIdsBySearch: (search: string) => Promise<string[]>;
  findAuditLogs: (
    args: AuditLogFilterArgs & {
      skip: number;
      take: number;
    }
  ) => Promise<
    Array<{
      id: string;
      entityId: string;
      userId: string | null;
      actorUserId: string | null;
      oldValuesJson: string | null;
      newValuesJson: string | null;
      createdAt: Date;
    }>
  >;
  countAuditLogs: (args: AuditLogFilterArgs) => Promise<number>;
  findAttendanceRecords: (args: {
    ids: string[];
    institutionId: string;
    divisionId?: string;
  }) => Promise<
    Array<{
      id: string;
      studentId: string;
      date: Date;
      periodNumber: number;
      student?: {
        id: string;
        fullName: string | null;
        firstName: string | null;
        lastName: string | null;
        rollNumber: string | null;
        admissionNumber: string | null;
      } | null;
      subject?: {
        id: string;
        name: string;
        code: string | null;
      } | null;
    }>
  >;
  findUsers: (ids: string[]) => Promise<
    Array<{
      id: string;
      fullName: string | null;
      name: string | null;
      email: string;
    }>
  >;
}

export interface AttendanceCorrectionDeps {
  runInTransaction: <T>(
    fn: (tx: {
      findExistingRecord: (
        recordId: string,
        institutionId: string,
        divisionId?: string
      ) => Promise<{
        id: string;
        studentId: string;
        date: Date;
        status: string;
        remarks: string | null;
        student?: { fullName: string | null; firstName: string | null } | null;
      } | null>;
      updateRecord: (args: {
        recordId: string;
        institutionId: string;
        divisionId?: string;
        expectedStatus: string;
        status: string;
        remarks: string;
      }) => Promise<number>;
      findUpdatedRecord: (recordId: string, institutionId: string) => Promise<unknown>;
      createAuditLog: (data: {
        institutionId: string;
        userId: string | null;
        actorUserId: string | null;
        action: string;
        entityType: string;
        entityId: string;
        oldValuesJson: string;
        newValuesJson: string;
      }) => Promise<unknown>;
    }) => Promise<T>
  ) => Promise<T>;
}

export class CorrectionValidationError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = "CorrectionValidationError";
    this.statusCode = statusCode;
  }
}

function safeParseJson(raw: string | null | undefined): ParsedAuditValues {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as ParsedAuditValues) : {};
  } catch {
    return {};
  }
}

export function parseAuditDateBoundary(
  value: string | null,
  boundary: "start" | "end",
  fieldName: string
): Date | undefined {
  if (!value || !value.trim()) return undefined;
  const trimmed = value.trim();
  const parsed = new Date(
    /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
      ? `${trimmed}T${boundary === "start" ? "00:00:00.000" : "23:59:59.999"}Z`
      : trimmed
  );
  if (Number.isNaN(parsed.getTime())) {
    throw new PaginationValidationError(`Invalid '${fieldName}' parameter: must be a valid date.`);
  }
  return parsed;
}

function buildDivisionRecordWhere(divisionId?: string) {
  if (!divisionId) return {};
  return {
    OR: [
      { enrollment: { divisionId } },
      { enrollment: { divisionId: null }, student: { currentDivisionId: divisionId } },
    ],
  };
}

function buildAuditLogPrismaWhere(args: AuditLogFilterArgs) {
  const andClauses: any[] = [];

  if (args.startDate || args.endDate) {
    andClauses.push({
      createdAt: {
        ...(args.startDate ? { gte: args.startDate } : {}),
        ...(args.endDate ? { lte: args.endDate } : {}),
      },
    });
  }

  if (args.scopedRecordIds !== undefined) {
    andClauses.push({
      entityId: { in: args.scopedRecordIds },
    });
  }

  if (args.search) {
    const orClauses: any[] = [
      { newValuesJson: { contains: args.search, mode: "insensitive" } },
      { oldValuesJson: { contains: args.search, mode: "insensitive" } },
    ];
    if (args.searchRecordIds && args.searchRecordIds.length > 0) {
      orClauses.push({ entityId: { in: args.searchRecordIds } });
    }
    if (args.searchUserIds && args.searchUserIds.length > 0) {
      orClauses.push({ actorUserId: { in: args.searchUserIds } });
      orClauses.push({ userId: { in: args.searchUserIds } });
    }
    andClauses.push({ OR: orClauses });
  }

  return {
    institutionId: args.institutionId,
    action: "ATTENDANCE_CORRECTED",
    entityType: "ATTENDANCE_RECORD",
    ...(andClauses.length > 0 ? { AND: andClauses } : {}),
  };
}

export async function queryAttendanceCorrectionAuditsWithDeps(
  params: {
    institutionId: string;
    divisionId?: string;
    page: number;
    take: number;
    skip: number;
    startDate?: Date;
    endDate?: Date;
    studentId?: string;
    search?: string;
  },
  deps: AttendanceAuditsQueryDeps
): Promise<{ data: AttendanceAuditEntry[]; pagination: PaginationMeta }> {
  const { institutionId, divisionId, page, take, skip, startDate, endDate } = params;
  const studentIdFilter = params.studentId?.trim() || undefined;
  const searchFilter = params.search?.trim() || undefined;

  const [scopedRecordIds, searchRecordIds, searchUserIds] = await Promise.all([
    divisionId || studentIdFilter
      ? deps.findScopedRecordIds({ institutionId, divisionId, studentId: studentIdFilter })
      : Promise.resolve(undefined),
    searchFilter
      ? deps.findMatchingRecordIdsBySearch({
          institutionId,
          divisionId,
          studentId: studentIdFilter,
          search: searchFilter,
        })
      : Promise.resolve(undefined),
    searchFilter ? deps.findMatchingUserIdsBySearch(searchFilter) : Promise.resolve(undefined),
  ]);

  const filterArgs: AuditLogFilterArgs = {
    institutionId,
    startDate,
    endDate,
    scopedRecordIds,
    search: searchFilter,
    searchRecordIds,
    searchUserIds,
  };

  const [rawLogs, total] = await Promise.all([
    deps.findAuditLogs({ ...filterArgs, skip, take }),
    deps.countAuditLogs(filterArgs),
  ]);

  const entityIds = Array.from(
    new Set(rawLogs.map((l) => l.entityId).filter((id): id is string => Boolean(id)))
  );
  const userIds = Array.from(
    new Set(
      rawLogs
        .map((l) => l.actorUserId || l.userId)
        .filter((id): id is string => Boolean(id))
    )
  );

  const [attendanceRecords, users] = await Promise.all([
    entityIds.length > 0
      ? deps.findAttendanceRecords({ ids: entityIds, institutionId, divisionId })
      : Promise.resolve([]),
    userIds.length > 0 ? deps.findUsers(userIds) : Promise.resolve([]),
  ]);

  const recordMap = new Map(attendanceRecords.map((r) => [r.id, r]));
  const userMap = new Map(users.map((u) => [u.id, u]));

  const data: AttendanceAuditEntry[] = rawLogs.map((log) => {
    const oldVals = safeParseJson(log.oldValuesJson);
    const newVals = safeParseJson(log.newValuesJson);
    const record = recordMap.get(log.entityId);
    const actorId = log.actorUserId || log.userId || null;
    const actor = actorId ? userMap.get(actorId) : undefined;

    const studentName =
      record?.student?.fullName ||
      [record?.student?.firstName, record?.student?.lastName].filter(Boolean).join(" ").trim() ||
      newVals.studentName ||
      "Student";
    const rollNumber = record?.student?.rollNumber || record?.student?.admissionNumber || "—";
    const attendanceDate = record?.date
      ? record.date.toISOString().split("T")[0]
      : newVals.date || "";

    return {
      id: log.id,
      attendanceRecordId: log.entityId,
      studentId: record?.studentId || newVals.studentId || "",
      studentName,
      rollNumber,
      attendanceDate,
      subjectName: record?.subject?.name || "",
      subjectCode: record?.subject?.code || "",
      periodNumber: record?.periodNumber ?? null,
      previousStatus: oldVals.status || newVals.oldStatus || "",
      updatedStatus: newVals.newStatus || newVals.status || "",
      reason: newVals.reason || "",
      correctedBy: actor?.fullName || actor?.name || actor?.email || "Administrator",
      correctedByUserId: actorId,
      correctedAt: log.createdAt.toISOString(),
    };
  });

  return {
    data,
    pagination: buildPaginationMeta(page, take, total),
  };
}

export function isPrismaSerializationConflictError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  return (error as { code?: unknown }).code === "P2034";
}

export async function applyAttendanceCorrectionWithDeps(
  input: {
    institutionId: string;
    divisionId?: string;
    userId?: string | null;
    recordId: string;
    status: string;
    reason?: unknown;
    remarks?: unknown;
  },
  deps: AttendanceCorrectionDeps
) {
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (!reason) {
    throw new CorrectionValidationError("A valid correction reason is required.", 400);
  }

  const nextStatus = String(input.status || "").trim().toUpperCase();
  if (!VALID_ATTENDANCE_CORRECTION_STATUSES.has(nextStatus)) {
    throw new CorrectionValidationError(
      `Invalid attendance status '${input.status}'. Allowed statuses: ${Array.from(VALID_ATTENDANCE_CORRECTION_STATUSES).join(", ")}.`,
      400
    );
  }

  const nextRemarks =
    typeof input.remarks === "string" && input.remarks.trim()
      ? input.remarks.trim()
      : reason;

  try {
    return await deps.runInTransaction(async (tx) => {
      const existing = await tx.findExistingRecord(
        input.recordId,
        input.institutionId,
        input.divisionId
      );
      if (!existing) {
        throw new CorrectionValidationError(
          "Attendance record not found in this institution or authorized division.",
          404
        );
      }

      if (nextStatus === String(existing.status || "").trim().toUpperCase()) {
        throw new CorrectionValidationError(
          "The new status must be different from the currently recorded status.",
          400
        );
      }

      const count = await tx.updateRecord({
        recordId: input.recordId,
        institutionId: input.institutionId,
        divisionId: input.divisionId,
        expectedStatus: existing.status,
        status: nextStatus,
        remarks: nextRemarks,
      });
      if (count === 0) {
        throw new CorrectionValidationError(
          "Attendance record was modified concurrently. Please refresh the attendance record and retry.",
          409
        );
      }

      const updatedRecord = await tx.findUpdatedRecord(input.recordId, input.institutionId);

      await tx.createAuditLog({
        institutionId: input.institutionId,
        userId: input.userId || null,
        actorUserId: input.userId || null,
        action: "ATTENDANCE_CORRECTED",
        entityType: "ATTENDANCE_RECORD",
        entityId: input.recordId,
        oldValuesJson: JSON.stringify({
          status: existing.status,
          remarks: existing.remarks ?? null,
        }),
        newValuesJson: JSON.stringify({
          status: nextStatus,
          oldStatus: existing.status,
          newStatus: nextStatus,
          reason,
          studentId: existing.studentId,
          studentName: existing.student?.fullName || existing.student?.firstName || null,
          date: existing.date ? existing.date.toISOString().split("T")[0] : null,
        }),
      });

      return updatedRecord;
    });
  } catch (error) {
    if (isPrismaSerializationConflictError(error)) {
      throw new CorrectionValidationError(
        "Attendance record was modified concurrently. Please refresh the attendance record and retry.",
        409
      );
    }
    throw error;
  }
}

export const defaultAttendanceAuditsDeps: AttendanceAuditsQueryDeps = {
  findScopedRecordIds: async ({ institutionId, divisionId, studentId }) => {
    const rows = await db.attendanceRecord.findMany({
      where: {
        institutionId,
        ...(studentId ? { studentId } : {}),
        ...buildDivisionRecordWhere(divisionId),
      },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  },
  findMatchingRecordIdsBySearch: async ({ institutionId, divisionId, studentId, search }) => {
    const divisionWhere = buildDivisionRecordWhere(divisionId);
    const rows = await db.attendanceRecord.findMany({
      where: {
        institutionId,
        ...(studentId ? { studentId } : {}),
        AND: [
          ...(divisionId ? [divisionWhere] : []),
          {
            OR: [
              { student: { fullName: { contains: search, mode: "insensitive" } } },
              { student: { firstName: { contains: search, mode: "insensitive" } } },
              { student: { lastName: { contains: search, mode: "insensitive" } } },
              { student: { rollNumber: { contains: search, mode: "insensitive" } } },
              { student: { admissionNumber: { contains: search, mode: "insensitive" } } },
              { subject: { name: { contains: search, mode: "insensitive" } } },
              { subject: { code: { contains: search, mode: "insensitive" } } },
            ],
          },
        ],
      },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  },
  findMatchingUserIdsBySearch: async (search) => {
    const rows = await db.user.findMany({
      where: {
        OR: [
          { fullName: { contains: search, mode: "insensitive" } },
          { name: { contains: search, mode: "insensitive" } },
          { email: { contains: search, mode: "insensitive" } },
        ],
      },
      select: { id: true },
    });
    return rows.map((u) => u.id);
  },
  findAuditLogs: async (args) =>
    db.auditLog.findMany({
      where: buildAuditLogPrismaWhere(args),
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: args.skip,
      take: args.take,
    }),
  countAuditLogs: async (args) =>
    db.auditLog.count({
      where: buildAuditLogPrismaWhere(args),
    }),
  findAttendanceRecords: async ({ ids, institutionId, divisionId }) =>
    db.attendanceRecord.findMany({
      where: {
        id: { in: ids },
        institutionId,
        ...buildDivisionRecordWhere(divisionId),
      },
      select: {
        id: true,
        studentId: true,
        date: true,
        periodNumber: true,
        student: {
          select: {
            id: true,
            fullName: true,
            firstName: true,
            lastName: true,
            rollNumber: true,
            admissionNumber: true,
          },
        },
        subject: {
          select: {
            id: true,
            name: true,
            code: true,
          },
        },
      },
    }),
  findUsers: async (ids) =>
    db.user.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        fullName: true,
        name: true,
        email: true,
      },
    }),
};

export const defaultAttendanceCorrectionDeps: AttendanceCorrectionDeps = {
  runInTransaction: async (fn) =>
    db.$transaction(
      async (tx) =>
        fn({
          findExistingRecord: async (recordId, institutionId, divisionId) =>
            tx.attendanceRecord.findFirst({
              where: {
                id: recordId,
                institutionId,
                ...buildDivisionRecordWhere(divisionId),
              },
              include: { student: { select: { fullName: true, firstName: true } } },
            }),
          updateRecord: async ({ recordId, institutionId, divisionId, expectedStatus, status, remarks }) => {
            const res = await tx.attendanceRecord.updateMany({
              where: {
                id: recordId,
                institutionId,
                status: expectedStatus,
                ...buildDivisionRecordWhere(divisionId),
              },
              data: { status, remarks },
            });
            return res.count;
          },
          findUpdatedRecord: async (recordId, institutionId) =>
            tx.attendanceRecord.findFirst({
              where: { id: recordId, institutionId },
            }),
          createAuditLog: async (data) => tx.auditLog.create({ data }),
        }),
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead }
    ),
};
