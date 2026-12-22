import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import {
  resolveAdminContext,
  requireActiveSubscription,
  handleAdminApiError,
} from "@/lib/security/admin-auth";
import { hasPermission, PERMISSIONS } from "@/lib/security/rbac";
import { requireSchoolInstitution } from "@/lib/security/school-gate";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";
import { recordAuditLog } from "@/lib/services/institution-admin.service";

const VALID_VERIFICATION_STATUSES = new Set(["PENDING", "VERIFIED", "REJECTED"]);

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { institutionId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.STUDENTS_READ,
    });
    await requireSchoolInstitution(institutionId, "Student Documents");
    await requireReadReq(req, institutionId);
    const { id: studentId } = await context.params;

    const student = await db.student.findFirst({
      where: { id: studentId, institutionId },
      select: { id: true, fullName: true, admissionNumber: true },
    });
    if (!student) {
      return NextResponse.json(
        { success: false, error: "Student not found in this institution." },
        { status: 404 }
      );
    }

    const docs = await db.studentDocument.findMany({
      where: { studentId: student.id },
      orderBy: { uploadedAt: "desc" },
    });

    const now = new Date();
    const soonThreshold = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    const expiringSoonCount = docs.filter(
      (d) => d.expiryDate && d.expiryDate >= now && d.expiryDate <= soonThreshold
    ).length;

    return NextResponse.json({
      success: true,
      data: docs,
      summary: {
        total: docs.length,
        verified: docs.filter((d) => d.verificationStatus === "VERIFIED").length,
        pending: docs.filter((d) => d.verificationStatus === "PENDING").length,
        rejected: docs.filter((d) => d.verificationStatus === "REJECTED").length,
        expiringSoonCount,
      },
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
    const ctx = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.STUDENTS_READ,
    });
    await requireSchoolInstitution(ctx.institutionId, "Student Documents");
    if (
      !hasPermission(ctx.permissions, PERMISSIONS.ADMISSIONS_WRITE, ctx.userRole) &&
      !hasPermission(ctx.permissions, PERMISSIONS.ACADEMICS_WRITE, ctx.userRole)
    ) {
      return NextResponse.json(
        { success: false, error: "Forbidden: Insufficient permissions to manage student documents." },
        { status: 403 }
      );
    }
    const { institutionId, userId } = ctx;
    await requireWriteReq(req, institutionId);
    const { id: studentId } = await context.params;
    const body = await req.json();

    const student = await db.student.findFirst({
      where: { id: studentId, institutionId },
      select: { id: true },
    });
    if (!student) {
      return NextResponse.json(
        { success: false, error: "Student not found in this institution." },
        { status: 404 }
      );
    }

    const documentType = String(body.documentType || "").trim().toUpperCase();
    const title = String(body.title || "").trim();
    const fileUrl = String(body.fileUrl || "").trim();
    if (!documentType || !title || !fileUrl) {
      return NextResponse.json(
        { success: false, error: "Document type, title, and file URL are required." },
        { status: 400 }
      );
    }

    const verificationStatus = String(body.verificationStatus || "PENDING")
      .trim()
      .toUpperCase();
    if (!VALID_VERIFICATION_STATUSES.has(verificationStatus)) {
      return NextResponse.json(
        { success: false, error: "Invalid verification status." },
        { status: 400 }
      );
    }

    const expiryDate = body.expiryDate ? new Date(body.expiryDate) : null;
    const reminderDate = body.reminderDate ? new Date(body.reminderDate) : null;

    const created = await db.studentDocument.create({
      data: {
        institutionId,
        studentId: student.id,
        documentType,
        title,
        fileUrl,
        fileSize: body.fileSize ? Number(body.fileSize) : null,
        verificationStatus,
        expiryDate: expiryDate && !Number.isNaN(expiryDate.getTime()) ? expiryDate : null,
        reminderDate: reminderDate && !Number.isNaN(reminderDate.getTime()) ? reminderDate : null,
        verifiedByUserId: verificationStatus === "VERIFIED" ? userId || null : null,
        verifiedAt: verificationStatus === "VERIFIED" ? new Date() : null,
        remarks: body.remarks ? String(body.remarks).trim() : null,
      },
    });

    await recordAuditLog(db, {
      institutionId,
      actorUserId: userId || null,
      action: "STUDENT_DOCUMENT_UPLOADED",
      entityType: "STUDENT_DOCUMENT",
      entityId: created.id,
      newValuesJson: JSON.stringify({ studentId: student.id, documentType, title, verificationStatus }),
    });

    return NextResponse.json({
      success: true,
      message: "Student document added.",
      data: created,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.STUDENTS_READ,
    });
    await requireSchoolInstitution(ctx.institutionId, "Student Documents");
    if (
      !hasPermission(ctx.permissions, PERMISSIONS.ADMISSIONS_WRITE, ctx.userRole) &&
      !hasPermission(ctx.permissions, PERMISSIONS.ACADEMICS_WRITE, ctx.userRole)
    ) {
      return NextResponse.json(
        { success: false, error: "Forbidden: Insufficient permissions to manage student documents." },
        { status: 403 }
      );
    }
    const { institutionId, userId } = ctx;
    await requireWriteReq(req, institutionId);
    const { id: studentId } = await context.params;
    const body = await req.json();

    const docId = String(body.documentId || body.id || "").trim();
    if (!docId) {
      return NextResponse.json({ success: false, error: "Document ID is required." }, { status: 400 });
    }

    const student = await db.student.findFirst({
      where: { id: studentId, institutionId },
      select: { id: true },
    });
    if (!student) {
      return NextResponse.json(
        { success: false, error: "Student not found in this institution." },
        { status: 404 }
      );
    }

    const existing = await db.studentDocument.findFirst({
      where: { id: docId, studentId: student.id },
    });
    if (!existing) {
      return NextResponse.json({ success: false, error: "Document not found." }, { status: 404 });
    }

    const verificationStatus = body.verificationStatus
      ? String(body.verificationStatus).trim().toUpperCase()
      : undefined;
    if (verificationStatus && !VALID_VERIFICATION_STATUSES.has(verificationStatus)) {
      return NextResponse.json(
        { success: false, error: "Invalid verification status." },
        { status: 400 }
      );
    }

    const updated = await db.studentDocument.update({
      where: { id: existing.id },
      data: {
        institutionId,
        ...(verificationStatus
          ? {
              verificationStatus,
              verifiedByUserId: userId || null,
              verifiedAt: new Date(),
            }
          : {}),
        ...(body.expiryDate !== undefined
          ? { expiryDate: body.expiryDate ? new Date(body.expiryDate) : null }
          : {}),
        ...(body.reminderDate !== undefined
          ? { reminderDate: body.reminderDate ? new Date(body.reminderDate) : null }
          : {}),
        ...(body.remarks !== undefined
          ? { remarks: body.remarks ? String(body.remarks).trim() : null }
          : {}),
      },
    });

    await recordAuditLog(db, {
      institutionId,
      actorUserId: userId || null,
      action: "STUDENT_DOCUMENT_REVIEWED",
      entityType: "STUDENT_DOCUMENT",
      entityId: updated.id,
      newValuesJson: JSON.stringify({
        studentId: student.id,
        verificationStatus: updated.verificationStatus,
        remarks: updated.remarks,
      }),
    });

    return NextResponse.json({
      success: true,
      message: `Document marked ${updated.verificationStatus}.`,
      data: updated,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.STUDENTS_READ,
    });
    await requireSchoolInstitution(ctx.institutionId, "Student Documents");
    if (
      !hasPermission(ctx.permissions, PERMISSIONS.ADMISSIONS_WRITE, ctx.userRole) &&
      !hasPermission(ctx.permissions, PERMISSIONS.ACADEMICS_WRITE, ctx.userRole)
    ) {
      return NextResponse.json(
        { success: false, error: "Forbidden: Insufficient permissions to manage student documents." },
        { status: 403 }
      );
    }
    const { institutionId, userId } = ctx;
    await requireWriteReq(req, institutionId);
    const { id: studentId } = await context.params;
    const docId = req.nextUrl.searchParams.get("documentId") || req.nextUrl.searchParams.get("id");

    if (!docId) {
      return NextResponse.json({ success: false, error: "Document ID is required." }, { status: 400 });
    }

    const student = await db.student.findFirst({
      where: { id: studentId, institutionId },
      select: { id: true },
    });
    if (!student) {
      return NextResponse.json(
        { success: false, error: "Student not found in this institution." },
        { status: 404 }
      );
    }

    const result = await db.studentDocument.deleteMany({
      where: { id: docId, studentId: student.id },
    });
    if (result.count === 0) {
      return NextResponse.json({ success: false, error: "Document not found." }, { status: 404 });
    }

    await recordAuditLog(db, {
      institutionId,
      actorUserId: userId || null,
      action: "STUDENT_DOCUMENT_DELETED",
      entityType: "STUDENT_DOCUMENT",
      entityId: docId,
      newValuesJson: JSON.stringify({ studentId: student.id }),
    });

    return NextResponse.json({ success: true, message: "Student document deleted." });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
