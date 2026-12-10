import db from "../db";
import { applyProfileCorrectionInTransaction } from "../student/profile-correction";
import { recordAudit } from "./audit.service";
import { sendNotification } from "./notification.service";

export interface CreateApprovalRequestParams {
  institutionId: string;
  userId: string;
  requestType: "PROFILE_CORRECTION" | "ELECTIVE_SELECTION" | "RESOURCE_BOOKING" | "LEAVE_APPLICATION" | "GENERAL_REQUEST" | "STUDENT_LEAVE";
  title: string;
  data: Record<string, any>;
}

export interface ReviewApprovalRequestParams {
  requestId: string;
  institutionId: string;
  adminUserId: string;
  status: "APPROVED" | "REJECTED";
  adminRemarks?: string;
}

/**
 * Reusable Approval/Request Engine
 */
export async function submitRequest(params: CreateApprovalRequestParams) {
  const request = await db.approvalRequest.create({
    data: {
      institutionId: params.institutionId,
      userId: params.userId,
      requestType: params.requestType,
      title: params.title,
      requestedDataJson: JSON.stringify(params.data),
      status: "PENDING",
    },
  });

  await recordAudit({
    institutionId: params.institutionId,
    actorUserId: params.userId,
    action: "CREATE",
    entityType: "APPROVAL_REQUEST",
    entityId: request.id,
    newValues: { requestType: params.requestType, title: params.title },
  });

  return request;
}

export async function reviewRequest(params: ReviewApprovalRequestParams) {
  const existing = await db.approvalRequest.findUnique({
    where: { id: params.requestId },
    include: { user: true },
  });

  if (!existing || existing.institutionId !== params.institutionId) {
    throw new Error("Request not found or cross-tenant access prevented.");
  }

  if (existing.status !== "PENDING") {
    throw new Error(`Request is already ${existing.status}.`);
  }

  let profileAuditData: { studentId: string; newValues: Record<string, unknown> } | null = null;

  const updated = await db.$transaction(async (tx) => {
    const claim = await tx.approvalRequest.updateMany({
      where: { id: params.requestId, institutionId: params.institutionId, status: "PENDING" },
      data: {
        status: params.status,
        adminRemarks: params.adminRemarks,
        reviewedByUserId: params.adminUserId,
        reviewedAt: new Date(),
      },
    });

    if (claim.count === 0) {
      throw new Error("Request was already processed.");
    }

    const updatedReq = await tx.approvalRequest.findFirst({
      where: { id: params.requestId, institutionId: params.institutionId },
    });

    // If approved and it's a PROFILE_CORRECTION, apply the requested changes atomically
    if (params.status === "APPROVED" && existing.requestType === "PROFILE_CORRECTION") {
      const applied = await applyProfileCorrectionInTransaction(tx, {
        institutionId: params.institutionId,
        requestUserId: existing.userId,
        requestedDataJson: existing.requestedDataJson,
      });
      profileAuditData = {
        studentId: applied.studentId,
        newValues: { updatedFields: applied.updatedFields },
      };
    }

    return updatedReq;
  });

  if (profileAuditData) {
    const audit = profileAuditData as { studentId: string; newValues: Record<string, unknown> };
    await recordAudit({
      institutionId: params.institutionId,
      actorUserId: params.adminUserId,
      action: "UPDATE",
      entityType: "STUDENT_PROFILE",
      entityId: audit.studentId,
      newValues: audit.newValues,
    });
  }

  // Notify student of decision
  await sendNotification({
    institutionId: params.institutionId,
    title: `Request ${params.status}: ${existing.title}`,
    message: `Your request (${existing.title}) has been ${params.status.toLowerCase()} by administration. Remarks: ${
      params.adminRemarks || "None"
    }`,
    category: "SYSTEM",
    audienceRole: "STUDENT",
    recipientUserIds: [existing.userId],
  });

  await recordAudit({
    institutionId: params.institutionId,
    actorUserId: params.adminUserId,
    action: "APPROVAL_ACTION",
    entityType: "APPROVAL_REQUEST",
    entityId: params.requestId,
    newValues: { status: params.status, adminRemarks: params.adminRemarks },
  });

  return updated;
}
