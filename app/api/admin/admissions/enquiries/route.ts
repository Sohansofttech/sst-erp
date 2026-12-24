import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import {
  resolveAdminContext,
  requireActiveSubscription,
  handleAdminApiError,
} from "@/lib/security/admin-auth";
import { PERMISSIONS } from "@/lib/security/rbac";
import { requireSchoolInstitution } from "@/lib/security/school-gate";
import { resolveDivisionContext } from "@/lib/security/division-context";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";
import { acquireInstitutionAdvisoryLock } from "@/lib/db/concurrency";
import {
  createAdmissionApplication,
  recordAuditLog,
} from "@/lib/services/institution-admin.service";
import { sendAdmissionLifecycleEmail } from "@/lib/services/notification.service";

const VALID_ENQUIRY_STATUSES = new Set([
  "NEW",
  "CONTACTED",
  "FOLLOW_UP",
  "CONVERTED_TO_APPLICATION",
  "CLOSED",
]);
const VALID_SOURCES = new Set(["WALK_IN", "WEBSITE", "PHONE", "REFERRAL", "CAMPAIGN"]);

export async function GET(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.ADMISSIONS_READ,
    });
    const divCtx = await resolveDivisionContext(req, undefined, {
      allowUnscoped: true,
      allowInstitutionWideDepartmental: true,
    }).catch(() => ({ activeDivisionId: undefined, activeDivisionType: undefined } as any));
    if (!divCtx?.activeDivisionId) {
      await requireSchoolInstitution(institutionId, "Admission Enquiries");
    }
    await requireReadReq(req, institutionId);

    const status = req.nextUrl.searchParams.get("status") || undefined;
    const search = req.nextUrl.searchParams.get("search")?.trim() || "";

    const where: any = { institutionId };
    if (divCtx?.activeDivisionId) {
      where.divisionId = divCtx.activeDivisionId;
    }
    if (status && status !== "ALL") {
      where.status = status.toUpperCase();
    }
    if (search) {
      where.OR = [
        { studentName: { contains: search, mode: "insensitive" } },
        { parentName: { contains: search, mode: "insensitive" } },
        { phone: { contains: search, mode: "insensitive" } },
        { enquiryNumber: { contains: search, mode: "insensitive" } },
        { classAppliedFor: { contains: search, mode: "insensitive" } },
      ];
    }

    const enquiries = await db.admissionEnquiry.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 250,
    });

    return NextResponse.json({
      success: true,
      data: enquiries,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { institutionId, userId } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.ADMISSIONS_WRITE,
    });
    const divCtx = await resolveDivisionContext(req, undefined, {
      allowUnscoped: true,
      allowInstitutionWideDepartmental: true,
    }).catch(() => ({ activeDivisionId: undefined, activeDivisionType: undefined } as any));
    const body = await req.json();
    const requestedBodyDivisionId =
      typeof body?.divisionId === "string" && body.divisionId.trim() ? body.divisionId.trim() : null;
    if (!divCtx?.activeDivisionId && !requestedBodyDivisionId) {
      await requireSchoolInstitution(institutionId, "Admission Enquiries");
    }
    await requireWriteReq(req, institutionId);

    if (body.action === "CONVERT_TO_APPLICATION") {
      const enquiryId = String(body.enquiryId || "").trim();
      if (!enquiryId) {
        return NextResponse.json(
          { success: false, error: "Enquiry ID is required." },
          { status: 400 }
        );
      }

      const enquiry = await db.admissionEnquiry.findFirst({
        where: { id: enquiryId, institutionId },
      });
      if (!enquiry) {
        return NextResponse.json(
          { success: false, error: "Enquiry not found or access denied." },
          { status: 404 }
        );
      }
      if (enquiry.convertedApplicationId) {
        return NextResponse.json(
          {
            success: false,
            error: "Enquiry has already been converted to an admission application.",
          },
          { status: 409 }
        );
      }

      let academicYearId = String(body.academicYearId || enquiry.academicYearId || "").trim();
      if (academicYearId) {
        const ownedAy = await db.academicYear.findFirst({
          where: { id: academicYearId, institutionId },
          select: { id: true },
        });
        if (!ownedAy) {
          return NextResponse.json(
            { success: false, error: "Academic year not found in this institution." },
            { status: 404 }
          );
        }
      } else {
        const activeAy = await db.academicYear.findFirst({
          where: { institutionId },
          orderBy: [{ isCurrent: "desc" }, { startDate: "desc" }],
          select: { id: true },
        });
        academicYearId = activeAy?.id || "";
      }

      let courseId = String(body.courseId || enquiry.courseId || "").trim();
      if (courseId) {
        const ownedCourse = await db.course.findFirst({
          where: { id: courseId, institutionId },
          select: { id: true },
        });
        if (!ownedCourse) {
          return NextResponse.json(
            { success: false, error: "Program/course not found in this institution." },
            { status: 404 }
          );
        }
      } else {
        let firstCourse = await db.course.findFirst({
          where: {
            institutionId,
            ...(enquiry.divisionId ? { divisionId: enquiry.divisionId } : {}),
          },
          orderBy: { name: "asc" },
          select: { id: true },
        });
        if (!firstCourse) {
          firstCourse = await db.course.create({
            data: {
              institutionId,
              ...(enquiry.divisionId ? { divisionId: enquiry.divisionId } : {}),
              name: "General School Program",
              code: `SCH-${institutionId.slice(0, 6).toUpperCase()}`,
              durationYears: 12,
              totalSemesters: 12,
              status: "ACTIVE",
            },
            select: { id: true },
          });
        }
        courseId = firstCourse?.id || "";
      }

      if (!academicYearId || !courseId) {
        return NextResponse.json(
          {
            success: false,
            error: "Academic year and class/program mapping are required to convert an enquiry.",
          },
          { status: 400 }
        );
      }

      const parts = enquiry.studentName.trim().split(/\s+/);
      const firstName = parts[0] || enquiry.studentName.trim();
      const lastName = parts.slice(1).join(" ") || "Student";
      const applicantEmail =
        (body.email || enquiry.email || "").trim().toLowerCase() ||
        `enquiry-${enquiry.enquiryNumber.toLowerCase()}@pending.local`;

      const app = await createAdmissionApplication(institutionId, {
        applicantName: enquiry.studentName.trim(),
        applicantFirstName: firstName,
        applicantLastName: lastName,
        email: applicantEmail,
        phone: enquiry.phone,
        dob: body.dob || "2015-01-01",
        gender: body.gender || "OTHER",
        courseId,
        academicYearId,
        guardianName: enquiry.parentName,
        guardianRelationship: body.guardianRelationship || "PARENT",
        guardianPhone: enquiry.phone,
        guardianEmail: enquiry.email || undefined,
      });

      await db.admissionEnquiry.updateMany({
        where: { id: enquiry.id, institutionId },
        data: {
          status: "CONVERTED_TO_APPLICATION",
          convertedApplicationId: app.id,
        },
      });

      await recordAuditLog(db, {
        institutionId,
        actorUserId: userId || null,
        action: "ENQUIRY_CONVERTED_TO_APPLICATION",
        entityType: "ADMISSION_ENQUIRY",
        entityId: enquiry.id,
        newValuesJson: JSON.stringify({ applicationId: app.id, applicationNumber: app.applicationNumber }),
      });

      if (enquiry.email) {
        await sendAdmissionLifecycleEmail({
          institutionId,
          email: enquiry.email,
          applicantName: enquiry.studentName,
          applicationNumber: app.applicationNumber,
          type: "APPLICATION_ACKNOWLEDGEMENT",
        });
      }

      return NextResponse.json({
        success: true,
        message: `Enquiry ${enquiry.enquiryNumber} converted to Application ${app.applicationNumber}.`,
        data: app,
      });
    }

    const studentName = String(body.studentName || "").trim();
    const parentName = String(body.parentName || "").trim();
    const phone = String(body.phone || "").trim();
    const classAppliedFor = String(body.classAppliedFor || "").trim();
    if (!studentName || !parentName || !phone || !classAppliedFor) {
      return NextResponse.json(
        {
          success: false,
          error: "Student name, parent name, phone, and class applied for are required.",
        },
        { status: 400 }
      );
    }

    const source = String(body.source || "WALK_IN").trim().toUpperCase();
    if (!VALID_SOURCES.has(source)) {
      return NextResponse.json({ success: false, error: "Invalid enquiry source." }, { status: 400 });
    }

    if (divCtx?.activeDivisionId && requestedBodyDivisionId && requestedBodyDivisionId !== divCtx.activeDivisionId) {
      return NextResponse.json(
        { success: false, error: "Selected division does not match the active division context." },
        { status: 400 }
      );
    }
    const academicYearId =
      typeof body.academicYearId === "string" && body.academicYearId.trim()
        ? body.academicYearId.trim()
        : null;
    const divisionId = requestedBodyDivisionId || divCtx?.activeDivisionId || null;
    const classId =
      typeof body.classId === "string" && body.classId.trim() ? body.classId.trim() : null;
    let courseId =
      typeof body.courseId === "string" && body.courseId.trim() ? body.courseId.trim() : null;
    const assignedStaffUserId =
      typeof body.assignedStaffUserId === "string" && body.assignedStaffUserId.trim()
        ? body.assignedStaffUserId.trim()
        : userId || null;

    const [ownedAy, ownedDiv, ownedClass, ownedCourse, ownedStaff] = await Promise.all([
      academicYearId
        ? db.academicYear.findFirst({ where: { id: academicYearId, institutionId }, select: { id: true } })
        : Promise.resolve(null),
      divisionId
        ? db.institutionDivision.findFirst({ where: { id: divisionId, institutionId }, select: { id: true, type: true } })
        : Promise.resolve(null),
      classId
        ? db.class.findFirst({
            where: { id: classId, institutionId },
            select: { id: true, name: true, divisionId: true, courseId: true },
          })
        : Promise.resolve(null),
      courseId
        ? db.course.findFirst({ where: { id: courseId, institutionId }, select: { id: true, divisionId: true } })
        : Promise.resolve(null),
      assignedStaffUserId
        ? db.user.findFirst({ where: { id: assignedStaffUserId, institutionId }, select: { id: true } })
        : Promise.resolve(null),
    ]);
    if (academicYearId && !ownedAy) {
      return NextResponse.json({ success: false, error: "Academic year not found in this institution." }, { status: 404 });
    }
    if (divisionId && !ownedDiv) {
      return NextResponse.json({ success: false, error: "Division not found in this institution." }, { status: 404 });
    }
    if (classId && !ownedClass) {
      return NextResponse.json({ success: false, error: "Selected class/grade not found in this institution." }, { status: 404 });
    }
    if (classId && ownedClass && divisionId && ownedClass.divisionId !== divisionId) {
      return NextResponse.json(
        { success: false, error: "Selected class/grade does not belong to the active division." },
        { status: 400 }
      );
    }
    if (courseId && !ownedCourse) {
      return NextResponse.json({ success: false, error: "Course/program not found in this institution." }, { status: 404 });
    }
    if (courseId && ownedCourse && divisionId && ownedCourse.divisionId && ownedCourse.divisionId !== divisionId) {
      return NextResponse.json(
        { success: false, error: "Selected program/track does not belong to the active division." },
        { status: 400 }
      );
    }
    if (!courseId && ownedClass?.courseId && (!divisionId || ownedClass.divisionId === divisionId)) {
      const inferredCourse = await db.course.findFirst({
        where: { id: ownedClass.courseId, institutionId },
        select: { id: true, divisionId: true },
      });
      if (inferredCourse && (!divisionId || !inferredCourse.divisionId || inferredCourse.divisionId === divisionId)) {
        courseId = inferredCourse.id;
      }
    }
    if (body.assignedStaffUserId && !ownedStaff) {
      return NextResponse.json({ success: false, error: "Assigned staff user not found in this institution." }, { status: 404 });
    }

    const created = await db.$transaction(async (tx) => {
      await acquireInstitutionAdvisoryLock(tx, institutionId, "admission_enquiry");
      const count = await tx.admissionEnquiry.count({ where: { institutionId } });
      const enquiryNumber = `ENQ-${new Date().getFullYear()}-${String(count + 1).padStart(4, "0")}`;

      const row = await tx.admissionEnquiry.create({
        data: {
          institutionId,
          academicYearId,
          divisionId,
          enquiryNumber,
          studentName,
          parentName,
          phone,
          email: body.email ? String(body.email).trim().toLowerCase() : null,
          classAppliedFor,
          courseId,
          source,
          followUpDate: body.followUpDate ? new Date(body.followUpDate) : null,
          assignedStaffUserId: ownedStaff?.id || userId || null,
          assignedStaffName: body.assignedStaffName ? String(body.assignedStaffName).trim() : null,
          status: "NEW",
          notes: body.notes ? String(body.notes).trim() : null,
        },
      });

      await recordAuditLog(tx, {
        institutionId,
        actorUserId: userId || null,
        action: "ADMISSION_ENQUIRY_CREATED",
        entityType: "ADMISSION_ENQUIRY",
        entityId: row.id,
        newValuesJson: JSON.stringify({ enquiryNumber, studentName, classAppliedFor, source }),
      });

      return row;
    });

    return NextResponse.json({
      success: true,
      message: `Enquiry ${created.enquiryNumber} captured.`,
      data: created,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { institutionId, userId } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.ADMISSIONS_WRITE,
    });
    const divCtx = await resolveDivisionContext(req, undefined, {
      allowUnscoped: true,
      allowInstitutionWideDepartmental: true,
    }).catch(() => ({ activeDivisionId: undefined } as any));
    if (!divCtx?.activeDivisionId) {
      await requireSchoolInstitution(institutionId, "Admission Enquiries");
    }
    await requireWriteReq(req, institutionId);
    const body = await req.json();

    const id = String(body.id || "").trim();
    if (!id) {
      return NextResponse.json({ success: false, error: "Enquiry ID is required." }, { status: 400 });
    }

    const existing = await db.admissionEnquiry.findFirst({
      where: { id, institutionId },
    });
    if (!existing) {
      return NextResponse.json(
        { success: false, error: "Enquiry not found or access denied." },
        { status: 404 }
      );
    }

    const nextStatus = body.status ? String(body.status).trim().toUpperCase() : undefined;
    if (nextStatus && !VALID_ENQUIRY_STATUSES.has(nextStatus)) {
      return NextResponse.json({ success: false, error: "Invalid enquiry status." }, { status: 400 });
    }

    const updated = await db.admissionEnquiry.update({
      where: { id: existing.id },
      data: {
        ...(nextStatus ? { status: nextStatus } : {}),
        ...(body.followUpDate !== undefined
          ? { followUpDate: body.followUpDate ? new Date(body.followUpDate) : null }
          : {}),
        ...(body.assignedStaffName !== undefined
          ? { assignedStaffName: body.assignedStaffName ? String(body.assignedStaffName).trim() : null }
          : {}),
        ...(body.notes !== undefined ? { notes: body.notes ? String(body.notes).trim() : null } : {}),
      },
    });

    await recordAuditLog(db, {
      institutionId,
      actorUserId: userId || null,
      action: "ADMISSION_ENQUIRY_UPDATED",
      entityType: "ADMISSION_ENQUIRY",
      entityId: existing.id,
      newValuesJson: JSON.stringify({ status: updated.status, followUpDate: updated.followUpDate }),
    });

    return NextResponse.json({
      success: true,
      message: "Enquiry updated.",
      data: updated,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { institutionId } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.ADMISSIONS_WRITE,
    });
    const divCtx = await resolveDivisionContext(req, undefined, {
      allowUnscoped: true,
      allowInstitutionWideDepartmental: true,
    }).catch(() => ({ activeDivisionId: undefined } as any));
    if (!divCtx?.activeDivisionId) {
      await requireSchoolInstitution(institutionId, "Admission Enquiries");
    }
    await requireWriteReq(req, institutionId);
    const id = req.nextUrl.searchParams.get("id");
    if (!id) {
      return NextResponse.json({ success: false, error: "Enquiry ID is required." }, { status: 400 });
    }

    const result = await db.admissionEnquiry.deleteMany({
      where: { id, institutionId, convertedApplicationId: null },
    });
    if (result.count === 0) {
      return NextResponse.json(
        { success: false, error: "Enquiry not found, already converted, or access denied." },
        { status: 404 }
      );
    }

    return NextResponse.json({ success: true, message: "Enquiry deleted." });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
