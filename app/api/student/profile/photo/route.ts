import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth, getAuthErrorStatus } from "@/lib/auth/session";
import { authorizeStudentOrParentAccess } from "@/lib/security/authorize";
import db from "@/lib/db";

const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
const BRANDING_STORAGE_BUCKET =
  process.env.SUPABASE_BRANDING_BUCKET || "course-materials";

function detectImageType(
  buffer: Buffer,
): { ext: "png" | "jpg" | "webp"; contentType: string } | null {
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

export async function POST(req: NextRequest) {
  try {
    const session = await requireAuth(req);
    if ((session.role || "").toUpperCase() === "TEACHER") {
      return NextResponse.json(
        { success: false, error: "Forbidden: Teachers cannot modify student profile photos." },
        { status: 403 },
      );
    }
    const formData = await req.formData();
    const file = formData.get("file");
    const requestedStudentId =
      (typeof formData.get("studentId") === "string"
        ? (formData.get("studentId") as string)
        : null) ||
      session.studentId ||
      session.activeChildId;

    if (!requestedStudentId) {
      return NextResponse.json(
        { success: false, error: "Missing student ID." },
        { status: 400 },
      );
    }

    const { studentId } = await authorizeStudentOrParentAccess(
      session,
      requestedStudentId,
    );

    if (!(file instanceof File)) {
      return NextResponse.json(
        { success: false, error: "Please select a PNG, JPEG, or WebP photo." },
        { status: 400 },
      );
    }

    if (file.size === 0 || file.size > MAX_PHOTO_BYTES) {
      return NextResponse.json(
        { success: false, error: "Photo must be between 1 byte and 2 MB." },
        { status: 413 },
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const detected = detectImageType(buffer);
    if (!detected) {
      return NextResponse.json(
        { success: false, error: "Only valid PNG, JPEG, or WebP images are supported." },
        { status: 415 },
      );
    }

    const student = await db.student.findFirst({
      where: { id: studentId, institutionId: session.institutionId },
      select: { id: true, userId: true, institutionId: true },
    });

    if (!student || !student.userId) {
      return NextResponse.json(
        { success: false, error: "Student user account not found." },
        { status: 404 },
      );
    }

    let avatarUrl: string | null = null;

    try {
      const { getSupabaseStorageClient } = await import("@/lib/supabase/storage");
      const storageClient = getSupabaseStorageClient();
      const objectPath = `${student.institutionId}/students/${student.id}/${crypto.randomUUID()}.${detected.ext}`;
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
          avatarUrl = publicUrlData.publicUrl;
        }
      }
    } catch {
      // Fall back to bounded data URL when object storage is unavailable in local dev
    }

    if (!avatarUrl) {
      if (buffer.length > 512 * 1024) {
        return NextResponse.json(
          {
            success: false,
            error: "Object storage is unavailable; please upload an image under 512 KB.",
          },
          { status: 413 },
        );
      }
      avatarUrl = `data:${detected.contentType};base64,${buffer.toString("base64")}`;
    }

    await db.user.update({
      where: { id: student.userId },
      data: { avatarUrl },
    });

    return NextResponse.json({
      success: true,
      data: { avatarUrl },
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || "Failed to upload photo." },
      { status: getAuthErrorStatus(err) ?? 500 },
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const session = await requireAuth(req);
    const url = new URL(req.url);
    const requestedStudentId =
      url.searchParams.get("studentId") || session.studentId || session.activeChildId;

    if (!requestedStudentId) {
      return NextResponse.json(
        { success: false, error: "Missing student ID." },
        { status: 400 },
      );
    }

    const { studentId } = await authorizeStudentOrParentAccess(
      session,
      requestedStudentId,
    );

    const student = await db.student.findFirst({
      where: { id: studentId, institutionId: session.institutionId },
      select: { id: true, userId: true },
    });

    if (!student || !student.userId) {
      return NextResponse.json(
        { success: false, error: "Student user account not found." },
        { status: 404 },
      );
    }

    await db.user.update({
      where: { id: student.userId },
      data: { avatarUrl: null },
    });

    return NextResponse.json({
      success: true,
      data: { avatarUrl: null },
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || "Failed to remove photo." },
      { status: getAuthErrorStatus(err) ?? 500 },
    );
  }
}
