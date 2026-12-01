import "server-only";
import { Prisma, SupportTicketPriority, SupportTicketStatus } from "@prisma/client";
import { prisma } from "@/lib/super-admin/prisma";
import { parseTicketDescription } from "@/lib/services/support-ticket.service";

export const supportCategories = [
  "Login & Authentication", "Student Management", "Faculty Management", "Academic Configuration",
  "Attendance", "Timetable", "Examination & Results", "Fees & Payments", "Email & Notifications",
  "Database & Technical Issues", "Data Correction", "Other",
] as const;

export const supportStatuses = ["OPEN", "IN_PROGRESS", "WAITING_FOR_RESPONSE", "RESOLVED", "CLOSED"] as const;
export const supportPriorities = ["LOW", "NORMAL", "HIGH", "URGENT"] as const;

export function supportStatusLabel(status: SupportTicketStatus): string {
  const labels: Record<SupportTicketStatus, string> = {
    OPEN: "Open", IN_PROGRESS: "In Progress", WAITING_FOR_RESPONSE: "Waiting for Institution",
    RESOLVED: "Resolved", CLOSED: "Closed",
  };
  return labels[status];
}

export function supportPriorityLabel(priority: SupportTicketPriority): string {
  const labels: Record<SupportTicketPriority, string> = {
    LOW: "Low", NORMAL: "Medium", HIGH: "High", URGENT: "Critical",
  };
  return labels[priority];
}

export function ticketCategory(description: string): string {
  const category = parseTicketDescription(description).metadata?.category;
  return typeof category === "string" && category.trim() ? category : "Other";
}

export type SupportFilters = {
  search: string;
  status?: SupportTicketStatus;
  priority?: SupportTicketPriority;
  category?: string;
  page: number;
};

const pageSize = 20;

export async function getSupportDashboard(filters: SupportFilters) {
  const where: Prisma.SupportTicketWhereInput = {
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.priority ? { priority: filters.priority } : {}),
    ...(filters.search ? {
      OR: [
        { ticketNumber: { contains: filters.search, mode: "insensitive" } },
        { subject: { contains: filters.search, mode: "insensitive" } },
        { institution: { name: { contains: filters.search, mode: "insensitive" } } },
      ],
    } : {}),
  };
  const [all, open, inProgress, resolved, highPriority] = await Promise.all([
    prisma.supportTicket.count(),
    prisma.supportTicket.count({ where: { status: "OPEN" } }),
    prisma.supportTicket.count({ where: { status: "IN_PROGRESS" } }),
    prisma.supportTicket.count({ where: { status: "RESOLVED" } }),
    prisma.supportTicket.count({ where: { priority: { in: ["HIGH", "URGENT"] } } }),
  ]);
  const orderBy: Prisma.SupportTicketOrderByWithRelationInput[] = [{ createdAt: "desc" }, { id: "desc" }];
  let total: number;
  let pageIds: string[] | undefined;

  if (filters.category) {
    total = 0;
    pageIds = [];
    let cursor: string | undefined;
    while (true) {
      const batch = await prisma.supportTicket.findMany({
        where, select: { id: true, description: true }, orderBy, take: 500,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      });
      for (const ticket of batch) {
        if (ticketCategory(ticket.description) !== filters.category) continue;
        if (total >= (filters.page - 1) * pageSize && total < filters.page * pageSize) pageIds.push(ticket.id);
        total++;
      }
      if (batch.length < 500) break;
      cursor = batch[batch.length - 1].id;
    }
  } else {
    total = await prisma.supportTicket.count({ where });
  }

  const tickets = await prisma.supportTicket.findMany({
    where: pageIds ? { ...where, id: { in: pageIds } } : where,
    select: {
      id: true, ticketNumber: true, subject: true, description: true, priority: true, status: true, createdAt: true,
      institution: { select: { name: true } }, assignedTo: { select: { name: true } },
    },
    orderBy,
    ...(pageIds ? {} : { skip: (filters.page - 1) * pageSize, take: pageSize }),
  });
  return { tickets, total, pageSize, counts: { all, open, inProgress, resolved, highPriority } };
}
