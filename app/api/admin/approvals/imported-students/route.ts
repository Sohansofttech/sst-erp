import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ForbiddenError } from "@/lib/auth/session";
import {
  resolveAdminContext,
  requireActiveSubscription,
  handleAdminApiError,
} from "@/lib/security/admin-auth";
import { PERMISSIONS } from "@/lib/security/rbac";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";
import {
  adjudicateImportedStudentRecords,
  dispatchEmailOutboxJobs,
  listImportedStudentApprovals,
} from "@/lib/services/student-import-approval.service";

const FULL_APPROVER_ROLES = new Set(["ADMIN", "INSTITUTION_ADMIN", "SUPER_ADMIN"]);

const actionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("APPROVE"),
    recordIds: z.array(z.string().uuid()).min(1).max(200),
  }),
  z.object({
    action: z.literal("REJECT"),
    recordIds: z.array(z.string().uuid()).min(1).max(200),
    rejectionReason: z.string().trim().min(1).max(500),
  }),
  z.object({
    action: z.literal("RETRY_EMAILS"),
    outboxJobIds: z.array(z.string().uuid()).min(1).max(100).optional(),
  }),
  z.object({
    action: z.literal("APPROVE_JOB"),
    importJobId: z.string().uuid(),
  }),
]);

function assertFullApproverRole(userRole: string) {
  if (!FULL_APPROVER_ROLES.has(userRole.toUpperCase())) {
    throw new ForbiddenError("Only Institution Administrators can review or approve imported student accounts.");
  }
}

export async function GET(req: NextRequest) {
  try {
    const context = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.ADMIN_ALL,
    });
    assertFullApproverRole(context.userRole);
    await requireReadReq(req, context.institutionId);

    const status = req.nextUrl.searchParams.get("status") || undefined;
    const importJobId = req.nextUrl.searchParams.get("importJobId") || undefined;
    const operation = req.nextUrl.searchParams.get("operation") || undefined;
    const search = req.nextUrl.searchParams.get("q") || undefined;

    const data = await listImportedStudentApprovals(context.institutionId, {
      status,
      importJobId,
      operation,
      search,
    });

    return NextResponse.json({ success: true, data });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const context = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.ADMIN_ALL,
    });
    assertFullApproverRole(context.userRole);
    await requireWriteReq(req, context.institutionId);
    if (!context.userId) {
      return NextResponse.json(
        { success: false, error: "Authenticated administrator user ID is required." },
        { status: 401 },
      );
    }

    const body = await req.json();
    const parsed = actionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || "Invalid approval request payload." },
        { status: 400 },
      );
    }

    if (parsed.data.action === "RETRY_EMAILS") {
      const dispatch = await dispatchEmailOutboxJobs({
        institutionId: context.institutionId,
        outboxJobIds: parsed.data.outboxJobIds,
      });
      return NextResponse.json({ success: true, data: dispatch });
    }

    if (parsed.data.action === "APPROVE_JOB") {
      const records = await listImportedStudentApprovals(context.institutionId, {
        importJobId: parsed.data.importJobId,
        status: "PENDING_APPROVAL",
        take: 250,
      });
      const recordIds = records.records.map((record) => record.id);
      if (recordIds.length === 0) {
        return NextResponse.json({
          success: true,
          data: {
            approvedCount: 0,
            skippedCount: 0,
            failedCount: 0,
            rejectedCount: 0,
            results: [],
            alreadyProcessed: true,
          },
        });
      }
      const result = await adjudicateImportedStudentRecords({
        institutionId: context.institutionId,
        recordIds,
        decision: "APPROVE",
        actorUserId: context.userId,
      });
      return NextResponse.json({ success: true, data: result });
    }

    const result = await adjudicateImportedStudentRecords({
      institutionId: context.institutionId,
      recordIds: parsed.data.recordIds,
      decision: parsed.data.action,
      actorUserId: context.userId,
      rejectionReason: parsed.data.action === "REJECT" ? parsed.data.rejectionReason : undefined,
    });

    return NextResponse.json({ success: true, data: result });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
