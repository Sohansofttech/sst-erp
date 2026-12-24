import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import {
  requireActiveSubscription,
  handleAdminApiError,
} from "@/lib/security/admin-auth";
import { requireWriteReq } from "@/lib/security/support-access";
import { PERMISSIONS } from "@/lib/security/rbac";
import { requireSchoolInstitution } from "@/lib/security/school-gate";
import { recordAuditLog } from "@/lib/services/institution-admin.service";
import { calculateAttendance, RawAttendanceRecord } from "@/lib/services/attendance-calculator";
import { loadInstitutionCalendarExclusions } from "@/lib/services/attendance-calendar-context";
import { sendNotification } from "@/lib/services/notification.service";
import { sendEmail } from "@/lib/services/email.service";

function maskRecipient(val: string | null | undefined): string | null {
  if (!val) return null;
  if (val.includes("@")) {
    const [u, domain] = val.split("@");
    return `${u.slice(0, 2)}***@${domain}`;
  }
  return val.length > 4 ? `***${val.slice(-4)}` : val;
}

async function dispatchStudentLowAttendanceAlert(params: {
  institutionId: string;
  actorUserId: string;
  studentId: string;
  percentage: number | null;
  minThreshold: number;
  channel: "sms" | "email" | "both" | "in_app";
  customMessage?: string;
}) {
  const student = await db.student.findFirst({
    where: { id: params.studentId, institutionId: params.institutionId },
    include: {
      user: { select: { id: true, email: true, name: true } },
      guardianLinks: {
        where: { isVerified: true, canAccessPortal: true },
        include: {
          guardianAccount: {
            include: { user: { select: { id: true, email: true, name: true } } },
          },
        },
      },
      institution: { select: { name: true } },
    },
  });

  if (!student) {
    return null;
  }

  const studentName =
    student.fullName || `${student.firstName} ${student.lastName}`.trim() || "Student";
  const pctLabel = params.percentage !== null ? `${params.percentage}%` : "below target";
  const bodyMessage =
    params.customMessage?.trim() ||
    `Attendance Advisory for ${studentName} (${student.admissionNumber || student.rollNumber}): current attendance is ${pctLabel}, below the minimum ${params.minThreshold}% requirement. Please review with the class teacher.`;

  const recipientUserIds: string[] = [];
  if (student.userId) recipientUserIds.push(student.userId);
  const parentEmails: string[] = [];
  for (const link of student.guardianLinks) {
    if (link.guardianAccount?.user?.id) {
      recipientUserIds.push(link.guardianAccount.user.id);
    }
    if (link.guardianAccount?.user?.email) {
      parentEmails.push(link.guardianAccount.user.email);
    }
  }

  if (recipientUserIds.length > 0) {
    await sendNotification({
      institutionId: params.institutionId,
      title: `Low Attendance Alert — ${studentName}`,
      message: bodyMessage,
      category: "ACADEMIC",
      audienceRole: "PARENT",
      recipientUserIds: Array.from(new Set(recipientUserIds)),
      mandatory: true,
    });
  }

  let emailedCount = 0;
  if (params.channel === "email" || params.channel === "both") {
    const emailTargets = Array.from(
      new Set([...parentEmails, student.email || student.user?.email || ""].filter(Boolean))
    );
    for (const emailAddr of emailTargets) {
      try {
        const res = await sendEmail({
          to: emailAddr,
          subject: `[${student.institution?.name || "School ERP"}] Low Attendance Alert — ${studentName}`,
          html: `<p>${bodyMessage}</p><p>Threshold: <strong>${params.minThreshold}%</strong> | Current: <strong>${pctLabel}</strong></p>`,
          institutionId: params.institutionId,
        });
        await db.notificationDeliveryLog.create({
          data: {
            institutionId: params.institutionId,
            studentId: student.id,
            channel: "EMAIL",
            purpose: "LOW_ATTENDANCE_ALERT",
            recipientMasked: maskRecipient(emailAddr),
            providerName: res.provider || "SYSTEM",
            status: res.success ? "SENT" : "FAILED",
            errorMessage: res.error || null,
            triggeredByUserId: params.actorUserId,
          },
        });
        if (res.success) emailedCount += 1;
      } catch (err: any) {
        await db.notificationDeliveryLog.create({
          data: {
            institutionId: params.institutionId,
            studentId: student.id,
            channel: "EMAIL",
            purpose: "LOW_ATTENDANCE_ALERT",
            recipientMasked: maskRecipient(emailAddr),
            providerName: "SYSTEM",
            status: "FAILED",
            errorMessage: err?.message || "Email send failed",
            triggeredByUserId: params.actorUserId,
          },
        });
      }
    }
  }

  await db.notificationDeliveryLog.create({
    data: {
      institutionId: params.institutionId,
      studentId: student.id,
      channel: "IN_APP",
      purpose: "LOW_ATTENDANCE_ALERT",
      recipientMasked: `${recipientUserIds.length} portal user(s)`,
      providerName: "PORTAL_INBOX",
      status: recipientUserIds.length > 0 ? "SENT" : "DISABLED",
      errorMessage: recipientUserIds.length === 0 ? "No portal accounts linked" : null,
      triggeredByUserId: params.actorUserId,
    },
  });

  await recordAuditLog(db, {
    institutionId: params.institutionId,
    userId: params.actorUserId,
    action: "DISPATCH_LOW_ATTENDANCE_ALERT",
    entityType: "STUDENT",
    entityId: student.id,
    newValuesJson: JSON.stringify({
      studentName,
      percentage: params.percentage,
      minThreshold: params.minThreshold,
      channel: params.channel,
      portalRecipients: recipientUserIds.length,
      emailedCount,
    }),
  });

  return {
    studentId: student.id,
    studentName,
    portalRecipients: recipientUserIds.length,
    emailedCount,
  };
}

