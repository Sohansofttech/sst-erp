import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import {
  resolveAdminContext,
  requireActiveSubscription,
  handleAdminApiError,
} from "@/lib/security/admin-auth";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";
import { PERMISSIONS } from "@/lib/security/rbac";
import { requireSchoolInstitution } from "@/lib/security/school-gate";
import { recordAuditLog } from "@/lib/services/institution-admin.service";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.TIMETABLE_READ,
    });
    await requireSchoolInstitution(institutionId, "Timetable Revisions");
    await requireReadReq(req, institutionId);

    const sectionId = req.nextUrl.searchParams.get("sectionId") || undefined;

    const revisions = await db.timetableRevision.findMany({
      where: {
        institutionId,
        ...(sectionId ? { sectionId } : {}),
      },
      include: {
        academicYear: { select: { id: true, name: true } },
        academicTerm: { select: { id: true, name: true } },
        sectionRel: { select: { id: true, name: true } },
      },
      orderBy: [{ versionNumber: "desc" }, { createdAt: "desc" }],
      take: 50,
    });

    return NextResponse.json({
      success: true,
      data: revisions,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { institutionId, userId } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.TIMETABLE_WRITE,
    });
    await requireSchoolInstitution(institutionId, "Timetable Revisions");
    await requireWriteReq(req, institutionId);
    const body = await req.json();

    const rawSectionId = typeof body.sectionId === "string" && body.sectionId.trim() ? body.sectionId.trim() : null;
    const rawAcademicYearId =
      typeof body.academicYearId === "string" && body.academicYearId.trim() ? body.academicYearId.trim() : null;
    const rawAcademicTermId =
      typeof body.academicTermId === "string" && body.academicTermId.trim() ? body.academicTermId.trim() : null;

    const sectionId = rawSectionId && UUID_REGEX.test(rawSectionId) ? rawSectionId : null;
    const academicYearId = rawAcademicYearId && UUID_REGEX.test(rawAcademicYearId) ? rawAcademicYearId : null;
    const academicTermId = rawAcademicTermId && UUID_REGEX.test(rawAcademicTermId) ? rawAcademicTermId : null;

    const [ownedSection, ownedAy, ownedTerm] = await Promise.all([
      sectionId
        ? db.section.findFirst({ where: { id: sectionId, institutionId }, select: { id: true } })
        : Promise.resolve(null),
      academicYearId
        ? db.academicYear.findFirst({ where: { id: academicYearId, institutionId }, select: { id: true } })
        : Promise.resolve(null),
      academicTermId
        ? db.academicTerm.findFirst({ where: { id: academicTermId, institutionId }, select: { id: true } })
        : Promise.resolve(null),
    ]);
    if (sectionId && !ownedSection) {
      return NextResponse.json({ success: false, error: "Section not found in this institution." }, { status: 404 });
    }
    if (academicYearId && !ownedAy) {
      return NextResponse.json({ success: false, error: "Academic year not found in this institution." }, { status: 404 });
    }
    if (academicTermId && !ownedTerm) {
      return NextResponse.json({ success: false, error: "Academic term not found in this institution." }, { status: 404 });
    }
    const publish = body.publish !== false;
    const changeSummary =
      typeof body.changeSummary === "string" && body.changeSummary.trim()
        ? body.changeSummary.trim()
        : publish
          ? "Published timetable snapshot"
          : "Saved timetable draft";

    const slots = await db.timetableSlot.findMany({
      where: {
        institutionId,
        status: "ACTIVE",
        ...(sectionId ? { OR: [{ sectionId }, { section: sectionId }] } : {}),
      },
      include: {
        subject: { select: { id: true, code: true, name: true } },
        teacher: { select: { id: true, user: { select: { name: true } } } },
        course: { select: { id: true, name: true, code: true } },
        sectionRel: { select: { id: true, name: true } },
      },
      orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
    });

    const snapshot = slots.map((s) => ({
      id: s.id,
      dayOfWeek: s.dayOfWeek,
      startTime: s.startTime,
      endTime: s.endTime,
      roomNumber: s.roomNumber,
      sectionId: s.sectionId,
      section: s.sectionRel?.name || s.section,
      subjectCode: s.subject?.code || "",
      subjectName: s.subject?.name || "",
      teacherName: s.teacher?.user?.name || "Unassigned",
      courseName: s.course?.name || "",
    }));

    const revision = await db.$transaction(async (tx) => {
      const latest = await tx.timetableRevision.findFirst({
        where: { institutionId, sectionId },
        orderBy: { versionNumber: "desc" },
        select: { versionNumber: true },
      });
      const nextVersion = (latest?.versionNumber || 0) + 1;

      if (publish) {
        await tx.timetableRevision.updateMany({
          where: { institutionId, sectionId, status: "PUBLISHED" },
          data: { status: "ARCHIVED" },
        });
      }

      const created = await tx.timetableRevision.create({
        data: {
          institutionId,
          academicYearId,
          academicTermId,
          sectionId,
          versionNumber: nextVersion,
          status: publish ? "PUBLISHED" : "DRAFT",
          changeSummary,
          snapshotJson: JSON.stringify(snapshot),
          publishedByUserId: publish ? userId : null,
          publishedAt: publish ? new Date() : null,
          createdByUserId: userId,
        },
      });

      await recordAuditLog(tx, {
        institutionId,
        userId,
        action: publish ? "PUBLISH_TIMETABLE_REVISION" : "DRAFT_TIMETABLE_REVISION",
        entityType: "TIMETABLE_REVISION",
        entityId: created.id,
        newValuesJson: JSON.stringify({
          versionNumber: nextVersion,
          status: created.status,
          sectionId,
          slotCount: snapshot.length,
          changeSummary,
        }),
      });

      return created;
    });

    return NextResponse.json({
      success: true,
      message: publish
        ? `Timetable v${revision.versionNumber} published (${snapshot.length} slots).`
        : `Timetable draft v${revision.versionNumber} saved (${snapshot.length} slots).`,
      data: revision,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { institutionId, userId } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.TIMETABLE_WRITE,
    });
    await requireSchoolInstitution(institutionId, "Timetable Revisions");
    await requireWriteReq(req, institutionId);
    const body = await req.json();

    const id = typeof body.id === "string" ? body.id.trim() : "";
    if (!id) {
      return NextResponse.json({ success: false, error: "Revision ID is required." }, { status: 400 });
    }

    const existing = await db.timetableRevision.findFirst({
      where: { id, institutionId },
    });
    if (!existing) {
      return NextResponse.json({ success: false, error: "Timetable revision not found." }, { status: 404 });
    }

    const updated = await db.$transaction(async (tx) => {
      await tx.timetableRevision.updateMany({
        where: { institutionId, sectionId: existing.sectionId, status: "PUBLISHED", id: { not: existing.id } },
        data: { status: "ARCHIVED" },
      });

      const pub = await tx.timetableRevision.update({
        where: { id: existing.id },
        data: {
          status: "PUBLISHED",
          publishedByUserId: userId,
          publishedAt: new Date(),
        },
      });

      await recordAuditLog(tx, {
        institutionId,
        userId,
        action: "PUBLISH_TIMETABLE_REVISION",
        entityType: "TIMETABLE_REVISION",
        entityId: pub.id,
        newValuesJson: JSON.stringify({ versionNumber: pub.versionNumber, sectionId: pub.sectionId }),
      });

      return pub;
    });

    return NextResponse.json({
      success: true,
      message: `Timetable revision v${updated.versionNumber} is now live.`,
      data: updated,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
