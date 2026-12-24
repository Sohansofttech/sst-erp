import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import db from "@/lib/db";
import { resolveAdminContext, handleAdminApiError } from "@/lib/security/admin-auth";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";
import { PERMISSIONS } from "@/lib/security/rbac";
import { resolveUserPermissionsFromDb } from "@/lib/security/rbac-server";
import { createStaff, detectHostelSchemaCapabilities } from "@/lib/services/institution-admin.service";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WARDEN_HISTORY_ACTIONS = [
  "HOSTEL_WARDEN_ASSIGNED",
  "HOSTEL_WARDEN_REASSIGNED",
  "HOSTEL_WARDEN_REMOVED",
  "STAFF_CREATED",
] as const;

type WardenTransaction = Prisma.TransactionClient;

function responseError(error: string, status: number) {
  return NextResponse.json({ success: false, error }, { status });
}

function handleWardenManagementError(error: unknown) {
  const code = (error as { code?: string })?.code;
  if (code === "P2021") {
    return responseError("Warden management is unavailable because the required Hostel database tables are not installed.", 503);
  }
  if (code === "P2022") {
    return responseError("Warden management is unavailable because the hostel database schema needs an update.", 503);
  }
  if (code === "P2023") {
    return responseError("Invalid identifier format for Warden assignment.", 400);
  }
  if (code === "P2002") {
    return responseError("A Warden account or assignment with these details already exists.", 409);
  }
  if (code === "P2003") {
    return responseError("Required institution or role linkage for Warden creation was not found.", 400);
  }
  if (
    error &&
    typeof error === "object" &&
    "name" in error &&
    (error as { name?: string }).name === "PrismaClientValidationError"
  ) {
    return responseError("Warden account could not be saved due to invalid database fields.", 400);
  }
  return handleAdminApiError(error);
}

async function writeWardenAuditLog(
  tx: WardenTransaction,
  entry: {
    institutionId: string;
    userId: string | null;
    actorUserId?: string | null;
    action: string;
    entityType: string;
    entityId: string;
    oldValuesJson: string;
    newValuesJson: string;
  },
) {
  if (typeof (tx as { $executeRaw?: unknown }).$executeRaw === "function") {
    const id = crypto.randomUUID();
    await tx.$executeRaw`
      INSERT INTO audit_logs (
        "id", "institutionId", "userId", "actorUserId", "action", "entityType", "entityId", "oldValuesJson", "newValuesJson", "createdAt"
      ) VALUES (
        ${id},
        ${entry.institutionId},
        ${entry.userId},
        ${entry.actorUserId || null},
        ${entry.action},
        ${entry.entityType},
        ${entry.entityId},
        ${entry.oldValuesJson},
        ${entry.newValuesJson},
        NOW()
      )
    `;
    return;
  }

  await tx.auditLog.create({
    data: {
      institutionId: entry.institutionId,
      userId: entry.userId,
      actorUserId: entry.actorUserId || null,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      oldValuesJson: entry.oldValuesJson,
      newValuesJson: entry.newValuesJson,
    },
  });
}

async function restoreStaffRoleIfNoLongerAssigned(
  tx: WardenTransaction,
  institutionId: string,
  userId: string,
) {
  const assignedBlocks = await tx.hostelBlock.count({ where: { institutionId, wardenUserId: userId } });
  if (assignedBlocks > 0) return false;

  const assignmentHistory =
    typeof (tx as { $queryRaw?: unknown }).$queryRaw === "function"
      ? ((await tx.$queryRaw`
          SELECT "newValuesJson"
          FROM audit_logs
          WHERE "institutionId" = ${institutionId}
            AND "userId" = ${userId}
            AND "entityType" = 'HOSTEL_BLOCK'
            AND "action" IN ('HOSTEL_WARDEN_ASSIGNED', 'HOSTEL_WARDEN_REASSIGNED')
          ORDER BY "createdAt" ASC
        `) as Array<{ newValuesJson?: string | null }>)
      : await tx.auditLog.findMany({
          where: {
            institutionId,
            userId,
            entityType: "HOSTEL_BLOCK",
            action: { in: ["HOSTEL_WARDEN_ASSIGNED", "HOSTEL_WARDEN_REASSIGNED"] },
          },
          select: { newValuesJson: true },
          orderBy: { createdAt: "asc" },
        });
  const wasPromotedFromStaff = assignmentHistory.some((entry: { newValuesJson?: string | null }) => {
    try {
      return JSON.parse(entry.newValuesJson || "{}").promotedFromRole === "STAFF";
    } catch {
      return false;
    }
  });
  if (!wasPromotedFromStaff) return false;

  const result = await tx.user.updateMany({
    where: { id: userId, institutionId, role: "HOSTEL_WARDEN" },
    data: { role: "STAFF" },
  });
  return result.count > 0;
}

