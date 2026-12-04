import { NextRequest, NextResponse } from "next/server";
import { resolveAdminContext, handleAdminApiError } from "@/lib/security/admin-auth";
import { PERMISSIONS } from "@/lib/security/rbac";
import { getAuditLogs, getAuditLogsCount, createAuditLog } from "@/lib/services/institution-admin.service";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";
import {
  buildPaginationMeta,
  PaginationValidationError,
  parsePaginationParams,
} from "@/lib/pagination";


export async function GET(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.ADMIN_ALL,
    });
    await requireReadReq(req, institutionId);
    const { page, take } = parsePaginationParams(req.nextUrl.searchParams, {
      defaultTake: 50,
      maxTake: 100,
    });
    const [logs, total] = await Promise.all([
      getAuditLogs(institutionId, take, page),
      getAuditLogsCount(institutionId),
    ]);

    return NextResponse.json({
      success: true,
      data: logs,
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
    const { institutionId, userId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.ADMIN_ALL,
    });
    await requireWriteReq(req, institutionId);
    const body = await req.json();

    const log = await createAuditLog({
      institutionId,
      userId,
      action: body.action || "MANUAL_AUDIT",
      tableName: body.tableName || "institution_admin",
      recordId: body.recordId || "system",
      oldValues: body.oldValues,
      newValues: body.newValues,
    });

    return NextResponse.json({
      success: true,
      data: log,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