export async function POST(req: NextRequest) {
  try {
    const { institutionId, userId } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.ATTENDANCE_WRITE,
    });
    await requireSchoolInstitution(institutionId, "Low Attendance Alerts");
    await requireWriteReq(req, institutionId);
    const body = await req.json();

    const channel = (["sms", "email", "both", "in_app"].includes(String(body.channel || "").toLowerCase())
      ? String(body.channel).toLowerCase()
      : "both") as "sms" | "email" | "both" | "in_app";
    const minThreshold = Number(body.minThreshold ?? 75);

    if (body.mode === "BULK_DEFAULTERS") {
      const exclusions = await loadInstitutionCalendarExclusions(institutionId);
      const records = await db.attendanceRecord.findMany({
        where: { institutionId },
        select: { studentId: true, date: true, status: true, subjectId: true, recordedAt: true, periodNumber: true },
        take: 25000,
      });

      const byStudent = new Map<string, RawAttendanceRecord[]>();
      for (const r of records) {
        const list = byStudent.get(r.studentId) || [];
        list.push({
          studentId: r.studentId,
          subjectId: r.subjectId || undefined,
          date: r.date,
          status: r.status,
          recordedAt: r.recordedAt,
          periodNumber: (r as any).periodNumber ?? 1,
        });
        byStudent.set(r.studentId, list);
      }

      const defaulters: Array<{ studentId: string; percentage: number }> = [];
      for (const [sid, recs] of byStudent.entries()) {
        const summary = calculateAttendance(recs, {
          minThreshold,
          holidayDates: exclusions.holidayDates,
          weekendDays: exclusions.weekendDays,
        });
        if (summary.percentage !== null && summary.percentage < minThreshold) {
          defaulters.push({ studentId: sid, percentage: summary.percentage });
        }
      }

      const dispatched = [];
      const actorUserId = userId || "system";
      for (const d of defaulters.slice(0, 100)) {
        const res = await dispatchStudentLowAttendanceAlert({
          institutionId,
          actorUserId,
          studentId: d.studentId,
          percentage: d.percentage,
          minThreshold,
          channel,
        });
        if (res) dispatched.push(res);
      }

      return NextResponse.json({
        success: true,
        message: `Low-attendance alerts dispatched for ${dispatched.length} defaulter student(s).`,
        data: { count: dispatched.length, dispatched },
      });
    }

    if (!body.studentId || typeof body.studentId !== "string") {
      return NextResponse.json(
        { success: false, error: "Student ID is required." },
        { status: 400 }
      );
    }

    const res = await dispatchStudentLowAttendanceAlert({
      institutionId,
      actorUserId: userId || "system",
      studentId: body.studentId,
      percentage: body.percentage !== undefined ? Number(body.percentage) : null,
      minThreshold,
      channel,
      customMessage: typeof body.customMessage === "string" ? body.customMessage : undefined,
    });

    if (!res) {
      return NextResponse.json(
        { success: false, error: "Student not found in this institution." },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      message: `Low-attendance notice dispatched to ${res.portalRecipients} portal account(s) and ${res.emailedCount} email recipient(s).`,
      data: res,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
