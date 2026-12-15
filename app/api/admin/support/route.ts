import { NextRequest, NextResponse } from "next/server";
import { resolveAdminContext, handleAdminApiError } from "@/lib/security/admin-auth";
import {
  ALLOWED_TICKET_CATEGORIES,
  ALLOWED_TICKET_PRIORITIES,
  createSupportTicket,
  getInstitutionTickets,
  sanitizeSupportAttachmentUrl,
  TicketCategory,
  TicketPriority,
} from "@/lib/services/support-ticket.service";
import db from "@/lib/db";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";
import {
  buildPaginationMeta,
  PaginationValidationError,
  parsePaginationParams,
} from "@/lib/pagination";


export async function GET(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req);
    await requireReadReq(req, institutionId);
    const searchParams = req.nextUrl.searchParams;

    const status = searchParams.get("status") || undefined;
    const category = searchParams.get("category") || undefined;
    const priority = searchParams.get("priority") || undefined;
    const search = searchParams.get("q") || undefined;
    const { page, take: limit } = parsePaginationParams(searchParams, {
      defaultTake: 50,
      maxTake: 100,
      sizeParam: "limit",
    });

    const result = await getInstitutionTickets({
      institutionId,
      status,
      category,
      priority,
      search,
      page,
      limit,
    });

    return NextResponse.json({
      success: true,
      data: result.tickets,
      counts: result.counts,
      total: result.total,
      pagination: buildPaginationMeta(page, limit, result.total),
    });
  } catch (error) {
    if (error instanceof PaginationValidationError) {
      return NextResponse.json({ success: false, error: error.message }, { status: 400 });
    }
    return handleAdminApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { institutionId, userId } = await resolveAdminContext(req);
    await requireWriteReq(req, institutionId);
    const body = await req.json();

    const { subject, category, priority, description, relatedModule, attachmentUrl, attachmentName } = body;

    if (!subject?.trim() || !description?.trim()) {
      return NextResponse.json(
        { success: false, error: "Ticket subject and detailed description are required." },
        { status: 400 }
      );
    }

    const resolvedCategory = (category || "Other") as TicketCategory;
    if (!ALLOWED_TICKET_CATEGORIES.includes(resolvedCategory)) {
      return NextResponse.json(
        { success: false, error: "Invalid support ticket category." },
        { status: 400 }
      );
    }

    const resolvedPriority = (priority || "NORMAL") as TicketPriority;
    if (!ALLOWED_TICKET_PRIORITIES.includes(resolvedPriority)) {
      return NextResponse.json(
        { success: false, error: "Invalid support ticket priority." },
        { status: 400 }
      );
    }

    const rawAttachmentUrl = typeof attachmentUrl === "string" ? attachmentUrl.trim() : "";
    const safeAttachmentUrl = sanitizeSupportAttachmentUrl(rawAttachmentUrl);
    if (rawAttachmentUrl && !safeAttachmentUrl) {
      return NextResponse.json(
        { success: false, error: "Attachment URL must be a valid http(s) or relative URL." },
        { status: 400 }
      );
    }

    // Resolve creator details
    let creatorName = "Institution Administrator";
    let creatorEmail: string | undefined = undefined;

    if (userId) {
      const user = await db.user.findUnique({
        where: { id: userId },
        select: { fullName: true, name: true, email: true },
      });
      if (user) {
        creatorName = user.fullName || user.name || creatorName;
        creatorEmail = user.email || undefined;
      }
    }

    const ticket = await createSupportTicket({
      institutionId,
      creatorUserId: userId || "admin",
      creatorName,
      creatorEmail,
      subject: subject.trim(),
      category: resolvedCategory,
      priority: resolvedPriority,
      description: description.trim(),
      relatedModule: relatedModule?.trim() || undefined,
      attachmentUrl: safeAttachmentUrl,
      attachmentName: attachmentName?.trim() || undefined,
    });

    return NextResponse.json({
      success: true,
      message: "Support ticket raised successfully. Super Admin has been notified.",
      data: ticket,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
