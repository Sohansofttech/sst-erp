import { NextRequest, NextResponse } from "next/server";
import { resolveAdminContext, requireActiveSubscription, handleAdminApiError } from "@/lib/security/admin-auth";
import { resolveDivisionContext } from "@/lib/security/division-context";
import { ForbiddenError } from "@/lib/auth/session";
import { hasPermission, PERMISSIONS } from "@/lib/security/rbac";
import { isSchoolInstitution } from "@/lib/institution-type-config";
import { isSchoolInstitutionId } from "@/lib/security/school-gate";
import db from "@/lib/db";
import {
  getAdmissions,
  createAdmissionApplication,
  updateAdmissionStatus,
  convertAdmissionApplicationToStudent,
  updateAdmissionApplication,
  getAdmissionMeta,
  getAdmissionSeatAvailability,
  getAdmissionFollowUps,
  createAdmissionFollowUp,
  updateAdmissionFollowUpStatus,
  verifyAdmissionDocuments,
  updateAdmissionAssessment,
  sendAdmissionCommunication,
  getAuditLogs,
} from "@/lib/services/institution-admin.service";
import { sendAdmissionLifecycleEmail } from "@/lib/services/notification.service";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";

async function isSchoolAdmissionContext(institutionId: string, institutionType?: string | null) {
  return institutionType !== undefined
    ? isSchoolInstitution(institutionType)
    : isSchoolInstitutionId(institutionId);
}

