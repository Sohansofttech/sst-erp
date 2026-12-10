import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import db from "@/lib/db";
import { resolveAdminContext, handleAdminApiError } from "@/lib/security/admin-auth";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";
import { PERMISSIONS } from "@/lib/security/rbac";
import { resolveUserPermissionsFromDb } from "@/lib/security/rbac-server";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type WardenTransaction = Prisma.TransactionClient;

function responseError(error: string, status: number) {
  return NextResponse.json({ success: false, error }, { status });
}

async function restoreStaffRoleIfNoLongerAssigned(
  tx: WardenTransaction,
  institutionId: string,
  userId: string,
) {
  const assignedBlocks = await tx.hostelBlock.count({ where: { institutionId, wardenUserId: userId } });
  if (assignedBlocks > 0) return false;

  const assignmentHistory = await tx.auditLog.findMany({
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

export async function GET(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.ADMIN_ALL,
    });
    await requireReadReq(req, institutionId);

    const [rawBlocks, staff, assignments] = await Promise.all([
      db.hostelBlock.findMany({
        where: { institutionId },
        select: {
          id: true,
          name: true,
          type: true,
          wardenUserId: true,
        },
        orderBy: { name: "asc" },
      }),
      db.user.findMany({
        where: {
          institutionId,
          role: { in: ["STAFF", "HOSTEL_WARDEN"] },
          isActive: true,
          status: "ACTIVE",
        },
        select: { id: true, fullName: true, email: true, role: true },
        orderBy: { fullName: "asc" },
      }),
      db.userRoleAssignment.findMany({
        where: { institutionId },
        select: { userId: true },
      }),
    ]);
    const assignedUserIds = rawBlocks
      .map((block) => block.wardenUserId)
      .filter((id): id is string => Boolean(id));
    const assignedUsers = assignedUserIds.length > 0
      ? await db.user.findMany({
          where: { institutionId, id: { in: assignedUserIds } },
          select: { id: true, fullName: true, email: true, role: true },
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
    for (const member of staff) {
      const roleCount = assignedRoleCounts.get(member.id) || 0;
      if (member.role === "STAFF" && roleCount > 0) continue;
      if (member.role === "HOSTEL_WARDEN") {
        const { permissions } = await resolveUserPermissionsFromDb(member.id, institutionId, member.role);
        if (!permissions.includes(PERMISSIONS.HOSTEL_READ)) continue;
      }
      eligibleStaff.push(member);
    }

    return NextResponse.json({ success: true, data: { blocks, eligibleStaff } });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { institutionId, userId: actorUserId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.ADMIN_ALL,
    });
    await requireWriteReq(req, institutionId);
    const body = await req.json();
    const blockId = String(body.blockId || "");
    const wardenUserId = String(body.wardenUserId || "");

    if (!UUID_REGEX.test(blockId) || !UUID_REGEX.test(wardenUserId)) {
      return responseError("A valid hostel block and Warden account are required.", 400);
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
          status: "ACTIVE",
        },
        select: { id: true, fullName: true, role: true },
      });
      if (!warden) {
        return { error: "Select an active Staff or Warden account from this institution.", status: 400 };
      }

      if (warden.role === "STAFF") {
        const existingAssignments = await tx.userRoleAssignment.count({
          where: { userId: warden.id, institutionId },
        });
        if (existingAssignments > 0) {
          return {
            error: "This staff account has other role assignments. Review its roles before assigning Warden access.",
            status: 409,
          };
        }
      } else {
        const { permissions } = await resolveUserPermissionsFromDb(warden.id, institutionId, warden.role);
        if (!permissions.includes(PERMISSIONS.HOSTEL_READ)) {
          return { error: "This Warden account does not have authorized hostel permissions.", status: 403 };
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
            status: "ACTIVE",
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
      await tx.auditLog.create({
        data: {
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
        },
      });

      return { data: { blockId: block.id, blockName: block.name, wardenUserId: warden.id } };
    }, { isolationLevel: "Serializable" });

    if ("error" in result) return responseError(String(result.error || "Warden assignment failed."), Number(result.status || 500));
    return NextResponse.json({ success: true, data: result.data });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { institutionId, userId: actorUserId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.ADMIN_ALL,
    });
    await requireWriteReq(req, institutionId);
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
      await tx.auditLog.create({
        data: {
          institutionId,
          userId: removedWarden?.id || null,
          actorUserId,
          action: "HOSTEL_WARDEN_REMOVED",
          entityType: "HOSTEL_BLOCK",
          entityId: block.id,
          oldValuesJson: JSON.stringify({ wardenUserId: block.wardenUserId }),
          newValuesJson: JSON.stringify({ wardenUserId: null, blockName: block.name, restoredToStaff }),
        },
      });
      return { data: { blockId: block.id, wardenUserId: null, restoredToStaff } };
    }, { isolationLevel: "Serializable" });

    if ("error" in result) return responseError(String(result.error || "Warden removal failed."), Number(result.status || 500));
    return NextResponse.json({ success: true, data: result.data });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
