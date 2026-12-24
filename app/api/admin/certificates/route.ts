import { NextRequest, NextResponse } from "next/server";
import { resolveAdminContext, handleAdminApiError } from "@/lib/security/admin-auth";
import { PERMISSIONS } from "@/lib/security/rbac";
import {
  getCertificateTemplates,
  getIssuedCertificates,
} from "@/lib/services/institution-admin.service";
import {
  CertificateServiceError,
  createCertificateApplication,
  createCertificateTemplate,
  getCertificateAuditLogs,
  getCertificateNumberConfigs,
  issueDirectCertificate,
  saveCertificateNumberConfig,
  transitionCertificateApplication,
  updateCertificateTemplate,
  updateIssuedCertificateStatus,
} from "@/lib/services/certificate.service";
import db from "@/lib/db";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";

function isMissingCertificateApplicationsTable(error: unknown) {
  if (!error || typeof error !== "object") return false;
  const details = error as { code?: unknown; message?: unknown };
  const message = typeof details.message === "string" ? details.message : "";
  return (
    (details.code === "P2021" || message.includes("does not exist")) &&
    message.includes("CertificateApplication")
  );
}

function handleCertificateApiError(error: unknown) {
  if (error instanceof CertificateServiceError) {
    return NextResponse.json(
      { success: false, error: error.message, code: error.code },
      { status: error.statusCode }
    );
  }
  return handleAdminApiError(error);
}

