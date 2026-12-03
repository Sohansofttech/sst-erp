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
} from "@/lib/services/institution-admin.service";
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
    const { institutionId } = await resolveAdminContext(req);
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

    const pass = await createVisitorPass(institutionId, body);
    return NextResponse.json({ success: true, data: pass });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req);
    await requireWriteReq(req, institutionId);
    const { passId } = await req.json();

    if (!passId) {
      return NextResponse.json(
        { success: false, error: "passId is required for check-out." },
        { status: 400 }
      );
    }

    const pass = await checkoutVisitorPass(institutionId, passId);
    return NextResponse.json({ success: true, data: pass, message: "Visitor checked out successfully." });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
