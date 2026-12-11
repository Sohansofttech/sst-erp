import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { requireRole, UnauthorizedError, ForbiddenError } from "@/lib/auth/session";
import { assertStudentPasswordChanged } from "@/lib/security/authorize";
import { submitRequest } from "@/lib/services/approval.service";
import {
  buildStudentCurrentValues,
  getLockedOneTimeCorrectionFields,
  hasStudentEmailChangeAudit,
  ONE_TIME_LOCKED_CORRECTION_LABELS,
  parseProfileCorrectionSummary,
  validateAndNormalizeProfileCorrection,
  type OneTimeLockedCorrectionKey,
  type SupportingDocumentMeta,
} from "@/lib/student/profile-correction";
import db from "@/lib/db";

const MAX_SUPPORTING_DOC_BYTES = 2 * 1024 * 1024;
const BRANDING_STORAGE_BUCKET =
  process.env.SUPABASE_BRANDING_BUCKET || "course-materials";

function detectSupportingDocumentType(
  buffer: Buffer,
): { ext: "pdf" | "png" | "jpg" | "webp"; contentType: string } | null {
  if (buffer.length >= 4 && buffer.subarray(0, 4).toString("ascii") === "%PDF") {
    return { ext: "pdf", contentType: "application/pdf" };
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return { ext: "png", contentType: "image/png" };
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { ext: "jpg", contentType: "image/jpeg" };
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return { ext: "webp", contentType: "image/webp" };
  }
  return null;
}

