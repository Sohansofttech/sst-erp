import "server-only";
import { prisma } from "@/lib/super-admin/prisma";

export const primaryPlatformAdminEmail = "kiran@junkitout.in";

export async function getManagedPlatformAdmins() {
  const invitationEvents = await prisma.platformAuditLog.findMany({
    where: { action: "PLATFORM_ADMIN_INVITED", entity: "User", entityId: { not: null } },
    select: { entityId: true },
  });
  const invitedUserIds = [...new Set(invitationEvents.map((event) => event.entityId).filter((id): id is string => id !== null))];
  return prisma.platformUser.findMany({
    where: {
      OR: [
        { email: primaryPlatformAdminEmail },
        { id: { in: invitedUserIds } },
      ],
    },
    orderBy: [{ createdAt: "asc" }, { name: "asc" }],
    select: {
      id: true,
      name: true,
      email: true,
      platformRole: true,
      status: true,
      createdAt: true,
    },
  });
}
