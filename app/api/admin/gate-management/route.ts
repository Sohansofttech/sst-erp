import { NextRequest, NextResponse } from "next/server";
import { resolveAdminContext, handleAdminApiError } from "@/lib/security/admin-auth";
import {
  getCampusInOutLogs,
  getCampusInOutLogsCount,
  createCampusInOutLog,
  getVisitorPasses,
  getVisitorPassesCount,
  createVisitorPass,
  checkoutVisitorPass,
  createSecurityStaff,
  getSecurityStaff,
  updateSecurityStaffRole,
  revokeSecurityStaff,
} from "@/lib/services/institution-admin.service";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";
import {
  buildPaginationMeta,
  PaginationValidationError,
  parsePaginationParams,
} from "@/lib/pagination";


export async function GET(req: NextRequest) {
  try {
    const { institutionId, userId } = await resolveAdminContext(req);
    await requireReadReq(req, institutionId);
    const tab = req.nextUrl.searchParams.get("tab") || "visitors";
    const { page, take, skip } = parsePaginationParams(req.nextUrl.searchParams, {
      defaultTake: 50,
      maxTake: 100,
    });

    if (tab === "campus_logs") {
      const [logs, total] = await Promise.all([
        getCampusInOutLogs(institutionId, take, skip),
        getCampusInOutLogsCount(institutionId),
      ]);
      return NextResponse.json({
        success: true,
        data: logs,
        pagination: buildPaginationMeta(page, take, total),
      });
    }

    if (tab === "security_staff") {
      const staff = await getSecurityStaff(institutionId);
      return NextResponse.json({
        success: true,
        data: staff,
      });
    }

    const [visitors, totalVisitors] = await Promise.all([
      getVisitorPasses(institutionId, take, skip),
      getVisitorPassesCount(institutionId),
    ]);
    return NextResponse.json({
      success: true,
      data: visitors,
      pagination: buildPaginationMeta(page, take, totalVisitors),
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

    if (body.type === "CAMPUS_STUDENT_LOG") {
      if (!body.studentId || !body.logType) {
        return NextResponse.json(
          { success: false, error: "studentId and logType (ENTRY/EXIT) are required." },
          { status: 400 }
        );
      }
      const log = await createCampusInOutLog(institutionId, body);
      return NextResponse.json({ success: true, data: log });
    }

    if (body.type === "SECURITY_STAFF_CREATE") {
      const { fullName, email, role, phone } = body;

      if (!fullName || !email || !role) {
        return NextResponse.json(
          { success: false, error: "fullName, email, and role are required." },
          { status: 400 }
        );
      }

      if (!["SECURITY_SUPERVISOR", "SECURITY_GUARD"].includes(role)) {
        return NextResponse.json(
          { success: false, error: "Invalid security role. Must be SECURITY_SUPERVISOR or SECURITY_GUARD." },
          { status: 400 }
        );
      }

      const result = await createSecurityStaff(institutionId, {
        fullName,
        email,
        role,
        phone,
        actorUserId: userId,
      });

      return NextResponse.json({
        success: true,
        message: "Security staff account provisioned successfully.",
        data: result,
      });
    }

    // Default: Visitor Pass Creation
    if (!body.visitorName || !body.phoneNumber || !body.purpose || !body.hostName) {
      return NextResponse.json(
        {
          success: false,
          error: "visitorName, phoneNumber, purpose and hostName are required.",
        },
        { status: 400 }
      );
    }

    const pass = await createVisitorPass(institutionId, { ...body, issuedByUserId: userId });
    return NextResponse.json({ success: true, data: pass });
  } catch (error: any) {
    if (error?.statusCode === 409) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: 409 }
      );
    }
    return handleAdminApiError(error);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { institutionId, userId } = await resolveAdminContext(req);
    await requireWriteReq(req, institutionId);
    const body = await req.json();

    if (body.type === "SECURITY_STAFF_UPDATE_ROLE") {
      const { userId, role } = body;

      if (!userId || !role) {
        return NextResponse.json(
          { success: false, error: "userId and role are required." },
          { status: 400 }
        );
      }

      if (!["SECURITY_SUPERVISOR", "SECURITY_GUARD"].includes(role)) {
        return NextResponse.json(
          { success: false, error: "Invalid security role. Must be SECURITY_SUPERVISOR or SECURITY_GUARD." },
          { status: 400 }
        );
      }

      const updated = await updateSecurityStaffRole(institutionId, {
        userId,
        newRole: role,
        actorUserId: (req as any).user?.userId,
      });

      return NextResponse.json({
        success: true,
        message: "Security staff role updated successfully.",
        data: updated,
      });
    }

    if (body.type === "SECURITY_STAFF_REVOKE") {
      const { userId } = body;

      if (!userId) {
        return NextResponse.json(
          { success: false, error: "userId is required." },
          { status: 400 }
        );
      }

      const result = await revokeSecurityStaff(institutionId, {
        userId,
        actorUserId: (req as any).user?.userId,
      });

      return NextResponse.json({
        success: true,
        message: result.message,
      });
    }

    // Default: Visitor Pass Check-out
    const { passId } = body;

    if (!passId) {
      return NextResponse.json(
        { success: false, error: "passId is required for check-out." },
        { status: 400 }
      );
    }

    const pass = await checkoutVisitorPass(institutionId, passId, userId);
    return NextResponse.json({ success: true, data: pass, message: "Visitor checked out successfully." });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { institutionId, userId } = await resolveAdminContext(req);
    await requireWriteReq(req, institutionId);
    const body = await req.json();

    if (body.type === "SECURITY_STAFF_REVOKE") {
      const { userId } = body;

      if (!userId) {
        return NextResponse.json(
          { success: false, error: "userId is required." },
          { status: 400 }
        );
      }

      const result = await revokeSecurityStaff(institutionId, {
        userId,
        actorUserId: (req as any).user?.userId,
      });

      return NextResponse.json({
        success: true,
        message: result.message,
      });
    }

    return NextResponse.json(
      { success: false, error: "Invalid operation." },
      { status: 400 }
    );
  } catch (error) {
    return handleAdminApiError(error);
  }
}