async function storeSupportingDocument(
  institutionId: string,
  studentId: string,
  file: File,
): Promise<SupportingDocumentMeta> {
  if (file.size <= 0 || file.size > MAX_SUPPORTING_DOC_BYTES) {
    const err = new Error("Supporting document must be between 1 byte and 2 MB.");
    (err as { statusCode?: number }).statusCode = 413;
    throw err;
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const detected = detectSupportingDocumentType(buffer);
  if (!detected) {
    const err = new Error("Supporting document must be a valid PDF, PNG, JPEG, or WebP file.");
    (err as { statusCode?: number }).statusCode = 415;
    throw err;
  }

  let fileUrl: string | null = null;
  try {
    const { getSupabaseStorageClient } = await import("@/lib/supabase/storage");
    const storageClient = getSupabaseStorageClient();
    const objectPath = `${institutionId}/students/${studentId}/correction-docs/${crypto.randomUUID()}.${detected.ext}`;
    const { error: uploadError } = await storageClient.storage
      .from(BRANDING_STORAGE_BUCKET)
      .upload(objectPath, buffer, {
        contentType: detected.contentType,
        upsert: false,
      });

    if (!uploadError) {
      const { data: publicUrlData } = storageClient.storage
        .from(BRANDING_STORAGE_BUCKET)
        .getPublicUrl(objectPath);
      if (publicUrlData?.publicUrl) {
        fileUrl = publicUrlData.publicUrl;
      }
    }
  } catch {
    // Fall back to bounded data URL when object storage is unavailable
  }

  if (!fileUrl) {
    if (buffer.length > 512 * 1024) {
      const err = new Error(
        "Object storage is unavailable; please upload a supporting document under 512 KB.",
      );
      (err as { statusCode?: number }).statusCode = 413;
      throw err;
    }
    fileUrl = `data:${detected.contentType};base64,${buffer.toString("base64")}`;
  }

  return {
    fileName: file.name.slice(0, 180) || `supporting-document.${detected.ext}`,
    fileUrl,
    contentType: detected.contentType,
    fileSize: file.size,
  };
}

export async function GET(req: NextRequest) {
  try {
    const session = await requireRole(req, ["STUDENT"]);
    assertStudentPasswordChanged(session);

    const [student, requests, approvedRequests, departments] = await Promise.all([
      db.student.findFirst({
        where: {
          userId: session.userId,
          institutionId: session.institutionId,
        },
        select: { id: true },
      }),
      db.approvalRequest.findMany({
        where: {
          userId: session.userId,
          institutionId: session.institutionId,
          requestType: "PROFILE_CORRECTION",
        },
        orderBy: { createdAt: "desc" },
        take: 50,
      }),
      db.approvalRequest.findMany({
        where: {
          userId: session.userId,
          institutionId: session.institutionId,
          requestType: "PROFILE_CORRECTION",
          status: "APPROVED",
        },
        select: {
          status: true,
          requestedDataJson: true,
        },
      }),
      db.department.findMany({
        where: { institutionId: session.institutionId, status: "ACTIVE" },
        select: { id: true, name: true, code: true },
        orderBy: { name: "asc" },
      }),
    ]);

    const lockedFields = getLockedOneTimeCorrectionFields(approvedRequests);
    if (student) {
      const emailChangeAudits = await db.auditLog.findMany({
        where: {
          institutionId: session.institutionId,
          entityType: "STUDENT_PROFILE",
          entityId: student.id,
          action: "UPDATE",
          newValuesJson: { contains: "email" },
        },
        select: { newValuesJson: true },
      });
      lockedFields.proposedEmail =
        lockedFields.proposedEmail || hasStudentEmailChangeAudit(emailChangeAudits);
    }

    const sanitized = requests.map((r) => ({
      id: r.id,
      title: r.title,
      status: r.status,
      adminRemarks: r.adminRemarks || null,
      createdAt: r.createdAt,
      reviewedAt: r.reviewedAt || null,
      summary: parseProfileCorrectionSummary(r.requestedDataJson),
    }));

    return NextResponse.json(
      {
        success: true,
        data: sanitized,
        lockedFields,
        departments,
      },
      {
        headers: {
          "Cache-Control": "private, no-cache, no-store, must-revalidate",
        },
      },
    );
  } catch (err: any) {
    const status =
      err instanceof UnauthorizedError ? 401 : err instanceof ForbiddenError ? 403 : 500;
    return NextResponse.json({ success: false, error: err.message }, { status });
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await requireRole(req, ["STUDENT"]);
    assertStudentPasswordChanged(session);

    const student = await db.student.findFirst({
      where: {
        userId: session.userId,
        institutionId: session.institutionId,
      },
      include: {
        user: { select: { email: true, phone: true } },
        currentDepartment: { select: { id: true, name: true } },
        guardianLinks: {
          include: {
            guardianAccount: {
              include: { user: { select: { email: true } } },
            },
          },
        },
      },
    });

    if (!student) {
      return NextResponse.json(
        { success: false, error: "Student profile not found for this institution." },
        { status: 404 },
      );
    }

    const contentType = req.headers.get("content-type") || "";
    let rawDetails: Record<string, unknown> = {};
    let title = "Student Profile Correction Request";
    let uploadedFile: File | null = null;

    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      if (formData.has("studentId") || formData.has("institutionId")) {
        return NextResponse.json(
          { success: false, error: "Cannot specify studentId or institutionId." },
          { status: 400 },
        );
      }
      const rawJson = formData.get("details");
      if (typeof rawJson === "string") {
        try {
          rawDetails = JSON.parse(rawJson) as Record<string, unknown>;
        } catch {
          return NextResponse.json(
            { success: false, error: "Invalid details payload." },
            { status: 400 },
          );
        }
      }
      const rawTitle = formData.get("title");
      if (typeof rawTitle === "string" && rawTitle.trim()) {
        title = rawTitle.trim().slice(0, 120);
      }
      const maybeFile = formData.get("file");
      if (maybeFile instanceof File && maybeFile.size > 0) {
        uploadedFile = maybeFile;
      }
    } else {
      const body = (await req.json()) as Record<string, unknown>;
      if (body.studentId !== undefined || body.institutionId !== undefined) {
        return NextResponse.json(
          { success: false, error: "Cannot specify studentId or institutionId." },
          { status: 400 },
        );
      }
      if (typeof body.title === "string" && body.title.trim()) {
        title = body.title.trim().slice(0, 120);
      }
      rawDetails =
        body.details && typeof body.details === "object"
          ? (body.details as Record<string, unknown>)
          : {};
    }

    const validation = validateAndNormalizeProfileCorrection(rawDetails);
    if (!validation.ok) {
      return NextResponse.json(
        { success: false, error: validation.error },
        { status: 400 },
      );
    }

    let proposedDepartmentId: string | undefined;
    const proposedDepartment = validation.data.proposedValues.proposedDepartment;
    if (proposedDepartment) {
      const department = await db.department.findFirst({
        where: {
          institutionId: session.institutionId,
          id: proposedDepartment,
          status: "ACTIVE",
        },
        select: { id: true, name: true },
      });
      if (!department) {
        return NextResponse.json(
          {
            success: false,
            error: "Selected department was not found for this institution.",
          },
          { status: 400 },
        );
      }
      proposedDepartmentId = department.id;
      validation.data.proposedValues.proposedDepartment = department.name;
    }

    const oneTimeKeys = Object.keys(
      ONE_TIME_LOCKED_CORRECTION_LABELS,
    ) as OneTimeLockedCorrectionKey[];
    const requestedOneTimeKeys = oneTimeKeys.filter((key) =>
      Boolean(validation.data.proposedValues[key]),
    );

    if (requestedOneTimeKeys.length > 0) {
      const [approvedRequests, emailChangeAudits] = await Promise.all([
        db.approvalRequest.findMany({
          where: {
            userId: session.userId,
            institutionId: session.institutionId,
            requestType: "PROFILE_CORRECTION",
            status: "APPROVED",
          },
          select: {
            status: true,
            requestedDataJson: true,
          },
        }),
        requestedOneTimeKeys.includes("proposedEmail")
          ? db.auditLog.findMany({
              where: {
                institutionId: session.institutionId,
                entityType: "STUDENT_PROFILE",
                entityId: student.id,
                action: "UPDATE",
                newValuesJson: { contains: "email" },
              },
              select: { newValuesJson: true },
            })
          : Promise.resolve([]),
      ]);
      const lockedFields = getLockedOneTimeCorrectionFields(approvedRequests);
      if (requestedOneTimeKeys.includes("proposedEmail")) {
        lockedFields.proposedEmail =
          lockedFields.proposedEmail || hasStudentEmailChangeAudit(emailChangeAudits);
      }

      for (const key of requestedOneTimeKeys) {
        if (lockedFields[key]) {
          return NextResponse.json(
            {
              success: false,
              error: `${ONE_TIME_LOCKED_CORRECTION_LABELS[key]} can only be changed once and is now locked. Please contact your Institution Admin.`,
            },
            { status: 403 },
          );
        }
      }
    }

    let supportingDocument = validation.data.supportingDocument;
    if (uploadedFile) {
      supportingDocument = await storeSupportingDocument(
        session.institutionId,
        student.id,
        uploadedFile,
      );
    }

    const currentValues = buildStudentCurrentValues(student);
    const payloadToStore = {
      ...validation.data.proposedValues,
      reason: validation.data.reason,
      currentValues,
      ...(proposedDepartmentId ? { proposedDepartmentId } : {}),
      ...(supportingDocument ? { supportingDocument } : {}),
    };

    const request = await submitRequest({
      institutionId: session.institutionId,
      userId: session.userId,
      requestType: "PROFILE_CORRECTION",
      title,
      data: payloadToStore,
    });

    return NextResponse.json({
      success: true,
      message: "Profile correction request submitted for admin review.",
      data: {
        id: request.id,
        title: request.title,
        status: request.status,
        createdAt: request.createdAt,
        summary: parseProfileCorrectionSummary(request.requestedDataJson),
      },
    });
  } catch (err: any) {
    const status =
      err instanceof UnauthorizedError
        ? 401
        : err instanceof ForbiddenError
          ? 403
          : typeof err?.statusCode === "number"
            ? err.statusCode
            : 500;
    return NextResponse.json(
      { success: false, error: err.message || "Failed to submit profile correction request" },
      { status },
    );
  }
}
