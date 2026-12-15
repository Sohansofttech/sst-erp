import "server-only";
import { Prisma, SupportTicketPriority, SupportTicketStatus } from "@prisma/client";
import { prisma } from "@/lib/super-admin/prisma";
import { parseTicketDescription } from "@/lib/services/support-ticket.service";
import { randomUUID } from "node:crypto";
import { measureSuperAdminDb } from "@/lib/super-admin/performance";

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
  priority?: SupportTicketPriority | "HIGH_PRIORITY";
  category?: string;
  page: number;
};

export function supportKpiHref(filters: SupportFilters, key: string): string {
  const query = new URLSearchParams();
  if (filters.search) query.set("q", filters.search);
  if (filters.category) query.set("category", filters.category);
  if (key === "open") query.set("status", "OPEN");
  else if (key === "in-progress") query.set("status", "IN_PROGRESS");
  else if (key === "resolved") query.set("status", "RESOLVED");
  else if (key === "high-priority") {
    if (filters.status) query.set("status", filters.status);
    query.set("priority", "HIGH_PRIORITY");
  }
  if (key !== "all" && key !== "high-priority" && filters.priority) {
    query.set("priority", filters.priority);
  }
  const suffix = query.toString();
  return suffix ? `/super-admin/support?${suffix}` : "/super-admin/support";
}

const pageSize = 20;

export async function getSupportDashboard(filters: SupportFilters, correlationId = randomUUID()) {
  const measureDb = <T>(operation: string, run: () => Promise<T>) =>
    measureSuperAdminDb(correlationId, operation, run);
  const where: Prisma.SupportTicketWhereInput = {
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.priority
      ? {
          priority: filters.priority === "HIGH_PRIORITY"
            ? { in: ["HIGH", "URGENT"] }
            : filters.priority,
        }
      : {}),
    ...(filters.search ? {
      OR: [
        { ticketNumber: { contains: filters.search, mode: "insensitive" } },
        { subject: { contains: filters.search, mode: "insensitive" } },
        { institution: { name: { contains: filters.search, mode: "insensitive" } } },
      ],
    } : {}),
  };
  const globalCounts = await measureDb("support.global_counts.group_by", () => prisma.supportTicket.groupBy({
    by: ["status", "priority"],
    _count: { _all: true },
  }));
  const counts = globalCounts.reduce(
    (result, item) => {
      const amount = item._count._all;
      result.all += amount;
      if (item.status === "OPEN") result.open += amount;
      if (item.status === "IN_PROGRESS") result.inProgress += amount;
      if (item.status === "RESOLVED") result.resolved += amount;
      if (item.priority === "HIGH" || item.priority === "URGENT") result.highPriority += amount;
      return result;
    },
    { all: 0, open: 0, inProgress: 0, resolved: 0, highPriority: 0 },
  );
  const orderBy: Prisma.SupportTicketOrderByWithRelationInput[] = [{ createdAt: "desc" }, { id: "desc" }];
  let total: number;
  let pageIds: string[] | undefined;

  if (filters.category) {
    total = 0;
    pageIds = [];
    let cursor: string | undefined;
    while (true) {
      const batch = await measureDb("support.category_scan.batch", () => prisma.supportTicket.findMany({
        where, select: { id: true, description: true }, orderBy, take: 500,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      }));
      for (const ticket of batch) {
        if (ticketCategory(ticket.description) !== filters.category) continue;
        if (total >= (filters.page - 1) * pageSize && total < filters.page * pageSize) pageIds.push(ticket.id);
        total++;
      }
      if (batch.length < 500) break;
      cursor = batch[batch.length - 1].id;
    }
  } else {
    total = await measureDb("support.filtered_count", () => prisma.supportTicket.count({ where }));
  }

  const tickets = await measureDb("support.page_records", () => prisma.supportTicket.findMany({
    where: pageIds ? { ...where, id: { in: pageIds } } : where,
    select: {
      id: true, ticketNumber: true, subject: true, description: true, priority: true, status: true, createdAt: true,
      institution: { select: { name: true } }, assignedTo: { select: { name: true } },
    },
    orderBy,
    ...(pageIds ? {} : { skip: (filters.page - 1) * pageSize, take: pageSize }),
  }));
  return { tickets, total, pageSize, counts };
}
