import crypto from "node:crypto"
import fs from "node:fs/promises"
import path from "node:path"
import { NextRequest, NextResponse } from "next/server"
import {
  getTeacherSession,
  invalidateTeacherSessionCache,
  TeacherAuthError,
} from "@/lib/auth/teacher-session"
import { prisma } from "@/lib/prisma"
import {
  LOCAL_UPLOAD_ROOT,
  sanitizeStorageSegment,
} from "@/lib/services/portal-file-storage"
import { isSupabaseConfigured } from "@/lib/supabase/config"

const MAX_PHOTO_BYTES = 2 * 1024 * 1024
const AVATAR_BUCKET = process.env.SUPABASE_BRANDING_BUCKET || "course-materials"

function detectImageType(
  buffer: Buffer
): { ext: "png" | "jpg" | "webp"; contentType: string } | null {
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return { ext: "png", contentType: "image/png" }
  }
  if (
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return { ext: "jpg", contentType: "image/jpeg" }
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return { ext: "webp", contentType: "image/webp" }
  }
  return null
}

function resolveErrorStatus(err: unknown): number {
  if (err instanceof TeacherAuthError) return err.status
  if (err && typeof err === "object" && "status" in err) {
    const status = (err as { status?: unknown }).status
    if (typeof status === "number") return status
  }
  return 500
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params
    const session = await getTeacherSession(slug)
    if (!session) {
      return NextResponse.json(
        { success: false, error: "Authentication required." },
        { status: 401 }
      )
    }

    const formData = await req.formData()
    const file = formData.get("file")

    if (!(file instanceof File)) {
      return NextResponse.json(
        { success: false, error: "Please select a PNG, JPEG, or WebP photo." },
        { status: 400 }
      )
    }

    if (file.size === 0 || file.size > MAX_PHOTO_BYTES) {
      return NextResponse.json(
        { success: false, error: "Photo must be between 1 byte and 2 MB." },
        { status: 413 }
      )
    }

    const buffer = Buffer.from(await file.arrayBuffer())
    const detected = detectImageType(buffer)
    if (!detected) {
      return NextResponse.json(
        {
          success: false,
          error: "Only valid PNG, JPEG, or WebP images are supported.",
        },
        { status: 415 }
      )
    }

    const institutionId = session.institution.id
    const teacherId = session.teacher.id
    const userId = session.user.id
    let avatarUrl: string | null = null

    if (isSupabaseConfigured()) {
      try {
        const { getSupabaseStorageClient } = await import("@/lib/supabase/storage")
        const storageClient = getSupabaseStorageClient()
        const objectPath = `${institutionId}/teachers/${teacherId}/${crypto.randomUUID()}.${detected.ext}`
        const { error: uploadError } = await storageClient.storage
          .from(AVATAR_BUCKET)
          .upload(objectPath, buffer, {
            contentType: detected.contentType,
            upsert: false,
          })

        if (!uploadError) {
          const { data: publicUrlData } = storageClient.storage
            .from(AVATAR_BUCKET)
            .getPublicUrl(objectPath)
          if (publicUrlData?.publicUrl) {
            avatarUrl = publicUrlData.publicUrl
          }
        }
      } catch {
        // Fall back to tenant-scoped local file storage when object storage is unavailable in dev
      }
    }

    if (!avatarUrl) {
      try {
        const sanitizedInst = sanitizeStorageSegment(institutionId, "inst")
        const sanitizedTeacher = sanitizeStorageSegment(teacherId, "teacher")
        const relativeKey = `${sanitizedInst}/avatars/${sanitizedTeacher}/${crypto.randomUUID()}.${detected.ext}`
        const targetPath = path.resolve(LOCAL_UPLOAD_ROOT, relativeKey)
        if (!targetPath.startsWith(LOCAL_UPLOAD_ROOT + path.sep)) {
          throw new Error("Invalid avatar storage path.")
        }
        await fs.mkdir(path.dirname(targetPath), { recursive: true })
        await fs.writeFile(targetPath, buffer)
        avatarUrl = `/api/shared/files?key=${encodeURIComponent(relativeKey)}`
      } catch {
        if (buffer.length > 512 * 1024) {
          return NextResponse.json(
            {
              success: false,
              error:
                "Storage is unavailable; please upload an image under 512 KB.",
            },
            { status: 413 }
          )
        }
        avatarUrl = `data:${detected.contentType};base64,${buffer.toString("base64")}`
      }
    }

    const updated = await prisma.users.updateMany({
      where: { id: userId, institutionId },
      data: { avatarUrl, updatedAt: new Date() },
    })

    if (!updated.count) {
      return NextResponse.json(
        { success: false, error: "Teacher user account not found." },
        { status: 404 }
      )
    }

    invalidateTeacherSessionCache(institutionId)

    return NextResponse.json({
      success: true,
      data: { avatarUrl },
    })
  } catch (err: unknown) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : "Failed to upload photo.",
      },
      { status: resolveErrorStatus(err) }
    )
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params
    const session = await getTeacherSession(slug)
    if (!session) {
      return NextResponse.json(
        { success: false, error: "Authentication required." },
        { status: 401 }
      )
    }

    const institutionId = session.institution.id
    const userId = session.user.id

    const updated = await prisma.users.updateMany({
      where: { id: userId, institutionId },
      data: { avatarUrl: null, updatedAt: new Date() },
    })

    if (!updated.count) {
      return NextResponse.json(
        { success: false, error: "Teacher user account not found." },
        { status: 404 }
      )
    }

    invalidateTeacherSessionCache(institutionId)

    return NextResponse.json({
      success: true,
      data: { avatarUrl: null },
    })
  } catch (err: unknown) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : "Failed to remove photo.",
      },
      { status: resolveErrorStatus(err) }
    )
  }
}