export async function GET(req: NextRequest) {
  try {
    const { institutionId, institutionType } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.ADMISSIONS_READ,
    });
    await requireReadReq(req, institutionId);
    const isSchool = await isSchoolAdmissionContext(institutionId, institutionType);
    const status = req.nextUrl.searchParams.get("status") || undefined;
    const includeMeta = req.nextUrl.searchParams.get("includeMeta") === "true";
    const includeHistory = req.nextUrl.searchParams.get("includeHistory") === "true";

    const divCtx = await resolveDivisionContext(req, undefined, {
      allowUnscoped: true,
      allowInstitutionWideDepartmental: true,
    }).catch(() => ({ activeDivisionId: undefined, activeDivisionType: undefined } as any));
    const hasDivisionContext = Boolean(divCtx?.activeDivisionId);
    const [applications, meta, seatAvailability, followUps, auditLogs] = await Promise.all([
      getAdmissions(institutionId, status),
      includeMeta ? getAdmissionMeta(institutionId) : Promise.resolve(undefined),
      includeMeta && (isSchool || hasDivisionContext) ? getAdmissionSeatAvailability(institutionId) : Promise.resolve(undefined),
      includeHistory ? getAdmissionFollowUps(institutionId) : Promise.resolve(undefined),
      includeHistory
        ? getAuditLogs(institutionId, 50).then((logs) =>
            logs.filter(
              (l: any) =>
                (l.entityType || "").toUpperCase().includes("ADMISSION") ||
                (l.action || "").toUpperCase().includes("ADMISSION") ||
                (l.action || "").toUpperCase().includes("ENQUIRY")
            )
          )
        : Promise.resolve(undefined),
    ]);

    const summary = {
      total: applications.length,
      submitted: applications.filter((a: any) => a.status === "SUBMITTED").length,
      underReview: applications.filter((a: any) => a.status === "UNDER_REVIEW").length,
      ...(isSchool
        ? { assessmentInterview: applications.filter((a: any) => a.status === "ASSESSMENT_INTERVIEW").length }
        : {}),
      approved: applications.filter((a: any) => a.status === "APPROVED").length,
      enrolled: applications.filter((a: any) => a.status === "ENROLLED" || a.convertedStudentId).length,
      rejected: applications.filter((a: any) => a.status === "REJECTED").length,
      pendingDocs: applications.filter((a: any) => a.documentStatus !== "VERIFIED").length,
    };

    return NextResponse.json({
      success: true,
      data: applications,
      summary,
      ...(meta ? { meta } : {}),
      ...(seatAvailability ? { seatAvailability } : {}),
      ...(followUps ? { followUps } : {}),
      ...(auditLogs ? { auditLogs } : {}),
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { institutionId, userId, institutionType } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.ADMISSIONS_WRITE,
    });
    await requireWriteReq(req, institutionId);
    const isSchool = await isSchoolAdmissionContext(institutionId, institutionType);
    const body = await req.json();

    if (!isSchool && ["ASSESSMENT_INTERVIEW", "WAITLISTED"].includes(String(body.status || "").toUpperCase())) {
      throw new ForbiddenError("Assessment/Waitlisted admission statuses are only available for School institutions.");
    }

    const divCtx = await resolveDivisionContext(req, undefined, {
      allowUnscoped: true,
      allowInstitutionWideDepartmental: true,
    }).catch(() => ({ activeDivisionId: undefined, activeDivisionType: undefined } as any));

    if (body.type === "FOLLOWUP" || body.action === "FOLLOWUP") {
      if (!body.applicationId || !body.followUpDate || !body.notes?.trim()) {
        return NextResponse.json(
          { success: false, error: "Application ID, follow-up date, and notes are required." },
          { status: 400 }
        );
      }
      const followUp = await createAdmissionFollowUp(institutionId, {
        applicationId: body.applicationId,
        followUpDate: body.followUpDate,
        nextFollowUpDate: body.nextFollowUpDate || null,
        channel: body.channel || "PHONE",
        notes: body.notes,
        status: body.status || "PENDING",
        actorUserId: userId,
        activeDivisionId: divCtx?.activeDivisionId || undefined,
      });
      return NextResponse.json({
        success: true,
        message: "Admission follow-up scheduled.",
        data: followUp,
      });
    }

    const name = body.applicantName || `${body.applicantFirstName || ""} ${body.applicantLastName || ""}`.trim();
    if (!name || !body.email || !body.phone || !body.academicYearId) {
      return NextResponse.json(
        { success: false, error: "Missing required applicant details." },
        { status: 400 }
      );
    }

    const application = await createAdmissionApplication(institutionId, {
      ...body,
      headerDivisionId: divCtx?.activeDivisionId || null,
      headerDivisionType: divCtx?.activeDivisionType || null,
      requireDivisionProgramOrClass: true,
    });
    let acknowledgementSent = false;
    if ((isSchool || application.divisionType !== "COLLEGE") && body.sendAcknowledgement !== false && body.email) {
      const ack = await sendAdmissionLifecycleEmail({
        institutionId,
        email: String(body.email),
        applicantName: name,
        applicationNumber: application.applicationNumber,
        type: "APPLICATION_ACKNOWLEDGEMENT",
      });
      acknowledgementSent = ack.sent;
    }

    return NextResponse.json({
      success: true,
      message: "Admission application registered successfully.",
      data: application,
      ...(isSchool ? { acknowledgementSent } : {}),
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { institutionId, userId, permissions, userRole, institutionType, actorDisplayName } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.ADMISSIONS_WRITE,
    });
    await requireWriteReq(req, institutionId);
    const divCtx = await resolveDivisionContext(req, undefined, {
      allowUnscoped: true,
      allowInstitutionWideDepartmental: true,
    }).catch(() => ({ activeDivisionId: undefined, activeDivisionType: undefined } as any));
    const isSchool = await isSchoolAdmissionContext(institutionId, institutionType);
    const body = await req.json();
    const {
      id: _bodyId,
      applicationId: _bodyApplicationId,
      status,
      remarks,
      action,
      classId,
      sectionId,
      rollNumber,
      ...details
    } = body;

    if (!isSchool && (action === "ASSESSMENT_UPDATE" || action === "SEND_COMMUNICATION")) {
      throw new ForbiddenError("This admissions feature is only available for School institutions.");
    }

    if (action === "UPDATE_FOLLOWUP" && body.followUpId) {
      const updated = await updateAdmissionFollowUpStatus(
        institutionId,
        body.followUpId,
        body.followUpStatus || "COMPLETED",
        userId,
        {
          followUpDate: body.followUpDate,
          nextFollowUpDate: body.nextFollowUpDate,
          outcomeNotes: body.outcomeNotes,
          notes: body.notes,
          channel: body.channel,
          activeDivisionId: divCtx?.activeDivisionId || undefined,
        }
      );
      return NextResponse.json({
        success: true,
        message: "Follow-up status updated.",
        data: updated,
      });
    }

    const targetId = body.id || body.applicationId;

    if (!targetId) {
      return NextResponse.json(
        { success: false, error: "Application ID is required." },
        { status: 400 }
      );
    }

    const statusUpper = (status || "").toUpperCase();
    if (!isSchool && (statusUpper === "ASSESSMENT_INTERVIEW" || statusUpper === "WAITLISTED")) {
      throw new ForbiddenError("Assessment/Waitlisted admission statuses are only available for School institutions.");
    }
    const requiresApprovalPermission =
      action === "CONVERT" || action === "APPROVE" || statusUpper === "APPROVED" || statusUpper === "ENROLLED";
    if (requiresApprovalPermission && !hasPermission(permissions, PERMISSIONS.ADMISSIONS_APPROVE, userRole)) {
      throw new ForbiddenError("Forbidden: Admission approval or enrollment requires admissions:approve permission.");
    }

    if (action === "ASSESSMENT_UPDATE") {
      const updated = await updateAdmissionAssessment(
        institutionId,
        targetId,
        {
          assessmentDate: body.assessmentDate,
          assessmentScore:
            body.assessmentScore !== undefined && body.assessmentScore !== ""
              ? Number(body.assessmentScore)
              : null,
          assessmentStatus: body.assessmentStatus,
          assessmentRemarks: body.assessmentRemarks,
          interviewerName: body.interviewerName,
          preferredSectionId: body.preferredSectionId,
          moveToStage: Boolean(body.moveToStage),
        },
        userId
      );
      return NextResponse.json({
        success: true,
        message: "Assessment / interview details updated.",
        data: updated,
      });
    }

    if (action === "SEND_COMMUNICATION") {
      const result = await sendAdmissionCommunication(
        institutionId,
        targetId,
        {
          type: body.communicationType || "APPLICATION_ACKNOWLEDGEMENT",
          customMessage: body.customMessage,
          missingDocuments: Array.isArray(body.missingDocuments) ? body.missingDocuments : undefined,
        },
        userId
      );
      return NextResponse.json({
        success: true,
        message: result.sent
          ? `Communication sent to ${result.recipientEmail}.`
          : `Communication logged (email status: ${result.reason || "unavailable"}).`,
        data: result,
      });
    }

    if (action === "VERIFY_DOCUMENTS") {
      const result = await verifyAdmissionDocuments(
        institutionId,
        targetId,
        Array.isArray(body.documents) ? body.documents : [],
        remarks,
        userId,
        actorDisplayName || undefined
      );
      return NextResponse.json({
        success: true,
        message: `Document verification updated (${result.documentStatus}).`,
        data: result,
      });
    }

    if (action === "CONVERT" || status === "ENROLLED" || status === "Enrolled") {
      const conversion = await convertAdmissionApplicationToStudent(institutionId, targetId, {
        classId,
        sectionId,
        rollNumber,
        actorUserId: userId,
      });
      return NextResponse.json({
        success: true,
        message: conversion.message,
        data: conversion,
      });
    }

    // If only status change (plus optional remarks) is requested, preserve audit log, reviewer metadata, and email notifications
    const hasEditableDetails = Object.values(details).some((value) => value !== undefined);
    if (status && !hasEditableDetails) {
      const updated = await updateAdmissionStatus(institutionId, targetId, status, remarks, userId);
      return NextResponse.json({
        success: true,
        message: `Application status updated to ${status}.`,
        data: updated,
      });
    }

    // Full application edit / update
    const updated = await updateAdmissionApplication(institutionId, targetId, {
      ...details,
      headerDivisionId: divCtx?.activeDivisionId || null,
      headerDivisionType: divCtx?.activeDivisionType || null,
      ...(status ? { status } : {}),
      ...(remarks !== undefined ? { remarks } : {}),
    });

    return NextResponse.json({
      success: true,
      message: "Application details updated successfully.",
      data: updated,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    return await PUT(req);
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { institutionId } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.ADMISSIONS_WRITE,
    });
    await requireWriteReq(req, institutionId);
    const id = req.nextUrl.searchParams.get("id");
    if (!id) {
      return NextResponse.json({ success: false, error: "Application ID is required." }, { status: 400 });
    }
    const result = await db.admissionApplication.deleteMany({
      where: { id, institutionId, convertedStudentId: null },
    });
    if (result.count === 0) {
      return NextResponse.json(
        { success: false, error: "Application not found, already converted, or access denied." },
        { status: 404 }
      );
    }
    return NextResponse.json({ success: true, message: "Application deleted successfully." });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