export async function GET(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.ADMIN_ALL,
    });
    await requireReadReq(req, institutionId);

    const query =
      req.nextUrl.searchParams.get("query") ||
      req.nextUrl.searchParams.get("code") ||
      req.nextUrl.searchParams.get("cert");

    if (query && query.trim()) {
      const q = query.trim();
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(q);
      const cert = await db.issuedCertificate.findFirst({
        where: {
          institutionId,
          OR: [
            { certificateNumber: { equals: q, mode: "insensitive" } },
            { verificationCode: { equals: q, mode: "insensitive" } },
            ...(isUuid ? [{ id: q }] : []),
          ],
        },
        include: {
          student: { select: { firstName: true, lastName: true, rollNumber: true } },
          template: true,
        },
      });

      if (!cert) {
        return NextResponse.json(
          { success: false, error: "Certificate not found or access denied." },
          { status: 404 }
        );
      }

      return NextResponse.json({
        success: true,
        data: {
          certificate: {
            id: cert.id,
            certificateNumber: cert.certificateNumber,
            verificationCode: cert.verificationCode,
            certificateType: cert.certificateType,
            title: cert.title,
            studentId: cert.studentId,
            studentName: cert.student
              ? `${cert.student.firstName} ${cert.student.lastName}`.trim()
              : "Student",
            studentRoll: cert.student?.rollNumber || "",
            issuedDate: cert.issuedAt ? cert.issuedAt.toISOString() : new Date().toISOString(),
            status: cert.status,
          },
          certificateNumber: cert.certificateNumber,
          verified: cert.status === "ACTIVE",
        },
      });
    }

    const templates = await getCertificateTemplates(institutionId);
    const issued = await getIssuedCertificates(institutionId);
    const numberConfigs = await getCertificateNumberConfigs(institutionId);
    const auditLogs = await getCertificateAuditLogs(institutionId);

    let applications: any[] | null = null;
    let applicationsError: string | null = null;
    try {
      const rawApplications = await db.certificateApplication.findMany({
        where: { institutionId },
        include: {
          template: { select: { id: true, name: true, code: true, type: true, isActive: true } },
        },
        orderBy: { submittedAt: "desc" },
      });

      if (rawApplications.length === 0) {
        applications = [];
      } else {
        const applicationIds = rawApplications.map((a) => a.id);
        const studentIds = Array.from(new Set(rawApplications.map((a) => a.studentId).filter(Boolean)));

        const activeCerts = await db.issuedCertificate.findMany({
          where: { institutionId, applicationId: { in: applicationIds }, isRevoked: false },
          select: { id: true, applicationId: true, certificateNumber: true, status: true, issuedAt: true },
          orderBy: { issuedAt: "desc" },
        });
        const certByAppId = new Map<string, { id: string; certificateNumber: string; status: string }>();
        for (const c of activeCerts) {
          if (c.applicationId && !certByAppId.has(c.applicationId)) {
            certByAppId.set(c.applicationId, {
              id: c.id,
              certificateNumber: c.certificateNumber,
              status: c.status,
            });
          }
        }

        const students =
          studentIds.length > 0
            ? await db.student.findMany({
                where: { institutionId, id: { in: studentIds } },
                select: {
                  id: true,
                  currentCourseId: true,
                  currentDepartmentId: true,
                  currentAcademicYearId: true,
                  currentClassId: true,
                  currentSectionId: true,
                  firstName: true,
                  lastName: true,
                  fullName: true,
                  studentUniqueId: true,
                  rollNumber: true,
                  gender: true,
                  dob: true,
                  batch: true,
                  status: true,
                },
              })
            : [];

        const courseIds = Array.from(new Set(students.map((s) => s.currentCourseId).filter(Boolean))) as string[];
        const deptIds = Array.from(new Set(students.map((s) => s.currentDepartmentId).filter(Boolean))) as string[];
        const ayIds = Array.from(new Set(students.map((s) => s.currentAcademicYearId).filter(Boolean))) as string[];
        const classIds = Array.from(new Set(students.map((s) => s.currentClassId).filter(Boolean))) as string[];
        const sectionIds = Array.from(new Set(students.map((s) => s.currentSectionId).filter(Boolean))) as string[];

        const courseNameById = new Map(
          (courseIds.length > 0
            ? await db.course.findMany({ where: { id: { in: courseIds } }, select: { id: true, name: true } })
            : []
          ).map((r) => [r.id, r.name])
        );
        const deptNameById = new Map(
          (deptIds.length > 0
            ? await db.department.findMany({ where: { id: { in: deptIds } }, select: { id: true, name: true } })
            : []
          ).map((r) => [r.id, r.name])
        );
        const ayNameById = new Map(
          (ayIds.length > 0
            ? await db.academicYear.findMany({ where: { id: { in: ayIds } }, select: { id: true, name: true } })
            : []
          ).map((r) => [r.id, r.name])
        );
        const classNameById = new Map(
          (classIds.length > 0
            ? await db.class.findMany({ where: { id: { in: classIds } }, select: { id: true, name: true } })
            : []
          ).map((r) => [r.id, r.name])
        );
        const sectionNameById = new Map(
          (sectionIds.length > 0
            ? await db.section.findMany({ where: { id: { in: sectionIds } }, select: { id: true, name: true } })
            : []
          ).map((r) => [r.id, r.name])
        );

        const studentById = new Map(
          students.map((s) => [
            s.id,
            {
              ...s,
              currentCourse: s.currentCourseId ? { name: courseNameById.get(s.currentCourseId) || "" } : null,
              currentDepartment: s.currentDepartmentId ? { name: deptNameById.get(s.currentDepartmentId) || "" } : null,
              currentAcademicYear: s.currentAcademicYearId ? { name: ayNameById.get(s.currentAcademicYearId) || "" } : null,
              currentClass: s.currentClassId ? { name: classNameById.get(s.currentClassId) || "" } : null,
              currentSectionRel: s.currentSectionId ? { name: sectionNameById.get(s.currentSectionId) || "" } : null,
            },
          ])
        );

        applications = rawApplications.map((app) => {
          const latestCert = certByAppId.get(app.id);
          return {
            ...app,
            issuedCertificates: latestCert ? [latestCert] : [],
            student: studentById.get(app.studentId) || null,
          };
        });
      }
    } catch (error) {
      if (!isMissingCertificateApplicationsTable(error)) throw error;
      applicationsError =
        "Certificate request records are unavailable because the connected database does not contain the CertificateApplication table.";
      console.error("Certificate applications unavailable:", error);
    }

    let teacherRequests: any[] = [];
    try {
      const rawTeacherRequests = await db.approvalRequest.findMany({
        where: { institutionId, requestType: "TEACHER_CERTIFICATE_REQUEST" },
        orderBy: { createdAt: "desc" },
        take: 100,
      });
      teacherRequests = rawTeacherRequests.map((reqRow) => {
        let payload: any = {};
        try {
          payload = JSON.parse(reqRow.requestedDataJson || "{}");
        } catch {}
        return {
          id: reqRow.id,
          title: reqRow.title,
          status: reqRow.status,
          adminRemarks: reqRow.adminRemarks,
          createdAt: reqRow.createdAt,
          reviewedAt: reqRow.reviewedAt,
          teacherId: payload.teacherId || "",
          employeeId: payload.employeeId || "",
          teacherName: payload.teacherName || "Faculty Member",
          department: payload.department || "",
          designation: payload.designation || "",
          certificateType: payload.certificateType || "SERVICE",
          purpose: payload.purpose || "",
          remarks: payload.remarks || "",
        };
      });
    } catch {
      teacherRequests = [];
    }

    return NextResponse.json({
      success: true,
      data: {
        templates,
        issued,
        applications,
        applicationsError,
        teacherRequests,
        numberConfigs,
        auditLogs,
      },
    });
  } catch (error) {
    return handleCertificateApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { institutionId, userId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.ADMIN_ALL,
    });
    await requireWriteReq(req, institutionId);
    const body = await req.json();

    if (body?.type === "TEMPLATE") {
      const template = await createCertificateTemplate(institutionId, userId, body);
      return NextResponse.json({
        success: true,
        message: `Certificate template "${template.name}" created.`,
        data: template,
      });
    }

    if (body?.type === "NUMBER_CONFIG") {
      const config = await saveCertificateNumberConfig(institutionId, userId, body);
      return NextResponse.json({
        success: true,
        message: "Certificate numbering configuration saved.",
        data: config,
      });
    }

    if (body?.type === "APPLICATION") {
      const application = await createCertificateApplication(institutionId, userId, body);
      return NextResponse.json({
        success: true,
        message: `Certificate request ${application.applicationNumber} created.`,
        data: application,
      });
    }

    const issued = await issueDirectCertificate(institutionId, userId, body);
    return NextResponse.json({
      success: true,
      message: `Certificate ${issued.certificateNumber} issued successfully.`,
      data: issued,
    });
  } catch (error) {
    return handleCertificateApiError(error);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { institutionId, userId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.ADMIN_ALL,
    });
    await requireWriteReq(req, institutionId);
    const body = await req.json();

    if (body?.type === "TEMPLATE") {
      const template = await updateCertificateTemplate(institutionId, userId, body);
      return NextResponse.json({
        success: true,
        message: `Certificate template "${template?.name || ""}" updated.`,
        data: template,
      });
    }

    if (body?.type === "NUMBER_CONFIG") {
      const config = await saveCertificateNumberConfig(institutionId, userId, body);
      return NextResponse.json({
        success: true,
        message: "Certificate numbering configuration updated.",
        data: config,
      });
    }

    if (body?.type === "APPLICATION_TRANSITION") {
      const result = await transitionCertificateApplication(institutionId, userId, body);
      return NextResponse.json({
        success: true,
        message: result.issuedCertificate
          ? `Certificate ${result.issuedCertificate.certificateNumber} issued successfully.`
          : `Application ${result.application.applicationNumber} updated to ${result.application.status}.`,
        data: result,
      });
    }

    if (body?.type === "TEACHER_REQUEST") {
      const requestId = typeof body?.requestId === "string" ? body.requestId.trim() : "";
      const nextStatus =
        body?.status === "APPROVED" || body?.status === "REJECTED" ? body.status : null;
      const adminRemarks =
        typeof body?.adminRemarks === "string" ? body.adminRemarks.trim() : null;

      if (!requestId || !nextStatus) {
        return NextResponse.json(
          { success: false, error: "Valid requestId and status (APPROVED or REJECTED) are required." },
          { status: 400 }
        );
      }

      const existing = await db.approvalRequest.findFirst({
        where: {
          id: requestId,
          institutionId,
          requestType: "TEACHER_CERTIFICATE_REQUEST",
        },
      });
      if (!existing) {
        return NextResponse.json(
          { success: false, error: "Faculty certificate request not found in this institution." },
          { status: 404 }
        );
      }
      if (existing.status !== "PENDING") {
        return NextResponse.json(
          { success: false, error: `Faculty request has already been ${existing.status.toLowerCase()}.` },
          { status: 400 }
        );
      }

      const updatedReq = await db.approvalRequest.update({
        where: { id: existing.id },
        data: {
          status: nextStatus,
          adminRemarks,
          reviewedByUserId: userId,
          reviewedAt: new Date(),
        },
      });

      await db.auditLog
        .create({
          data: {
            institutionId,
            userId,
            action: `TEACHER_CERTIFICATE_REQUEST_${nextStatus}`,
            entityType: "APPROVAL_REQUEST",
            entityId: updatedReq.id,
            newValuesJson: JSON.stringify({ status: nextStatus, adminRemarks }),
          },
        })
        .catch(() => {});

      return NextResponse.json({
        success: true,
        message: `Faculty certificate request ${nextStatus.toLowerCase()}.`,
        data: updatedReq,
      });
    }

    const updated = await updateIssuedCertificateStatus(institutionId, userId, body);
    return NextResponse.json({
      success: true,
      message: `Certificate status updated to ${updated.status}.`,
      data: updated,
    });
  } catch (error) {
    return handleCertificateApiError(error);
  }
}
