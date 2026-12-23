import { NextRequest, NextResponse } from "next/server";
import {
  handleAdminApiError,
  requireActiveSubscription,
  resolveAdminContext,
} from "@/lib/security/admin-auth";
import { resolveDivisionContext } from "@/lib/security/division-context";
import { PERMISSIONS } from "@/lib/security/rbac";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";
import {
  createAdmissionFollowUpWithNotification,
  getAdmissionFollowUpOverview,
  syncDueAdmissionFollowUpReminders,
  updateAdmissionFollowUpWithNotification,
} from "@/lib/services/admission-followups.service";

async function resolveOptionalDivisionId(req: NextRequest): Promise<string | undefined> {
  try {
    const divCtx = await resolveDivisionContext(req, undefined, {
      allowUnscoped: true,
      allowInstitutionWideDepartmental: true,
    });
    return divCtx?.activeDivisionId || undefined;
  } catch {
    return undefined;
  }
}

export async function GET(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.ADMISSIONS_READ,
    });
    await requireReadReq(req, institutionId);
    const headerDivisionId = await resolveOptionalDivisionId(req);
    const queryDivisionId = req.nextUrl.searchParams.get("divisionId")?.trim() || undefined;
    if (queryDivisionId && headerDivisionId && queryDivisionId !== headerDivisionId) {
      return NextResponse.json(
        { success: false, error: "Active division context mismatch." },
        { status: 403 }
      );
    }

    const applicationId = req.nextUrl.searchParams.get("applicationId")?.trim() || undefined;
    const todayDate = req.nextUrl.searchParams.get("todayDate")?.trim() || undefined;

    const overview = await getAdmissionFollowUpOverview({
      institutionId,
      divisionId: queryDivisionId || headerDivisionId,
      applicationId,
      todayDate,
    });

    return NextResponse.json({
      success: true,
      data: overview,
    });
  } catch (err: any) {
    return handleAdminApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { institutionId, userId } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.ADMISSIONS_WRITE,
    });
    await requireWriteReq(req, institutionId);
    const headerDivisionId = await resolveOptionalDivisionId(req);
    const body = await req.json();

    const bodyDivisionId = typeof body?.divisionId === "string" && body.divisionId.trim()
      ? body.divisionId.trim()
      : undefined;
    if (bodyDivisionId && headerDivisionId && bodyDivisionId !== headerDivisionId) {
      return NextResponse.json(
        { success: false, error: "Active division context mismatch." },
        { status: 403 }
      );
    }
    const effectiveDivisionId = bodyDivisionId || headerDivisionId;

    const action = String(body?.action || "").trim().toUpperCase();
    if (action === "TRIGGER_REMINDERS") {
      const result = await syncDueAdmissionFollowUpReminders({
        institutionId,
        divisionId: effectiveDivisionId,
        actorUserId: userId || "admin",
        todayDate: typeof body.todayDate === "string" ? body.todayDate : undefined,
      });
      return NextResponse.json({
        success: true,
        message:
          result.sentCount > 0
            ? `Sent ${result.sentCount} follow-up reminder notification(s) (${result.overdueCount} overdue, ${result.dueTodayCount} due today).`
            : result.skippedDuplicatesCount > 0
              ? `All ${result.skippedDuplicatesCount} due/overdue reminder(s) were already notified today (duplicates prevented).`
              : "No due today or overdue follow-ups require notification right now.",
        data: result,
      });
    }

    const applicationId = String(body.applicationId || "").trim();
    if (!applicationId || !body.followUpDate || !String(body.notes || "").trim()) {
      return NextResponse.json(
        { success: false, error: "Application ID, follow-up date, and notes are required." },
        { status: 400 }
      );
    }

    const created = await createAdmissionFollowUpWithNotification({
      institutionId,
      applicationId,
      followUpDate: body.followUpDate,
      nextFollowUpDate: body.nextFollowUpDate || null,
      channel: body.channel || "PHONE",
      notes: body.notes,
      status: body.status || "PENDING",
      actorUserId: userId || "admin",
      activeDivisionId: effectiveDivisionId,
      todayDate: typeof body.todayDate === "string" ? body.todayDate : undefined,
    });

    return NextResponse.json(
      {
        success: true,
        message: "Follow-up scheduled and notification queued for admissions staff.",
        data: created,
      },
      { status: 201 }
    );
  } catch (err: any) {
    return handleAdminApiError(err);
  }
}

async function handleUpdate(req: NextRequest) {
  try {
    const { institutionId, userId } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.ADMISSIONS_WRITE,
    });
    await requireWriteReq(req, institutionId);
    const headerDivisionId = await resolveOptionalDivisionId(req);
    const body = await req.json();

    const followUpId = String(body.followUpId || body.id || "").trim();
    if (!followUpId) {
      return NextResponse.json(
        { success: false, error: "followUpId is required." },
        { status: 400 }
      );
    }

    const updated = await updateAdmissionFollowUpWithNotification({
      institutionId,
      followUpId,
      status: body.status || body.followUpStatus,
      followUpDate: body.followUpDate,
      nextFollowUpDate: body.nextFollowUpDate,
      outcomeNotes: body.outcomeNotes,
      notes: body.notes,
      channel: body.channel,
      actorUserId: userId || "admin",
      activeDivisionId: headerDivisionId,
      todayDate: typeof body.todayDate === "string" ? body.todayDate : undefined,
    });

    return NextResponse.json({
      success: true,
      message: updated.nextScheduledFollowUp
        ? `Follow-up completed and next follow-up scheduled for ${updated.nextScheduledFollowUp.followUpDate}.`
        : `Follow-up updated (${updated.status}).`,
      data: updated,
    });
  } catch (err: any) {
    return handleAdminApiError(err);
  }
}

export async function PUT(req: NextRequest) {
  return handleUpdate(req);
}

export async function PATCH(req: NextRequest) {
  return handleUpdate(req);
}
