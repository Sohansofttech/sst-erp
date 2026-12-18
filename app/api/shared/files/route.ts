import fs from "node:fs/promises"
import path from "node:path"
import { NextRequest, NextResponse } from "next/server"
import { getSession, requireAuth } from "@/lib/auth/session"
import { getTeacherSessionToken, verifyTeacherSession } from "@/lib/auth/teacher-session"
import { assertStudentPasswordChanged } from "@/lib/security/authorize"
import { isSchoolInstitutionId } from "@/lib/security/school-gate"
import db from "@/lib/db"
import {
  ALLOWED_PORTAL_FILE_EXTENSIONS,
  getContentTypeForFilename,
  LOCAL_UPLOAD_ROOT,
  sanitizeStorageSegment,
  storePortalFile,
} from "@/lib/services/portal-file-storage"

const MAX_UPLOAD_BYTES = 15 * 1024 * 1024 // 15MB

async function resolveCallerContext(req: NextRequest): Promise<{
  institutionId: string
  role: string
  userId: string
  studentId?: string | null
  guardianId?: string | null
  isStudent: boolean
} | null> {
  const teacherToken = await getTeacherSessionToken(req)
  if (teacherToken) {
    const teacherPayload = await verifyTeacherSession(teacherToken)
    if (teacherPayload) {
      return {
        institutionId: teacherPayload.institutionId,
        role: teacherPayload.activeRole || "TEACHER",
        userId: teacherPayload.userId,
        isStudent: false,
      }
    }
  }

  const session = await getSession(req).catch(() => null)
  if (!session) return null
  if ((session.role || "").toUpperCase() === "STUDENT") {
    assertStudentPasswordChanged(session)
  }
  return {
    institutionId: session.institutionId || "",
    role: session.role || "",
    userId: session.userId,
    studentId: session.studentId || null,
    guardianId: session.guardianId || null,
    isStudent: (session.role || "").toUpperCase() === "STUDENT",
  }
}

export async function POST(req: NextRequest) {
  try {
    const caller = await resolveCallerContext(req)
    if (!caller || !caller.institutionId) {
      return NextResponse.json(
        { success: false, error: "Authentication required to upload files." },
        { status: 401 }
      )
    }

    const formData = await req.formData()
    const file = formData.get("file")
    if (!(file instanceof File)) {
      return NextResponse.json(
        { success: false, error: "A file attachment is required." },
        { status: 400 }
      )
    }

    const isSchool = await isSchoolInstitutionId(caller.institutionId)
    const requestedFolder = String(formData.get("folder") || "materials")
    const folder: "materials" | "assignments" | "submissions" | "documents" =
      caller.isStudent
        ? "submissions"
        : requestedFolder === "assignments"
          ? "assignments"
          : requestedFolder === "submissions"
            ? "submissions"
            : isSchool && requestedFolder === "documents"
              ? "documents"
              : "materials"

    const filename = file.name || "upload"
    const ext = filename.split(".").pop()?.toLowerCase() || ""
    if (!ALLOWED_PORTAL_FILE_EXTENSIONS.has(ext)) {
      return NextResponse.json(
        {
          success: false,
          error: `Unsupported file type '.${ext}'. Allowed: ${Array.from(ALLOWED_PORTAL_FILE_EXTENSIONS).join(", ")}`,
        },
        { status: 400 }
      )
    }

    if (file.size <= 0 || file.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json(
        { success: false, error: "File size must be between 1 byte and 15 MB." },
        { status: 400 }
      )
    }

    const arrayBuffer = await file.arrayBuffer()
    const buffer = Buffer.from(arrayBuffer)

    const stored = await storePortalFile({
      buffer,
      filename,
      contentType: file.type || undefined,
      institutionId: caller.institutionId,
      folder,
    })

    return NextResponse.json({
      success: true,
      data: {
        fileUrl: stored.publicUrl,
        filePath: stored.filePath,
        fileName: filename,
        fileSizeLabel: stored.fileSizeLabel,
        fileSizeBytes: buffer.byteLength,
      },
    })
  } catch (err: any) {
    const status = err?.name === "ForbiddenError" ? 403 : err?.statusCode || 500
    return NextResponse.json(
      { success: false, error: err?.message || "File upload failed." },
      { status }
    )
  }
}

