import { NextRequest, NextResponse } from "next/server";
import { resolveSecurityContext } from "@/lib/security/security-api-guard";
import {
  getCampusInOutLogs,
  getCampusInOutLogsCount,
  getVisitorPasses,
  getVisitorPassesCount,
  createVisitorPass,
  checkoutVisitorPass,
} from "@/lib/services/institution-admin.service";
import {
  parsePaginationParams,
  buildPaginationMeta,
  PaginationValidationError,
} from "@/lib/pagination";
import { apiErrorResponse } from "@/lib/api/response";
import { ForbiddenError } from "@/lib/auth/errors";

const SUPERVISOR_ROLE = "SECURITY_SUPERVISOR";

function requireSupervisor(userRole: string): void {
  if (userRole !== SUPERVISOR_ROLE) {
    throw new ForbiddenError("Forbidden: Only Security Supervisor can perform this operation.");
  }
}

export async function GET(req: NextRequest) {
  try {
    const { institutionId } = await resolveSecurityContext(req);
    const tab = req.nextUrl.searchParams.get("tab");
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

    if (tab === "visitors") {
      const [visitors, totalVisitors] = await Promise.all([
        getVisitorPasses(institutionId, take, skip),
        getVisitorPassesCount(institutionId),
      ]);
      return NextResponse.json({
        success: true,
        data: visitors,
        pagination: buildPaginationMeta(page, take, totalVisitors),
      });
    }

    const [logs, totalLogs, visitors, totalVisitors] = await Promise.all([
      getCampusInOutLogs(institutionId, take, skip),
      getCampusInOutLogsCount(institutionId),
      getVisitorPasses(institutionId, take, skip),
      getVisitorPassesCount(institutionId),
    ]);

    return NextResponse.json({
      success: true,
      data: {
        campusLogs: logs,
        campusLogsPagination: buildPaginationMeta(page, take, totalLogs),
        visitors,
        visitorsPagination: buildPaginationMeta(page, take, totalVisitors),
        dataSource: {
          campusLogs: "database",
          visitors: "in-memory (demo data, not persisted)",
        },
      },
    });
  } catch (error) {
    if (error instanceof PaginationValidationError) {
      return NextResponse.json({ success: false, error: error.message }, { status: 400 });
    }
    return apiErrorResponse(error, "Failed to fetch security gate management data.", 500);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { institutionId, userRole } = await resolveSecurityContext(req);
    requireSupervisor(userRole);

    const body = await req.json();

    // Server-side validation
    const visitorName = String(body.visitorName || "").trim();
    const phoneNumber = String(body.phoneNumber || "").trim();
    const purpose = String(body.purpose || "").trim();
    const hostName = String(body.hostName || "").trim();

    if (!visitorName) {
      return NextResponse.json(
        { success: false, error: "visitorName is required." },
        { status: 400 }
      );
    }
    if (!phoneNumber) {
      return NextResponse.json(
        { success: false, error: "phoneNumber is required." },
        { status: 400 }
      );
    }
    if (!purpose) {
      return NextResponse.json(
        { success: false, error: "purpose is required." },
        { status: 400 }
      );
    }
    if (!hostName) {
      return NextResponse.json(
        { success: false, error: "hostName is required." },
        { status: 400 }
      );
    }

    const pass = await createVisitorPass(institutionId, {
      visitorName,
      phoneNumber,
      idProofType: body.idProofType || undefined,
      idProofNumber: body.idProofNumber || undefined,
      organization: body.organization || undefined,
      purpose,
      hostName,
      hostDepartment: body.hostDepartment || undefined,
      gateName: body.gateName || undefined,
      vehicleNumber: body.vehicleNumber || undefined,
      issuedBy: `${userRole} (${institutionId})`,
    });

    return NextResponse.json({
      success: true,
      data: pass,
      message: "Visitor pass issued successfully.",
    });
  } catch (error) {
    if (error instanceof ForbiddenError) {
      return NextResponse.json({ success: false, error: error.message }, { status: 403 });
    }
    if (error instanceof PaginationValidationError) {
      return NextResponse.json({ success: false, error: error.message }, { status: 400 });
    }
    return apiErrorResponse(error, "Failed to issue visitor pass.", 500);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { institutionId, userRole } = await resolveSecurityContext(req);
    requireSupervisor(userRole);

    const body = await req.json();
    const passId = String(body.passId || "").trim();

    if (!passId) {
      return NextResponse.json(
        { success: false, error: "passId is required for check-out." },
        { status: 400 }
      );
    }

    const pass = await checkoutVisitorPass(institutionId, passId, (req as any).user?.userId);

    return NextResponse.json({
      success: true,
      data: pass,
      message: "Visitor checked out successfully.",
    });
  } catch (error) {
    if (error instanceof ForbiddenError) {
      return NextResponse.json({ success: false, error: error.message }, { status: 403 });
    }
    if (error instanceof PaginationValidationError) {
      return NextResponse.json({ success: false, error: error.message }, { status: 400 });
    }
    const msg = error instanceof Error ? error.message : "Visitor pass not found or access denied.";
    return NextResponse.json(
      { success: false, error: msg },
      { status: msg.includes("not found") || msg.includes("already checked out") ? 400 : 500 }
    );
  }
}
