import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { requireSuperAdmin } from "@/lib/super-admin/require-super-admin";
import { prisma } from "@/lib/super-admin/prisma";
import { parseTicketDescription } from "@/lib/services/support-ticket.service";
import { supportPriorities, supportPriorityLabel, supportStatuses, supportStatusLabel, ticketCategory } from "@/lib/super-admin/support";
import { SupportUpdateForm } from "../support-update-form";
import { scheduleSuperAdminPageTiming, startSuperAdminTimer } from "@/lib/super-admin/performance";

export const instant = false;

function safeAttachment(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : undefined;
  } catch {
    return undefined;
  }
}

function messageContent(body: string) {
  const content = body.replace(/^\[(?:Ticket Opened by|Institution Reply from) [^\]]+\]\n/, "");
  const attachment = content.match(/\n\n\[Attachment: ([^\]]+)\]\(([^)]+)\)$/);
  const url = attachment ? safeAttachment(attachment[2]) : undefined;
  return { text: url && attachment ? content.slice(0, attachment.index) : content, url, name: attachment?.[1] };
}

export default async function SupportTicketPage({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  scheduleSuperAdminPageTiming(randomUUID(), "support_detail", startSuperAdminTimer());
  await requireSuperAdmin();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();

  const [ticket, assignees] = await Promise.all([
    prisma.supportTicket.findUnique({
      where: { id },
      include: {
        institution: { select: { name: true, slug: true, email: true, phone: true } },
        assignedTo: { select: { name: true } },
        notes: { orderBy: { createdAt: "asc" }, include: { author: { select: { name: true } } } },
      },
    }),
    prisma.platformUser.findMany({
      where: { platformRole: "SUPER_ADMIN", status: "ACTIVE" },
      select: { id: true, name: true, email: true },
      orderBy: { name: "asc" },
    }),
  ]);
  if (!ticket) notFound();
  const { description, metadata } = parseTicketDescription(ticket.description);
  const attachment = safeAttachment(metadata?.attachmentUrl);
  const creatorName = typeof metadata?.creatorName === "string" ? metadata.creatorName : undefined;
  const creatorEmail = typeof metadata?.creatorEmail === "string" ? metadata.creatorEmail : undefined;
  const attachmentName = typeof metadata?.attachmentName === "string" ? metadata.attachmentName : "View attachment";

  return <div className="sa-module-page">
    <div><Link href="/super-admin/support" className="sa-small-link">← Back to Support Management</Link></div>
    <div className="sa-page-intro"><div><h2>{ticket.subject}</h2><p>{ticket.ticketNumber} · {ticket.institution.name}</p></div></div>
    <div className="sa-support-details">
      <div className="sa-support-main">
        <section className="sa-card sa-module-panel">
          <h3>Ticket details</h3>
          <div className="sa-support-meta">
            <div><span>Status</span><strong className="sa-support-badge">{supportStatusLabel(ticket.status)}</strong></div>
            <div><span>Priority</span><strong className={`sa-support-badge ${ticket.priority === "HIGH" || ticket.priority === "URGENT" ? "sa-support-badge-alert" : ""}`}>{supportPriorityLabel(ticket.priority)}</strong></div>
            <div><span>Category</span><strong>{ticketCategory(ticket.description)}</strong></div>
            <div><span>Created</span><strong>{ticket.createdAt.toLocaleString("en-IN")}</strong></div>
          </div>
          <div className="sa-detail-row"><span>Description</span><div className="sa-support-prewrap">{description}</div></div>
          {attachment && <div className="sa-detail-row"><span>Attachment</span><a className="sa-small-link" href={attachment} target="_blank" rel="noopener noreferrer">{attachmentName}</a></div>}
          {metadata?.attachmentUrl && !attachment && <div className="sa-detail-row"><span>Attachment</span><div>Attachment link is invalid or unsupported.</div></div>}
        </section>
        <section className="sa-card sa-module-panel">
          <h3>Conversation</h3>
          {ticket.notes.length === 0 ? <p className="sa-muted-copy">No messages yet.</p> : <div className="sa-support-messages">{ticket.notes.map((note) => {
            const content = messageContent(note.body);
            const institutionAuthor = note.body.match(/^\[(?:Ticket Opened by|Institution Reply from) ([^\]]+)\]/)?.[1];
            return <article className="sa-support-message" key={note.id}>
              <div className="sa-support-message-header"><strong>{note.author?.name ?? institutionAuthor ?? "Institution administrator"}</strong><span>{note.isInternal ? "Internal note" : "Message"} · {note.createdAt.toLocaleString("en-IN")}</span></div>
              <div className="sa-support-prewrap">{content.text}</div>
              {content.url && <a className="sa-small-link" href={content.url} target="_blank" rel="noopener noreferrer">{content.name || "View attachment"}</a>}
            </article>;
          })}</div>}
        </section>
        <section className="sa-card sa-module-panel"><h3>Update ticket</h3>
          <SupportUpdateForm id={ticket.id} status={ticket.status} priority={ticket.priority} assignedToId={ticket.assignedToId} currentAssigneeName={ticket.assignedTo?.name} assignees={assignees}
            statuses={supportStatuses.map((value) => ({ value, label: supportStatusLabel(value) }))}
            priorities={supportPriorities.map((value) => ({ value, label: supportPriorityLabel(value) }))} />
        </section>
      </div>
      <aside className="sa-card sa-module-panel sa-support-aside"><h3>Institution information</h3>
        <div className="sa-detail-row"><span>Institution</span><strong>{ticket.institution.name}</strong></div>
        <div className="sa-detail-row"><span>Institution ID</span><strong>{ticket.institutionId}</strong></div>
        <div className="sa-detail-row"><span>Contact</span><strong>{creatorName || "Institution administrator"}</strong>{creatorEmail && <div>{creatorEmail}</div>}</div>
        {ticket.institution.email && <div className="sa-detail-row"><span>Institution email</span><strong>{ticket.institution.email}</strong></div>}
        {ticket.institution.phone && <div className="sa-detail-row"><span>Institution phone</span><strong>{ticket.institution.phone}</strong></div>}
        <div className="sa-detail-row"><span>Assigned to</span><strong>{ticket.assignedTo?.name ?? "Unassigned"}</strong></div>
      </aside>
    </div>
  </div>;
}
