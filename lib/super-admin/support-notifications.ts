import "server-only";
import { prisma } from "@/lib/super-admin/prisma";

const createdAction = "SUPPORT_TICKET_CREATED";
const readAction = "SUPPORT_NOTIFICATION_READ";
const entity = "SupportTicket";

export async function getSuperAdminSupportNotifications(userId: string) {
  const [countRows, events] = await Promise.all([
    prisma.$queryRaw<Array<{ unreadCount: bigint | number }>>`
      SELECT COUNT(DISTINCT event."entityId")::bigint AS "unreadCount"
      FROM "AuditLog" AS event
      WHERE event."action" = ${createdAction}
        AND event."entity" = ${entity}
        AND event."entityId" IS NOT NULL
        AND NOT EXISTS (
          SELECT 1
          FROM "AuditLog" AS read_event
          WHERE read_event."action" = ${readAction}
            AND read_event."entity" = ${entity}
            AND read_event."entityId" = event."entityId"
            AND read_event."userId" = CAST(${userId} AS uuid)
        )
    `,
    prisma.platformAuditLog.findMany({
      where: { action: createdAction, entity, entityId: { not: null } },
      select: { entityId: true, createdAt: true },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 50,
    }),
  ]);

  const eventByTicketId = new Map<string, Date>();
  for (const event of events) {
    if (event.entityId && !eventByTicketId.has(event.entityId)) {
      eventByTicketId.set(event.entityId, event.createdAt);
    }
  }
  const ticketIds = [...eventByTicketId.keys()].slice(0, 10);
  if (ticketIds.length === 0) {
    return { unreadCount: Number(countRows[0]?.unreadCount ?? 0), notifications: [] };
  }

  const [tickets, readEvents] = await Promise.all([
    prisma.supportTicket.findMany({
      where: { id: { in: ticketIds } },
      select: {
        id: true,
        ticketNumber: true,
        subject: true,
        priority: true,
        createdAt: true,
        institution: { select: { name: true } },
      },
    }),
    prisma.platformAuditLog.findMany({
      where: { userId, action: readAction, entity, entityId: { in: ticketIds } },
      select: { entityId: true },
    }),
  ]);
  const readTicketIds = new Set(readEvents.map((event) => event.entityId).filter((id): id is string => id !== null));
  const ticketsById = new Map(tickets.map((ticket) => [ticket.id, ticket]));
  const notifications = ticketIds.flatMap((id) => {
    const ticket = ticketsById.get(id);
    const createdAt = eventByTicketId.get(id);
    if (!ticket || !createdAt) return [];
    return [{
      ticketId: ticket.id,
      ticketNumber: ticket.ticketNumber,
      institutionName: ticket.institution.name,
      subject: ticket.subject,
      priority: ticket.priority,
      createdAt: ticket.createdAt.toISOString(),
      isRead: readTicketIds.has(ticket.id),
    }];
  });

  return { unreadCount: Number(countRows[0]?.unreadCount ?? 0), notifications };
}

export async function markSuperAdminSupportNotificationRead(userId: string, ticketId: string) {
  const [ticket, notification, existingRead] = await Promise.all([
    prisma.supportTicket.findUnique({
      where: { id: ticketId },
      select: { id: true, institutionId: true },
    }),
    prisma.platformAuditLog.findFirst({
      where: { action: createdAction, entity, entityId: ticketId },
      select: { id: true },
    }),
    prisma.platformAuditLog.findFirst({
      where: { userId, action: readAction, entity, entityId: ticketId },
      select: { id: true },
    }),
  ]);
  if (!ticket || !notification) return false;
  if (existingRead) return true;

  await prisma.platformAuditLog.create({
    data: {
      userId,
      institutionId: ticket.institutionId,
      action: readAction,
      entity,
      entityId: ticketId,
      result: "SUCCESS",
    },
  });
  return true;
}
