import assert from "node:assert/strict";
import { test } from "node:test";

test("institution ticket details enforce tenant scope and exclude internal notes", async () => {
  const previous = globalThis.prisma;
  const calls: unknown[] = [];
  const notes = [
    { id: "public", ticketId: "ticket-a", authorId: null, author: null, body: "Public reply", isInternal: false, createdAt: new Date() },
    { id: "private", ticketId: "ticket-a", authorId: null, author: null, body: "Internal note", isInternal: true, createdAt: new Date() },
  ];
  const client = {
    supportTicket: {
      findFirst: async (args: { where: { id: string; institutionId: string }; include: { notes: { where: { isInternal: boolean } } } }) => {
        calls.push(args);
        if (args.where.id !== "ticket-a" || args.where.institutionId !== "institution-a") return null;
        return {
          id: "ticket-a", ticketNumber: "TKT-1", institutionId: "institution-a", subject: "Help",
          description: "Legacy ticket", priority: "NORMAL", status: "OPEN", createdAt: new Date(),
          updatedAt: new Date(), institution: { name: "Institution A", slug: "a" }, assignedTo: null,
          notes: notes.filter((note) => note.isInternal === args.include.notes.where.isInternal),
        };
      },
    },
  };
  Object.defineProperty(globalThis, "prisma", { configurable: true, writable: true, value: client });
  try {
    const { getInstitutionTicketDetails } = await import("../lib/services/support-ticket.service");
    const result = await getInstitutionTicketDetails({ institutionId: "institution-a", ticketId: "ticket-a" });
    assert.deepEqual(result.messages.map((message) => message.id), ["public"]);
    assert.deepEqual((calls[0] as { where: unknown }).where, { id: "ticket-a", institutionId: "institution-a" });
    assert.deepEqual((calls[0] as { include: { notes: { where: unknown } } }).include.notes.where, { isInternal: false });
    await assert.rejects(getInstitutionTicketDetails({ institutionId: "institution-b", ticketId: "ticket-a" }), /not found or access denied/);
  } finally {
    globalThis.prisma = previous;
  }
});
