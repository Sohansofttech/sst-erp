import { NextRequest, NextResponse } from "next/server";
import { resolveAdminContext, handleAdminApiError } from "@/lib/security/admin-auth";
import { PERMISSIONS } from "@/lib/security/rbac";
import {
  createMaintenanceTicket,
  updateMaintenanceTicket,
  getMaintenanceTickets,
  getHostelAssignableStaff,
  detectHostelSchemaCapabilities,
} from "@/lib/services/institution-admin.service";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";
import { parsePaginationParams, buildPaginationMeta, PaginationValidationError } from "@/lib/pagination";
import { getScopedWardenUserId } from "@/lib/hostel/warden-scope";

export async function GET(req: NextRequest) {
  try {
    const { institutionId, userId, userRole } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.HOSTEL_READ,
    });
    await requireReadReq(req, institutionId);

    if (req.nextUrl.searchParams.get("resource") === "assignees") {
      const assignees = await getHostelAssignableStaff(institutionId);
      return NextResponse.json({ success: true, data: assignees });
    }

    const schema = await detectHostelSchemaCapabilities();
    if (!schema.hostelMaintenanceTables) {
      return NextResponse.json(
        { success: false, error: "Hostel maintenance data is unavailable because the required database tables are not installed." },
        { status: 503 }
      );
    }

    const { page, take, skip } = parsePaginationParams(req.nextUrl.searchParams, {
      defaultTake: 50,
      maxTake: 100,
    });

    const blockId = req.nextUrl.searchParams.get("blockId") || undefined;
    const roomId = req.nextUrl.searchParams.get("roomId") || undefined;
    const status = req.nextUrl.searchParams.get("status") || undefined;
    const priority = req.nextUrl.searchParams.get("priority") || undefined;
    const category = req.nextUrl.searchParams.get("category") || undefined;
    const reportedById = req.nextUrl.searchParams.get("reportedById") || undefined;
    const assignedToId = req.nextUrl.searchParams.get("assignedToId") || undefined;

    const wardenUserId = getScopedWardenUserId(userRole, userId);
    const { tickets, total } = await getMaintenanceTickets(institutionId, {
      blockId,
      roomId,
      status,
      priority,
      category,
      reportedById,
      assignedToId,
      wardenUserId,
      take,
      skip,
    });

    return NextResponse.json({
      success: true,
      data: tickets,
      pagination: buildPaginationMeta(page, take, total),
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
    const { institutionId, userId, userRole } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.HOSTEL_WRITE,
    });
    if (!userId) {
      return NextResponse.json(
        { success: false, error: "Authenticated user identity is required." },
        { status: 401 }
      );
    }
    await requireWriteReq(req, institutionId);
    const body = await req.json();

    const { blockId, roomId, bedId, title, description, category, priority } = body;

    if (!title?.trim() || !description?.trim() || !category) {
      return NextResponse.json(
        { success: false, error: "Title, description, and category are required." },
        { status: 400 }
      );
    }

    if (!["PLUMBING", "ELECTRICAL", "CARPENTRY", "CLEANING", "HVAC", "OTHER"].includes(category)) {
      return NextResponse.json(
        { success: false, error: "Invalid category. Must be PLUMBING, ELECTRICAL, CARPENTRY, CLEANING, HVAC, or OTHER." },
        { status: 400 }
      );
    }

    const wardenUserId = getScopedWardenUserId(userRole, userId);
    const ticket = await createMaintenanceTicket(institutionId, {
      blockId: blockId || undefined,
      roomId: roomId || undefined,
      bedId: bedId || undefined,
      reportedById: userId,
      title: title.trim(),
      description: description.trim(),
      category: category as any,
      priority: (priority as any) || "MEDIUM",
      wardenUserId,
    });

    return NextResponse.json({
      success: true,
      message: "Maintenance ticket created successfully.",
      data: ticket,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { institutionId, userId, userRole } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.HOSTEL_WRITE,
    });
    if (!userId) {
      return NextResponse.json(
        { success: false, error: "Authenticated user identity is required." },
        { status: 401 }
      );
    }
    await requireWriteReq(req, institutionId);
    const body = await req.json();

    const { ticketId, status, assignedToId, priority, estimatedCost, actualCost } = body;

    if (!ticketId) {
      return NextResponse.json(
        { success: false, error: "Ticket ID is required." },
        { status: 400 }
      );
    }

    if (status && !["OPEN", "ASSIGNED", "IN_PROGRESS", "RESOLVED", "CLOSED"].includes(status)) {
      return NextResponse.json(
        { success: false, error: "Invalid status." },
        { status: 400 }
      );
    }

    if (priority && !["LOW", "MEDIUM", "HIGH", "URGENT"].includes(priority)) {
      return NextResponse.json(
        { success: false, error: "Invalid priority." },
        { status: 400 }
      );
    }

    const wardenUserId = getScopedWardenUserId(userRole, userId);
    const updated = await updateMaintenanceTicket(institutionId, ticketId, {
      status: status as any,
      assignedToId: assignedToId || undefined,
      priority: priority as any,
      estimatedCost: estimatedCost !== undefined ? Number(estimatedCost) : undefined,
      actualCost: actualCost !== undefined ? Number(actualCost) : undefined,
      actorUserId: userId,
      wardenUserId,
    });

    return NextResponse.json({
      success: true,
      message: "Maintenance ticket updated successfully.",
      data: updated,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
