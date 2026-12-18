import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { requireAuth, UnauthorizedError, ForbiddenError } from "@/lib/auth/session";
import { assertStudentPasswordChanged, authorizeStudentOrParentAccess } from "@/lib/security/authorize";
import { requireSchoolInstitution } from "@/lib/security/school-gate";
import { acquireInstitutionAdvisoryLock } from "@/lib/db/concurrency";

export async function GET(req: NextRequest) {
  try {
    const session = await requireAuth(req);
    await requireSchoolInstitution(session.institutionId, "Student Certificates");
    const url = new URL(req.url);
    const requestedStudentId =
      url.searchParams.get("studentId") || session.studentId || session.activeChildId;

    if (!requestedStudentId) {
      return NextResponse.json({ success: false, error: "Missing student ID." }, { status: 400 });
    }

    const { studentId } = await authorizeStudentOrParentAccess(session, requestedStudentId);

    const [issued, applications, templates] = await Promise.all([
      db.issuedCertificate.findMany({
        where: {
          institutionId: session.institutionId,
          studentId,
          isRevoked: false,
        },
        include: {
          template: { select: { id: true, name: true, code: true, type: true } },
        },
        orderBy: { issuedAt: "desc" },
        take: 100,
      }),
      db.certificateApplication.findMany({
        where: {
          institutionId: session.institutionId,
          studentId,
        },
        include: {
          template: { select: { id: true, name: true, type: true } },
        },
        orderBy: { submittedAt: "desc" },
        take: 100,
      }),
      db.certificateTemplate.findMany({
        where: {
          institutionId: session.institutionId,
          isActive: true,
        },
        select: { id: true, name: true, code: true, type: true, description: true },
        orderBy: { name: "asc" },
      }),
    ]);

    return NextResponse.json({
      success: true,
      data: {
        issued,
        applications,
        templates,
      },
    });
  } catch (err: any) {
    if (err instanceof UnauthorizedError || err?.name === "UnauthorizedError") {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    if (err instanceof ForbiddenError || err?.name === "ForbiddenError") {
      return NextResponse.json({ success: false, error: err.message }, { status: 403 });
    }
    return NextResponse.json(
      { success: false, error: err?.message || "Failed to load student certificates." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await requireAuth(req);
    await requireSchoolInstitution(session.institutionId, "Student Certificates");
    assertStudentPasswordChanged(session);

    if (session.role !== "STUDENT" || !session.studentId) {
      return NextResponse.json(
        { success: false, error: "Only students may apply for a certificate." },
        { status: 403 }
      );
    }

    const body = await req.json();
    const templateId = typeof body.templateId === "string" ? body.templateId.trim() : "";
    const purpose = typeof body.purpose === "string" ? body.purpose.trim() : "";

    if (!templateId || !purpose) {
      return NextResponse.json(
        { success: false, error: "Certificate type and purpose are required." },
        { status: 400 }
      );
    }

    const template = await db.certificateTemplate.findFirst({
      where: { id: templateId, institutionId: session.institutionId, isActive: true },
    });
    if (!template) {
      return NextResponse.json(
        { success: false, error: "Selected certificate template is unavailable." },
        { status: 404 }
      );
    }

    const created = await db.$transaction(async (tx) => {
      await acquireInstitutionAdvisoryLock(tx, session.institutionId, "cert_app");
      const count = await tx.certificateApplication.count({
        where: { institutionId: session.institutionId },
      });
      const appNo = `CERT-${new Date().getFullYear()}-${String(count + 1).padStart(5, "0")}`;
      return tx.certificateApplication.create({
        data: {
          institutionId: session.institutionId,
          templateId: template.id,
          studentId: session.studentId!,
          applicationNumber: appNo,
          purpose,
          status: "SUBMITTED",
        },
      });
    });

    return NextResponse.json({
      success: true,
      message: `Certificate request ${created.applicationNumber} submitted.`,
      data: created,
    });
  } catch (err: any) {
    if (err instanceof UnauthorizedError || err?.name === "UnauthorizedError") {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    if (err instanceof ForbiddenError || err?.name === "ForbiddenError") {
      return NextResponse.json({ success: false, error: err.message }, { status: 403 });
    }
    return NextResponse.json(
      { success: false, error: err?.message || "Failed to submit certificate request." },
      { status: 500 }
    );
  }
}