export async function GET(req: NextRequest) {
  try {
    let caller = await resolveCallerContext(req)
    if (!caller) {
      const session = await requireAuth(req).catch(() => null)
      if (session?.institutionId) {
        caller = {
          institutionId: session.institutionId,
          role: session.role || "",
          userId: session.userId,
          studentId: session.studentId || null,
          guardianId: session.guardianId || null,
          isStudent: (session.role || "").toUpperCase() === "STUDENT",
        }
      }
    }

    if (!caller || !caller.institutionId) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
    }

    const key = req.nextUrl.searchParams.get("key") || ""
    const sanitizedInst = sanitizeStorageSegment(caller.institutionId, "inst")
    if (!key || (!key.startsWith(`${sanitizedInst}/`) && !key.startsWith(`${caller.institutionId}/`))) {
      return NextResponse.json({ success: false, error: "Forbidden file access." }, { status: 403 })
    }

    const isSchool = await isSchoolInstitutionId(caller.institutionId)
    const callerRole = caller.role.toUpperCase()
    const encodedKey = encodeURIComponent(key)
    if (callerRole === "STUDENT" || callerRole === "PARENT" || callerRole === "GUARDIAN") {
      if (isSchool && key.includes("/materials/")) {
        const material = await db.lmsCourseMaterial.findFirst({
          where: {
            institutionId: caller.institutionId,
            OR: [
              { fileUrl: { contains: key } },
              { fileUrl: { contains: encodedKey } },
            ],
          },
          select: { id: true, allowDownload: true },
        })
        if (material && material.allowDownload === false) {
          return NextResponse.json(
            { success: false, error: "Downloads are disabled for this study material." },
            { status: 403 }
          )
        }
      }

      if (key.includes("/submissions/") || (isSchool && key.includes("/documents/"))) {
        let allowedStudentIds: string[] = []
        if (callerRole === "STUDENT") {
          const st = caller.studentId
            ? { id: caller.studentId }
            : await db.student.findFirst({
                where: { institutionId: caller.institutionId, userId: caller.userId },
                select: { id: true },
              })
          if (st?.id) allowedStudentIds = [st.id]
        } else {
          const links = await db.guardianLink.findMany({
            where: {
              institutionId: caller.institutionId,
              isVerified: true,
              canAccessPortal: true,
              guardianAccount: { userId: caller.userId },
            },
            select: { studentId: true },
          })
          allowedStudentIds = links.map((l) => l.studentId)
        }

        if (allowedStudentIds.length === 0) {
          return NextResponse.json({ success: false, error: "Forbidden file access." }, { status: 403 })
        }

        const [ownedSubmission, ownedDocument] = await Promise.all([
          db.assignmentSubmission.findFirst({
            where: {
              institutionId: caller.institutionId,
              studentId: { in: allowedStudentIds },
              OR: [
                { fileUrl: { contains: key } },
                { fileUrl: { contains: encodedKey } },
              ],
            },
            select: { id: true },
          }),
          isSchool
            ? db.studentDocument.findFirst({
                where: {
                  institutionId: caller.institutionId,
                  studentId: { in: allowedStudentIds },
                  OR: [
                    { fileUrl: { contains: key } },
                    { fileUrl: { contains: encodedKey } },
                  ],
                },
                select: { id: true },
              })
            : Promise.resolve(null),
        ])
        if (!ownedSubmission && !ownedDocument) {
          return NextResponse.json({ success: false, error: "Forbidden file access." }, { status: 403 })
        }
      }
    }

    const resolvedPath = path.resolve(LOCAL_UPLOAD_ROOT, key)
    if (!resolvedPath.startsWith(LOCAL_UPLOAD_ROOT + path.sep)) {
      return NextResponse.json({ success: false, error: "Invalid file path." }, { status: 400 })
    }

    const data = await fs.readFile(resolvedPath).catch(() => null)
    if (!data) {
      return NextResponse.json({ success: false, error: "File not found." }, { status: 404 })
    }

    const downloadName = path.basename(resolvedPath).replace(/^\d+_/, "")
    return new NextResponse(data, {
      status: 200,
      headers: {
        "Content-Type": getContentTypeForFilename(downloadName),
        "Content-Disposition": `inline; filename="${downloadName.replace(/"/g, "")}"`,
        "Cache-Control": "private, max-age=300",
      },
    })
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || "Could not retrieve file." },
      { status: err?.name === "ForbiddenError" ? 403 : 500 }
    )
  }
}
