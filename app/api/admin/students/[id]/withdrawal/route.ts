import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import {
  resolveAdminContext,
  requireActiveSubscription,
  handleAdminApiError,
} from "@/lib/security/admin-auth";
import { PERMISSIONS } from "@/lib/security/rbac";
import { requireSchoolInstitution } from "@/lib/security/school-gate";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";
import { acquireInstitutionAdvisoryLock, generateSecureHexCode } from "@/lib/db/concurrency";
import { recordAuditLog } from "@/lib/services/institution-admin.service";

const VALID_EXIT_STATUSES = new Set(["TRANSFERRED", "WITHDRAWN", "GRADUATED"]);

async function inspectStudentClearance(institutionId: string, studentId: string) {
  const student = await db.student.findFirst({
    where: { id: studentId, institutionId },
    select: {
      id: true,
      userId: true,
      firstName: true,
      lastName: true,
      fullName: true,
      admissionNumber: true,
      rollNumber: true,
      status: true,
    },
  });
  if (!student) return null;

  const [pendingInvoices, activeHostelRaw, activeTransport, activeLibraryIssues] = await Promise.all([
    db.feeInvoice.findMany({
      where: { institutionId, studentId, outstandingAmount: { gt: 0 } },
      select: { id: true, invoiceNumber: true, outstandingAmount: true },
    }),
    db.hostelAllocation.findFirst({
      where: { institutionId, studentId, status: "ACTIVE" },
      select: {
        id: true,
        bedId: true,
        room: {
          select: {
            roomNumber: true,
            block: { select: { name: true } },
          },
        },
      },
    }),
    db.transportAllocation.findFirst({
      where: { institutionId, studentId },
      select: { id: true, routeNumber: true, routeName: true },
    }),
    (() => {
      const borrowerIds = [student.userId, student.id].filter(Boolean) as string[];
      if (borrowerIds.length === 0) return Promise.resolve([]);
      return db.libraryIssue.findMany({
        where: {
          institutionId,
          borrowerUserId: { in: borrowerIds },
          status: { in: ["ISSUED", "OVERDUE"] },
        },
        select: { id: true, bookId: true, dueDate: true },
      });
    })(),
  ]);

  const activeHostel = activeHostelRaw
    ? {
        id: activeHostelRaw.id,
        bedId: activeHostelRaw.bedId,
        blockName: activeHostelRaw.room?.block?.name || "Hostel",
        roomNumber: activeHostelRaw.room?.roomNumber || "",
      }
    : null;

  const pendingFeeAmount = pendingInvoices.reduce(
    (sum, inv) => sum + Number(inv.outstandingAmount || 0),
    0
  );
  const cleared =
    pendingFeeAmount <= 0.01 &&
    activeLibraryIssues.length === 0 &&
    !activeHostel &&
    !activeTransport;

  return {
    student,
    cleared,
    blockers: {
      pendingFeeAmount: Math.round(pendingFeeAmount * 100) / 100,
      pendingInvoiceCount: pendingInvoices.length,
      activeLibraryBooks: activeLibraryIssues.length,
      activeHostelAllocation: activeHostel,
      activeTransportAllocation: activeTransport,
    },
  };
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { institutionId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.STUDENTS_READ,
    });
    await requireSchoolInstitution(institutionId, "Student Withdrawal & TC");
    await requireReadReq(req, institutionId);
    const { id: studentId } = await context.params;

    const clearance = await inspectStudentClearance(institutionId, studentId);
    if (!clearance) {
      return NextResponse.json(
        { success: false, error: "Student not found in this institution." },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      data: clearance,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { institutionId, userId } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.ACADEMICS_WRITE,
    });
    await requireSchoolInstitution(institutionId, "Student Withdrawal & TC");
    await requireWriteReq(req, institutionId);
    const { id: studentId } = await context.params;
    const body = await req.json();

    const targetStatus = String(body.targetStatus || "TRANSFERRED").trim().toUpperCase();
    if (!VALID_EXIT_STATUSES.has(targetStatus)) {
      return NextResponse.json(
        { success: false, error: "targetStatus must be TRANSFERRED, WITHDRAWN, or GRADUATED." },
        { status: 400 }
      );
    }

    const clearance = await inspectStudentClearance(institutionId, studentId);
    if (!clearance) {
      return NextResponse.json(
        { success: false, error: "Student not found in this institution." },
        { status: 404 }
      );
    }

    const releaseAllocations = body.releaseAllocations !== false;
    const forceClearanceOverride = Boolean(body.forceClearanceOverride);
    const clearanceRemarks = body.clearanceRemarks ? String(body.clearanceRemarks).trim() : "";

    const hasFeeOrLibraryBlocker =
      clearance.blockers.pendingFeeAmount > 0.01 || clearance.blockers.activeLibraryBooks > 0;
    const hasFacilityBlocker =
      !releaseAllocations &&
      (Boolean(clearance.blockers.activeHostelAllocation) ||
        Boolean(clearance.blockers.activeTransportAllocation));

    if ((hasFeeOrLibraryBlocker || hasFacilityBlocker) && !forceClearanceOverride) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Clearance pending: resolve outstanding fees, library books, or active hostel/transport allocations before completing exit.",
          data: clearance,
        },
        { status: 409 }
      );
    }

    if (forceClearanceOverride && !clearanceRemarks) {
      return NextResponse.json(
        {
          success: false,
          error: "Clearance override remarks are required when bypassing pending dues.",
        },
        { status: 400 }
      );
    }

    const issueTransferCertificate = Boolean(body.issueTransferCertificate);
    const result = await db.$transaction(async (tx) => {
      if (releaseAllocations) {
        if (clearance.blockers.activeHostelAllocation) {
          await tx.hostelAllocation.updateMany({
            where: { id: clearance.blockers.activeHostelAllocation.id, institutionId },
            data: { status: "VACATED", vacatedDate: new Date() },
          });
          if (clearance.blockers.activeHostelAllocation.bedId) {
            await tx.hostelBed.updateMany({
              where: { id: clearance.blockers.activeHostelAllocation.bedId, institutionId },
              data: { status: "VACANT" },
            });
          }
        }
        if (clearance.blockers.activeTransportAllocation) {
          await tx.transportAllocation.deleteMany({
            where: { id: clearance.blockers.activeTransportAllocation.id, institutionId },
          });
        }
      }

      await tx.student.update({
        where: { id: studentId },
        data: { status: targetStatus },
      });

      await tx.enrollment.updateMany({
        where: { institutionId, studentId, status: "ACTIVE" },
        data: { status: targetStatus },
      });

      if (clearance.student.userId && body.disablePortalAccess !== false) {
        await tx.user.updateMany({
          where: { id: clearance.student.userId, institutionId },
          data: { isActive: false, status: "INACTIVE" },
        });
      }

      let issuedCertificate: { id: string; certificateNumber: string; verificationCode: string } | null = null;
      if (issueTransferCertificate) {
        await acquireInstitutionAdvisoryLock(tx, institutionId, "cert_number");
        let tmpl = await tx.certificateTemplate.findFirst({
          where: { institutionId, type: "TRANSFER_CERTIFICATE", isActive: true },
        });
        if (!tmpl) {
          tmpl = await tx.certificateTemplate.create({
            data: {
              institutionId,
              name: "Transfer Certificate Template",
              code: `TC-${Date.now().toString().slice(-4)}`,
              type: "TRANSFER_CERTIFICATE",
              templateBody:
                "This is to certify that {{studentName}} ({{admissionNumber}}) has been relieved from the institution in good standing.",
              isActive: true,
            },
          });
        }
        const certCount = await tx.issuedCertificate.count({ where: { institutionId } });
        const certNumber = `TC-${new Date().getFullYear()}-${String(certCount + 1).padStart(5, "0")}`;
        const studentDisplay =
          clearance.student.fullName ||
          `${clearance.student.firstName} ${clearance.student.lastName}`.trim();

        const createdCert = await tx.issuedCertificate.create({
          data: {
            institutionId,
            templateId: tmpl.id,
            studentId,
            certificateNumber: certNumber,
            verificationCode: `VER-${Date.now()}-${generateSecureHexCode(4)}`,
            title:
              targetStatus === "GRADUATED"
                ? "School Leaving / Alumni Certificate"
                : "Transfer Certificate",
            certificateType: "TRANSFER_CERTIFICATE",
            contentSnapshot: JSON.stringify({
              studentName: studentDisplay,
              admissionNumber: clearance.student.admissionNumber,
              rollNumber: clearance.student.rollNumber,
              exitStatus: targetStatus,
              reason: body.reason || targetStatus,
              clearanceRemarks: clearanceRemarks || "Cleared",
            }),
            issuedByUserId: userId || "system",
            status: "ACTIVE",
          },
        });
        issuedCertificate = {
          id: createdCert.id,
          certificateNumber: createdCert.certificateNumber,
          verificationCode: createdCert.verificationCode,
        };
      }

      await recordAuditLog(tx, {
        institutionId,
        actorUserId: userId || null,
        action: "STUDENT_LIFECYCLE_TRANSITION",
        entityType: "STUDENT",
        entityId: studentId,
        oldValuesJson: JSON.stringify({ status: clearance.student.status }),
        newValuesJson: JSON.stringify({
          status: targetStatus,
          reason: body.reason || null,
          forceClearanceOverride,
          clearanceRemarks: clearanceRemarks || null,
          certificateNumber: issuedCertificate?.certificateNumber || null,
        }),
      });

      return { issuedCertificate };
    });

    return NextResponse.json({
      success: true,
      message: `Student status updated to ${targetStatus}${
        result.issuedCertificate ? ` and Transfer Certificate ${result.issuedCertificate.certificateNumber} issued` : ""
      }.`,
      data: {
        studentId,
        status: targetStatus,
        issuedCertificate: result.issuedCertificate,
      },
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