async function loadAssignmentHistory(institutionId: string) {
  try {
    const rawLogs =
      typeof (db as { $queryRaw?: unknown }).$queryRaw === "function"
        ? ((await db.$queryRaw`
            SELECT id, action, "entityType", "entityId", "userId", "actorUserId", "oldValuesJson", "newValuesJson", "createdAt"
            FROM audit_logs
            WHERE "institutionId" = ${institutionId}
              AND (
                "entityType" = 'HOSTEL_BLOCK'
                OR ("entityType" = 'HOSTEL_WARDEN' AND action = 'STAFF_CREATED')
              )
              AND action IN ('HOSTEL_WARDEN_ASSIGNED', 'HOSTEL_WARDEN_REASSIGNED', 'HOSTEL_WARDEN_REMOVED', 'STAFF_CREATED')
            ORDER BY "createdAt" DESC
            LIMIT 25
          `) as Array<{
            id: string;
            action: string;
            entityType: string;
            entityId: string;
            userId: string | null;
            actorUserId: string | null;
            oldValuesJson: string | null;
            newValuesJson: string | null;
            createdAt: Date | string;
          }>)
        : typeof (db as { auditLog?: { findMany?: unknown } }).auditLog?.findMany === "function"
          ? await db.auditLog.findMany({
              where: {
                institutionId,
                OR: [
                  { entityType: "HOSTEL_BLOCK" },
                  { entityType: "HOSTEL_WARDEN", action: "STAFF_CREATED" },
                ],
                action: { in: [...WARDEN_HISTORY_ACTIONS] },
              },
              select: {
                id: true,
                action: true,
                entityType: true,
                entityId: true,
                userId: true,
                actorUserId: true,
                oldValuesJson: true,
                newValuesJson: true,
                createdAt: true,
              },
              orderBy: { createdAt: "desc" },
              take: 25,
            })
          : [];

    const relatedUserIds = Array.from(
      new Set(
        rawLogs
          .flatMap((log) => [log.userId, log.actorUserId])
          .filter((id): id is string => Boolean(id)),
      ),
    );
    const relatedUsers =
      relatedUserIds.length > 0 && typeof (db.user as { findMany?: unknown })?.findMany === "function"
        ? await db.user.findMany({
            where: { institutionId, id: { in: relatedUserIds } },
            select: { id: true, fullName: true, email: true },
          })
        : [];
    const userById = new Map(relatedUsers.map((u) => [u.id, u]));

    return rawLogs.map((log) => {
      let parsedNew: Record<string, unknown> = {};
      try {
        parsedNew = log.newValuesJson ? (JSON.parse(log.newValuesJson) as Record<string, unknown>) : {};
      } catch {
        parsedNew = {};
      }
      const targetUser = log.userId ? userById.get(log.userId) : undefined;
      const actorUser = log.actorUserId ? userById.get(log.actorUserId) : undefined;
      return {
        id: log.id,
        action: log.action,
        entityType: log.entityType,
        entityId: log.entityId,
        blockName: typeof parsedNew.blockName === "string" ? parsedNew.blockName : null,
        wardenName: targetUser?.fullName || null,
        wardenEmail: targetUser?.email || (typeof parsedNew.email === "string" ? parsedNew.email : null),
        actorName: actorUser?.fullName || null,
        createdAt: log.createdAt,
      };
    });
  } catch {
    return [];
  }
}

async function hasHostelInfrastructureTables() {
  if (typeof detectHostelSchemaCapabilities === "function") {
    const caps = await detectHostelSchemaCapabilities(db);
    return caps.hostelInfrastructureTables;
  }
  return true;
}

