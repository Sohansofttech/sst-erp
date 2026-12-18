import { NextRequest, NextResponse } from "next/server";
import { resolveAdminContext, handleAdminApiError } from "@/lib/security/admin-auth";
import {
  getNotifications,
  broadcastNotification,
  updateNotification,
  deleteNotification,
} from "@/lib/services/institution-admin.service";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";
import { isSchoolInstitution } from "@/lib/institution-type-config";
import { isSchoolInstitutionId } from "@/lib/security/school-gate";
import { isSchoolOnlyRole } from "@/lib/security/rbac";
import db from "@/lib/db";

const ALLOWED_CATEGORIES = [
  "ANNOUNCEMENT",
  "GENERAL",
  "ACADEMIC",
  "EXAM",
  "EXAMINATION",
  "FEE",
  "FEE_REMINDER",
  "FINANCE",
  "PLACEMENT",
  "ADMINISTRATIVE",
  "EMERGENCY",
  "ALERT",
  "EVENT",
  "HOLIDAY",
] as const;

const ALLOWED_TARGET_ROLES = [
  "ALL",
  "STUDENT",
  "TEACHER",
  "PARENT",
  "STAFF",
  "HOD",
  "PRINCIPAL",
  "VICE_PRINCIPAL",
  "LIBRARIAN",
  "INVENTORY_STAFF",
  "ACCOUNTANT",
  "HOSTEL_WARDEN",
  "TRANSPORT_MANAGER",
  "ADMIN",
  "INSTITUTION_ADMIN",
] as const;

export async function GET(req: NextRequest) {
  try {
    const { institutionId, institutionType } = await resolveAdminContext(req);
    await requireReadReq(req, institutionId);
    const isSchool =
      institutionType !== undefined
        ? isSchoolInstitution(institutionType)
        : await isSchoolInstitutionId(institutionId);
    const includeLogs = isSchool && req.nextUrl.searchParams.get("includeLogs") === "true";

    const [notifications, deliveryLogs] = await Promise.all([
      getNotifications(institutionId),
      includeLogs
        ? db.notificationDeliveryLog.findMany({
            where: { institutionId },
            include: {
              student: {
                select: { id: true, fullName: true, admissionNumber: true },
              },
            },
            orderBy: { createdAt: "desc" },
            take: 150,
          })
        : Promise.resolve(undefined),
    ]);

    return NextResponse.json({
      success: true,
      data: notifications,
      ...(includeLogs ? { deliveryLogs } : {}),
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { institutionId, institutionType } = await resolveAdminContext(req);
    await requireWriteReq(req, institutionId);
    const isSchool =
      institutionType !== undefined
        ? isSchoolInstitution(institutionType)
        : await isSchoolInstitutionId(institutionId);
    const body = await req.json();

    const title = typeof body.title === "string" ? body.title.trim() : "";
    const message = typeof body.message === "string" ? body.message.trim() : "";
    if (!title || !message) {
      return NextResponse.json(
        { success: false, error: "Notification title and message body are required." },
        { status: 400 }
      );
    }

    const category = body.category
      ? String(body.category).trim().toUpperCase()
      : "ANNOUNCEMENT";
    if (!ALLOWED_CATEGORIES.includes(category as (typeof ALLOWED_CATEGORIES)[number])) {
      return NextResponse.json(
        { success: false, error: "Invalid notification category." },
        { status: 400 }
      );
    }

    const targetRole = body.targetRole
      ? String(body.targetRole).trim().toUpperCase()
      : "ALL";
    if (
      !ALLOWED_TARGET_ROLES.includes(targetRole as (typeof ALLOWED_TARGET_ROLES)[number]) ||
      (!isSchool && isSchoolOnlyRole(targetRole))
    ) {
      return NextResponse.json(
        { success: false, error: "Invalid target audience role." },
        { status: 400 }
      );
    }

    const broadcast = await broadcastNotification(institutionId, {
      title,
      message,
      category,
      targetRole: targetRole as "STUDENT" | "PARENT" | "TEACHER" | "STAFF" | "ALL",
      targetCourseId: body.targetCourseId,
      targetSemester: body.targetSemester !== undefined ? parseInt(body.targetSemester, 10) : undefined,
      targetSectionId: body.targetSectionId,
      priority: body.priority,
      isEmergency: isSchool ? Boolean(body.isEmergency || category === "EMERGENCY") : false,
      requiresAcknowledgement: isSchool ? Boolean(body.requiresAcknowledgement) : false,
    });

    return NextResponse.json({
      success: true,
      message: "Notification broadcast dispatched across recipient channels.",
      data: broadcast,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req);
    await requireWriteReq(req, institutionId);
    const body = await req.json();

    if (!body.id) {
      return NextResponse.json({ success: false, error: "Notification ID is required." }, { status: 400 });
    }

    const title = typeof body.title === "string" ? body.title.trim() : undefined;
    const message = typeof body.message === "string" ? body.message.trim() : undefined;
    if ((title !== undefined && !title) || (message !== undefined && !message)) {
      return NextResponse.json(
        { success: false, error: "Notification title and message cannot be empty." },
        { status: 400 }
      );
    }

    const category =
      body.category !== undefined ? String(body.category).trim().toUpperCase() : undefined;
    if (
      category !== undefined &&
      !ALLOWED_CATEGORIES.includes(category as (typeof ALLOWED_CATEGORIES)[number])
    ) {
      return NextResponse.json(
        { success: false, error: "Invalid notification category." },
        { status: 400 }
      );
    }

    const updated = await updateNotification(institutionId, body.id, {
      title,
      message,
      category,
    });

    return NextResponse.json({
      success: true,
      message: "Announcement updated successfully.",
      data: updated,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req);
    await requireWriteReq(req, institutionId);
    const id = req.nextUrl.searchParams.get("id");

    if (!id) {
      return NextResponse.json({ success: false, error: "Notification ID is required." }, { status: 400 });
    }

    await deleteNotification(institutionId, id);

    return NextResponse.json({
      success: true,
      message: "Announcement deactivated and deleted.",
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
