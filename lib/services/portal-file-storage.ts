import crypto from "node:crypto"
import fs from "node:fs/promises"
import path from "node:path"
import { isSupabaseConfigured } from "@/lib/supabase/config"
import { uploadCourseMaterialFile as uploadToSupabase } from "@/lib/supabase/storage"

export const LOCAL_UPLOAD_ROOT = path.resolve(process.cwd(), "data", "uploads")
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const ALLOWED_PORTAL_FILE_EXTENSIONS = new Set([
  "pdf",
  "doc",
  "docx",
  "ppt",
  "pptx",
  "xls",
  "xlsx",
  "mp4",
  "png",
  "jpg",
  "jpeg",
  "txt",
  "md",
  "zip",
])

export function formatBytesLabel(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB"
  const mb = bytes / (1024 * 1024)
  if (mb < 0.1) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${mb.toFixed(2)} MB`
}

export function sanitizeStorageSegment(value: string, fallback = "file"): string {
  const cleaned = value.replace(/[^a-zA-Z0-9._-]/g, "_").replace(/_+/g, "_")
  return cleaned || fallback
}

export function getContentTypeForFilename(filename: string): string {
  const ext = filename.split(".").pop()?.toLowerCase()
  switch (ext) {
    case "pdf":
      return "application/pdf"
    case "doc":
      return "application/msword"
    case "docx":
      return "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    case "ppt":
      return "application/vnd.ms-powerpoint"
    case "pptx":
      return "application/vnd.openxmlformats-officedocument.presentationml.presentation"
    case "xls":
      return "application/vnd.ms-excel"
    case "xlsx":
      return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    case "mp4":
      return "video/mp4"
    case "png":
      return "image/png"
    case "jpg":
    case "jpeg":
      return "image/jpeg"
    case "webp":
      return "image/webp"
    case "txt":
      return "text/plain; charset=utf-8"
    case "md":
      return "text/markdown; charset=utf-8"
    case "zip":
      return "application/zip"
    default:
      return "application/octet-stream"
  }
}

export async function storePortalFile(params: {
  buffer: Buffer
  filename: string
  contentType?: string
  institutionId: string
  folder: "materials" | "assignments" | "submissions" | "documents"
}): Promise<{ publicUrl: string; filePath: string; fileSizeLabel: string }> {
  const fileSizeLabel = formatBytesLabel(params.buffer.byteLength)

  if (isSupabaseConfigured() && UUID_REGEX.test(params.institutionId)) {
    const uploaded = await uploadToSupabase({
      file: params.buffer,
      filename: params.filename,
      contentType: params.contentType,
      institutionId: params.institutionId,
      folder: params.folder,
    })
    return {
      publicUrl: uploaded.publicUrl,
      filePath: uploaded.filePath,
      fileSizeLabel: uploaded.fileSizeLabel || fileSizeLabel,
    }
  }

  const sanitizedInst = sanitizeStorageSegment(params.institutionId, "inst")
  const sanitizedName = sanitizeStorageSegment(params.filename, "upload.bin")
  const entropy = crypto.randomUUID().replace(/-/g, "").slice(0, 12)
  const relativeKey = `${sanitizedInst}/${params.folder}/${Date.now()}_${entropy}_${sanitizedName}`
  const targetPath = path.resolve(LOCAL_UPLOAD_ROOT, relativeKey)

  if (!targetPath.startsWith(LOCAL_UPLOAD_ROOT + path.sep)) {
    throw new Error("Invalid file storage path.")
  }

  await fs.mkdir(path.dirname(targetPath), { recursive: true })
  await fs.writeFile(targetPath, params.buffer)

  return {
    publicUrl: `/api/shared/files?key=${encodeURIComponent(relativeKey)}`,
    filePath: relativeKey,
    fileSizeLabel,
  }
}