export async function GET(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.ADMIN_ALL,
    });
    await requireReadReq(req, institutionId);

    const infrastructureReady = await hasHostelInfrastructureTables();

    const [rawBlocks, staff, assignments, assignmentHistory] = await Promise.all([
      infrastructureReady
        ? db.hostelBlock.findMany({
            where: { institutionId },
            select: {
              id: true,
              name: true,
              type: true,
              wardenUserId: true,
            },
            orderBy: { name: "asc" },
          })
        : Promise.resolve([]),
      db.user.findMany({
        where: {
          institutionId,
          role: { in: ["STAFF", "HOSTEL_WARDEN"] },
        },
        select: { id: true, fullName: true, email: true, role: true, status: true, isActive: true, createdAt: true },
        orderBy: { fullName: "asc" },
      }),
      UUID_REGEX.test(institutionId) &&
      typeof (db as { userRoleAssignment?: { findMany?: unknown } }).userRoleAssignment?.findMany === "function"
        ? db.userRoleAssignment
            .findMany({
              where: { institutionId },
              select: { userId: true },
            })
            .catch(() => [] as Array<{ userId: string }>)
        : Promise.resolve([] as Array<{ userId: string }>),
      loadAssignmentHistory(institutionId),
    ]);
    const assignedUserIds = rawBlocks
      .map((block) => block.wardenUserId)
      .filter((id): id is string => Boolean(id));
    const assignedUsers = assignedUserIds.length > 0
      ? await db.user.findMany({
          where: { institutionId, id: { in: assignedUserIds } },
          select: { id: true, fullName: true, email: true, role: true, status: true, isActive: true },
        })
      : [];
    const assignedUserById = new Map(assignedUsers.map((user) => [user.id, user]));
    const blocks = rawBlocks.map((block) => ({
      ...block,
      warden: block.wardenUserId ? assignedUserById.get(block.wardenUserId) || null : null,
    }));

    const assignedRoleCounts = new Map<string, number>();
    for (const assignment of assignments) {
      assignedRoleCounts.set(assignment.userId, (assignedRoleCounts.get(assignment.userId) || 0) + 1);
    }

    const eligibleStaff = [];
    const pendingWardens = [];
    for (const member of staff) {
      const memberStatus = member.status ?? "ACTIVE";
      if (!member.isActive || memberStatus !== "ACTIVE") {
        if (member.role === "HOSTEL_WARDEN") {
          pendingWardens.push({
            id: member.id,
            fullName: member.fullName,
            email: member.email,
            role: member.role,
            status: memberStatus,
            isActive: member.isActive,
            createdAt: member.createdAt,
          });
        }
        continue;
      }
      const roleCount = assignedRoleCounts.get(member.id) || 0;
      if (member.role === "STAFF" && roleCount > 0) continue;
      if (member.role === "HOSTEL_WARDEN") {
        const { permissions } = await resolveUserPermissionsFromDb(member.id, institutionId, member.role);
        if (!permissions.includes(PERMISSIONS.HOSTEL_READ)) continue;
      }
      eligibleStaff.push(member);
    }

    return NextResponse.json({
      success: true,
      data: {
        blocks,
        eligibleStaff,
        pendingWardens,
        assignmentHistory,
        infrastructureReady,
      },
    });
  } catch (error) {
    return handleWardenManagementError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { institutionId, userId: actorUserId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.ADMIN_ALL,
    });
    await requireWriteReq(req, institutionId);
    const body = await req.json();
    const fullName = typeof body.fullName === "string" ? body.fullName.trim() : "";
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const phone = typeof body.phone === "string" ? body.phone.trim() : "";

    if (!fullName || fullName.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return responseError("Enter a full name and valid email address.", 400);
    }
    if (phone.length > 40) return responseError("Mobile number must be 40 characters or fewer.", 400);

    const existingUser = await db.user.findFirst({
      where: { email },
      select: { id: true, institutionId: true },
    });
    if (existingUser) {
      return responseError(
        existingUser.institutionId === institutionId
          ? "An account with this email already exists. Assign the existing eligible staff or Warden account instead of creating a duplicate."
          : "This email is already registered and cannot be provisioned for this institution.",
        409,
      );
    }

    const created = await createStaff(institutionId, {
      fullName,
      email,
      phone: phone || undefined,
      role: "HOSTEL_WARDEN",
      designation: "Hostel Warden",
      department: "Hostel Administration",
      actorUserId,
      requireNewUser: true,
    });
    const invitationSent = created.invitationSent === true;

    return NextResponse.json({
      success: true,
      message: invitationSent
        ? "Warden account created and password setup invitation sent."
        : "Warden account created, but the password setup invitation could not be sent.",
      data: {
        id: created.user?.id || created.id,
        fullName,
        email,
        role: "HOSTEL_WARDEN",
        isActive: created.user?.isActive ?? created.isActive,
        invitationSent,
        invitationError: invitationSent ? null : created.invitationError || "Email delivery failed.",
      },
    });
  } catch (error) {
    if ((error as { code?: string })?.code === "P2021") {
      return responseError("Warden account creation is unavailable because the required institution database tables are not installed.", 503);
    }
    return handleWardenManagementError(error);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { institutionId, userId: actorUserId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.ADMIN_ALL,
    });
    await requireWriteReq(req, institutionId);
    if (!(await hasHostelInfrastructureTables())) {
      return responseError("Warden assignment is unavailable because the required Hostel database tables are not installed.", 503);
    }
    const body = await req.json();
    const blockId = String(body.blockId || "").trim();
    const wardenUserId = String(body.wardenUserId || "").trim();

    if (!UUID_REGEX.test(blockId) || !wardenUserId || wardenUserId.length > 128) {
      return responseError("A valid hostel block and Warden account are required.", 400);
    }

    const preWarden = await db.user.findFirst({
      where: {
        id: wardenUserId,
        institutionId,
        role: { in: ["STAFF", "HOSTEL_WARDEN"] },
        isActive: true,
      },
      select: { id: true, role: true, status: true },
    });
    if (preWarden && (preWarden.status ?? "ACTIVE") === "ACTIVE" && preWarden.role !== "STAFF") {
      const { permissions } = await resolveUserPermissionsFromDb(
        preWarden.id,
        institutionId,
        preWarden.role
      );
      if (!permissions.includes(PERMISSIONS.HOSTEL_READ)) {
        return responseError("This Warden account does not have authorized hostel permissions.", 403);
      }
    }

    const result = await db.$transaction(async (tx: WardenTransaction) => {
      const block = await tx.hostelBlock.findFirst({
        where: { id: blockId, institutionId },
        select: { id: true, name: true, wardenUserId: true },
      });
      if (!block) return { error: "Hostel block not found or access denied.", status: 404 };
      if (block.wardenUserId === wardenUserId) {
        return { error: "This Warden is already assigned to this hostel block.", status: 409 };
      }

      const warden = await tx.user.findFirst({
        where: {
          id: wardenUserId,
          institutionId,
          role: { in: ["STAFF", "HOSTEL_WARDEN"] },
          isActive: true,
        },
        select: { id: true, fullName: true, role: true, status: true },
      });
      if (!warden || (warden.status ?? "ACTIVE") !== "ACTIVE") {
        return { error: "Select an active Staff or Warden account from this institution.", status: 400 };
      }

      if (warden.role === "STAFF") {
        const existingAssignments =
          UUID_REGEX.test(institutionId) &&
          typeof (tx as { userRoleAssignment?: { count?: unknown } }).userRoleAssignment?.count === "function"
            ? await tx.userRoleAssignment.count({
                where: { userId: warden.id, institutionId },
              })
            : 0;
        if (existingAssignments > 0) {
          return {
            error: "This staff account has other role assignments. Review its roles before assigning Warden access.",
            status: 409,
          };
        }
      }

      const oldWarden = block.wardenUserId
        ? await tx.user.findFirst({
            where: { id: block.wardenUserId, institutionId },
            select: { id: true, fullName: true, role: true },
          })
        : null;

      if (warden.role === "STAFF") {
        const promoted = await tx.user.updateMany({
          where: {
            id: warden.id,
            institutionId,
            role: "STAFF",
            isActive: true,
          },
          data: { role: "HOSTEL_WARDEN" },
        });
        if (promoted.count !== 1) {
          return { error: "This staff account changed while assigning it. Refresh and try again.", status: 409 };
        }
      }

      const updatedBlock = await tx.hostelBlock.updateMany({
        where: { id: blockId, institutionId, wardenUserId: block.wardenUserId },
        data: { wardenUserId },
      });
      if (updatedBlock.count !== 1) {
        return { error: "The Warden assignment changed concurrently. Refresh and try again.", status: 409 };
      }

      let oldWardenRestoredToStaff = false;
      if (oldWarden && oldWarden.id !== warden.id && oldWarden.role === "HOSTEL_WARDEN") {
        oldWardenRestoredToStaff = await restoreStaffRoleIfNoLongerAssigned(tx, institutionId, oldWarden.id);
      }

      const action = block.wardenUserId ? "HOSTEL_WARDEN_REASSIGNED" : "HOSTEL_WARDEN_ASSIGNED";
      await writeWardenAuditLog(tx, {
        institutionId,
        userId: warden.id,
        actorUserId,
        action,
        entityType: "HOSTEL_BLOCK",
        entityId: block.id,
        oldValuesJson: JSON.stringify({ wardenUserId: block.wardenUserId, role: warden.role }),
        newValuesJson: JSON.stringify({
          wardenUserId: warden.id,
          blockName: block.name,
          promotedFromRole: warden.role === "STAFF" ? "STAFF" : undefined,
          oldWardenUserId: oldWarden?.id || null,
          oldWardenRestoredToStaff,
        }),
      });

      return { data: { blockId: block.id, blockName: block.name, wardenUserId: warden.id } };
    }, { isolationLevel: "Serializable", maxWait: 10000, timeout: 15000 });

    if ("error" in result) return responseError(String(result.error || "Warden assignment failed."), Number(result.status || 500));
    return NextResponse.json({ success: true, data: result.data });
  } catch (error) {
    return handleWardenManagementError(error);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { institutionId, userId: actorUserId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.ADMIN_ALL,
    });
    await requireWriteReq(req, institutionId);
    if (!(await hasHostelInfrastructureTables())) {
      return responseError("Warden assignment is unavailable because the required Hostel database tables are not installed.", 503);
    }
    const blockId = req.nextUrl.searchParams.get("blockId") || "";
    if (!UUID_REGEX.test(blockId)) return responseError("A valid hostel block is required.", 400);

    const result = await db.$transaction(async (tx: WardenTransaction) => {
      const block = await tx.hostelBlock.findFirst({
        where: { id: blockId, institutionId },
        select: { id: true, name: true, wardenUserId: true },
      });
      if (!block) return { error: "Hostel block not found or access denied.", status: 404 };
      if (!block.wardenUserId) return { error: "This hostel block has no assigned Warden.", status: 409 };

      const removedWarden = await tx.user.findFirst({
        where: { id: block.wardenUserId, institutionId },
        select: { id: true, fullName: true, role: true },
      });
      const cleared = await tx.hostelBlock.updateMany({
        where: { id: blockId, institutionId, wardenUserId: block.wardenUserId },
        data: { wardenUserId: null },
      });
      if (cleared.count !== 1) {
        return { error: "The Warden assignment changed concurrently. Refresh and try again.", status: 409 };
      }

      let restoredToStaff = false;
      if (removedWarden?.id && removedWarden.role === "HOSTEL_WARDEN") {
        restoredToStaff = await restoreStaffRoleIfNoLongerAssigned(tx, institutionId, removedWarden.id);
      }
      await writeWardenAuditLog(tx, {
        institutionId,
        userId: removedWarden?.id || null,
        actorUserId,
        action: "HOSTEL_WARDEN_REMOVED",
        entityType: "HOSTEL_BLOCK",
        entityId: block.id,
        oldValuesJson: JSON.stringify({ wardenUserId: block.wardenUserId }),
        newValuesJson: JSON.stringify({ wardenUserId: null, blockName: block.name, restoredToStaff }),
      });
      return { data: { blockId: block.id, wardenUserId: null, restoredToStaff } };
    }, { isolationLevel: "Serializable" });

    if ("error" in result) return responseError(String(result.error || "Warden removal failed."), Number(result.status || 500));
    return NextResponse.json({ success: true, data: result.data });
  } catch (error) {
    return handleWardenManagementError(error);
  }
}
