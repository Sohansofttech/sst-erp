import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { getSupportDashboard, supportKpiHref, ticketCategory } from "../lib/super-admin/support";
import { serializeTicketDescription } from "../lib/services/support-ticket.service";

test("Support Management KPIs use a responsive five-card grid and keep table scrolling", () => {
  const css = readFileSync(resolve(process.cwd(), "app/super-admin/super-admin.css"), "utf8");
  const page = readFileSync(resolve(process.cwd(), "app/super-admin/(protected)/support/page.tsx"), "utf8");
  assert.match(page, /className="sa-stats sa-support-kpi-grid"/);
  assert.match(css, /\.sa-support-kpi-grid \{ grid-template-columns:repeat\(5,minmax\(0,1fr\)\); gap:18px/);
  assert.match(css, /@media\(max-width:1200px\) \{ \.sa-support-kpi-grid \{ grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
  assert.match(css, /@media\(max-width:760px\) \{ \.sa-support-kpi-grid \{ grid-template-columns:repeat\(2,minmax\(0,1fr\)/);
  assert.match(css, /@media\(max-width:420px\) \{ \.sa-support-kpi-grid \{ grid-template-columns:minmax\(0,1fr\)/);
  assert.match(css, /\.sa-table-wrap \{[^}]*\bwidth:100%;[^}]*\boverflow-x:auto;/);
});

test("support dashboard filters categories before pagination and keeps global counts", async () => {
  const previousClients = globalThis.rolePrismaClients;
  const previousFingerprints = globalThis.roleDbConfigFingerprints;
  const previousUrl = process.env.SUPER_ADMIN_DATABASE_URL;
  const mockUrl = "postgresql://localhost/test";
  const tickets = Array.from({ length: 550 }, (_, index) => ({
    id: `ticket-${index}`,
    ticketNumber: `TKT-${index}`,
    subject: `Subject ${index}`,
    description: index === 549 ? "Legacy request" : serializeTicketDescription("Request", { category: index % 2 ? "Timetable" : "Attendance" }),
    status: index % 2 ? "OPEN" : "RESOLVED",
    priority: index % 2 ? "URGENT" : "NORMAL",
    institution: { name: index % 2 ? "North College" : "South College" },
    assignedTo: null,
    createdAt: new Date(2026, 0, 1),
  }));
  type Where = {
    status?: string;
    priority?: string | { in: string[] };
    id?: { in: string[] };
    OR?: unknown;
  };
  type FindArgs = { where: Where; take?: number; skip?: number; cursor?: { id: string }; select: { description?: boolean; ticketNumber?: boolean } };
  const matches = (ticket: typeof tickets[number], where?: Where) => {
    if (!where) return true;
    if (where.status && ticket.status !== where.status) return false;
    if (typeof where.priority === "string" && ticket.priority !== where.priority) return false;
    if (typeof where.priority === "object" && !where.priority.in.includes(ticket.priority)) return false;
    if (where.id && !where.id.in.includes(ticket.id)) return false;
    return true;
  };
  let listWhere: Where | undefined;
  let batches = 0;
  let globalCountQueries = 0;
  let fail = false;
  const client = {
    supportTicket: {
      groupBy: async () => {
        if (fail) throw new Error("database unavailable");
        globalCountQueries++;
        const counts = new Map<string, { status: string; priority: string; amount: number }>();
        for (const ticket of tickets) {
          const key = `${ticket.status}:${ticket.priority}`;
          const group = counts.get(key) ?? { status: ticket.status, priority: ticket.priority, amount: 0 };
          group.amount++;
          counts.set(key, group);
        }
        return [...counts.values()].map(({ status, priority, amount }) => ({
          status,
          priority,
          _count: { _all: amount },
        }));
      },
      count: async (args?: { where: Where }) => {
        if (fail) throw new Error("database unavailable");
        return tickets.filter((ticket) => matches(ticket, args?.where)).length;
      },
      findMany: async (args: FindArgs) => {
        listWhere = args.where;
        const filtered = tickets.filter((ticket) => matches(ticket, args.where));
        if (!args.select.ticketNumber) {
          batches++;
          const start = args.cursor ? filtered.findIndex((ticket) => ticket.id === args.cursor?.id) + 1 : 0;
          return filtered.slice(start, start + (args.take ?? 500));
        }
        return filtered.slice(args.skip ?? 0, (args.skip ?? 0) + (args.take ?? filtered.length));
      },
    },
  };
  Object.defineProperty(globalThis, "rolePrismaClients", { configurable: true, writable: true, value: { SUPER_ADMIN: client } });
  Object.defineProperty(globalThis, "roleDbConfigFingerprints", {
    configurable: true,
    writable: true,
    value: { SUPER_ADMIN: createHash("sha256").update(mockUrl).digest("hex") },
  });
  process.env.SUPER_ADMIN_DATABASE_URL = mockUrl;
  try {
    const result = await getSupportDashboard({ search: "", category: "Timetable", page: 2 });
    assert.equal(result.total, 274);
    assert.equal(result.tickets.length, 20);
    assert.equal(result.tickets[0].id, "ticket-41");
    assert.ok(result.tickets.every((ticket) => ticketCategory(ticket.description) === "Timetable"));
    assert.equal(globalCountQueries, 1, "global support KPIs must use one grouped query");
    assert.equal(batches, 2, "category filtering must cover all batches, not only the first page");
    assert.deepEqual(result.counts, { all: 550, open: 275, inProgress: 0, resolved: 275, highPriority: 275 });
    const legacy = await getSupportDashboard({ search: "", category: "Other", page: 1 });
    assert.equal(legacy.total, 1);
    assert.equal(legacy.tickets[0].id, "ticket-549");
    const empty = await getSupportDashboard({ search: "", category: "Timetable", page: 100 });
    assert.equal(empty.total, 274);
    assert.equal(empty.tickets.length, 0);
    await getSupportDashboard({ search: "North", status: "OPEN", priority: "URGENT", page: 1 });
    assert.deepEqual(listWhere, {
      status: "OPEN", priority: "URGENT",
      OR: [
        { ticketNumber: { contains: "North", mode: "insensitive" } },
        { subject: { contains: "North", mode: "insensitive" } },
        { institution: { name: { contains: "North", mode: "insensitive" } } },
      ],
    });
    const highPriority = await getSupportDashboard({ search: "", status: "OPEN", priority: "HIGH_PRIORITY", page: 1 });
    assert.equal(highPriority.total, 275);
    assert.deepEqual(listWhere, {
      status: "OPEN",
      priority: { in: ["HIGH", "URGENT"] },
    });
    const activeFilters = { search: "North College", status: "OPEN" as const, priority: "NORMAL" as const, category: "Timetable", page: 3 };
    assert.equal(
      supportKpiHref(activeFilters, "high-priority"),
      "/super-admin/support?q=North+College&category=Timetable&status=OPEN&priority=HIGH_PRIORITY",
    );
    assert.equal(
      supportKpiHref(activeFilters, "all"),
      "/super-admin/support?q=North+College&category=Timetable",
    );
    assert.equal(
      supportKpiHref(activeFilters, "resolved"),
      "/super-admin/support?q=North+College&category=Timetable&status=RESOLVED&priority=NORMAL",
    );
    fail = true;
    await assert.rejects(getSupportDashboard({ search: "", page: 1 }), /database unavailable/);
  } finally {
    globalThis.rolePrismaClients = previousClients;
    globalThis.roleDbConfigFingerprints = previousFingerprints;
    if (previousUrl === undefined) delete process.env.SUPER_ADMIN_DATABASE_URL;
    else process.env.SUPER_ADMIN_DATABASE_URL = previousUrl;
  }
});
