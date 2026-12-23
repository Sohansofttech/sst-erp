import fs from "fs/promises";
import path from "path";
import db from "@/lib/db";
import { hasAdmissionApplicationDepartmentColumn } from "@/lib/services/department-compat";
import {
  getContentTypeForFilename,
  LOCAL_UPLOAD_ROOT,
  storePortalFile,
} from "@/lib/services/portal-file-storage";
import { COURSE_MATERIALS_BUCKET, supabaseStorage } from "@/lib/supabase/storage";
import type {
  AdmissionApplicationDocumentStatus,
  AdmissionDocumentVerificationStatus,
  DocumentSubmissionStatus,
} from "@/types/institution";

export const STANDARD_ADMISSION_DOCUMENT_NAMES = [
  "10th Grade Marksheet",
  "12th Grade Marksheet",
  "Transfer Certificate (TC)",
  "Aadhaar Card / ID Proof",
] as const;

export const MAX_ADMISSION_DOC_FILE_BYTES = 15 * 1024 * 1024;
export const ALLOWED_ADMISSION_DOC_EXTENSIONS = new Set([
  ".pdf",
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".doc",
  ".docx",
  ".txt",
]);

export interface StoredAdmissionDocument {
  id: string;
  documentName: string;
  isSubmitted: boolean;
  verificationStatus: AdmissionDocumentVerificationStatus;
  rejectionReason: string | null;
  verifiedByUserId: string | null;
  verifiedByName: string | null;
  verifiedAt: string | null;
  uploadedAt: string | null;
  uploadedByUserId: string | null;
  fileKey: string | null;
  fileName: string | null;
  mimeType: string | null;
  fileSizeBytes: number | null;
}

export function buildAdmissionDocsSettingKey(institutionId: string, applicationId: string) {
  return `admission_documents:${institutionId}:${applicationId}`;
}

async function getLegacyAdmissionApplicationColumns(client: any = db): Promise<Set<string>> {
  try {
    const rows: Array<{ columnName: string }> = await client.$queryRaw`
      SELECT column_name AS "columnName"
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'admission_applications'
        AND column_name IN ('documentsJson', 'reviewedByUserId', 'reviewedAt', 'remarks')
    `;
    return new Set(rows.map((row) => row.columnName));
  } catch {
    return new Set();
  }
}

export function slugifyAdmissionDocumentId(nameOrId: string, fallbackIndex = 0): string {
  const cleaned = String(nameOrId || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned || `document-${fallbackIndex + 1}`;
}

export function createDocumentServiceError(message: string, statusCode: number): Error & { statusCode: number } {
  const err = new Error(message) as Error & { statusCode: number };
  err.statusCode = statusCode;
  return err;
}

function normalizeVerificationStatus(
  rawStatus: unknown,
  isSubmitted: boolean,
  legacyVerifiedAt?: unknown
): AdmissionDocumentVerificationStatus {
  if (!isSubmitted) {
    return "PENDING";
  }
  const upper = String(rawStatus || "").trim().toUpperCase();
  if (upper === "VERIFIED") return "VERIFIED";
  if (upper === "REJECTED") return "REJECTED";
  if (upper === "PENDING") return "PENDING";
  if (typeof legacyVerifiedAt === "string" && legacyVerifiedAt.trim().length > 0 && rawStatus === undefined) {
    // Only honor explicit legacy timestamps when verificationStatus wasn't set
    return "VERIFIED";
  }
  return "PENDING";
}

export function normalizeStoredDocumentList(rawList: unknown): StoredAdmissionDocument[] {
  const source = Array.isArray(rawList) && rawList.length > 0
    ? rawList
    : STANDARD_ADMISSION_DOCUMENT_NAMES.map((name) => ({
        documentName: name,
        isSubmitted: false,
      }));

  const seenIds = new Set<string>();
  return source.map((entry: any, idx: number) => {
    const documentName = String(entry?.documentName || STANDARD_ADMISSION_DOCUMENT_NAMES[idx] || `Document ${idx + 1}`).trim();
    const baseId = String(entry?.id || "").trim() || slugifyAdmissionDocumentId(documentName, idx);
    let docId = baseId;
    if (seenIds.has(docId)) {
      docId = `${baseId}-${idx + 1}`;
    }
    seenIds.add(docId);

    const isSubmitted = Boolean(entry?.isSubmitted || entry?.fileKey);
    const verificationStatus = normalizeVerificationStatus(
      entry?.verificationStatus,
      isSubmitted,
      entry?.verifiedAt
    );

    const verifiedAt =
      verificationStatus === "VERIFIED" || verificationStatus === "REJECTED"
        ? entry?.verifiedAt
          ? String(entry.verifiedAt)
          : null
        : null;

    return {
      id: docId,
      documentName,
      isSubmitted,
      verificationStatus,
      rejectionReason:
        verificationStatus === "REJECTED" && entry?.rejectionReason
          ? String(entry.rejectionReason).trim() || null
          : null,
      verifiedByUserId:
        verificationStatus === "VERIFIED" || verificationStatus === "REJECTED"
          ? entry?.verifiedByUserId
            ? String(entry.verifiedByUserId)
            : null
          : null,
      verifiedByName:
        verificationStatus === "VERIFIED" || verificationStatus === "REJECTED"
          ? entry?.verifiedByName
            ? String(entry.verifiedByName)
            : null
          : null,
      verifiedAt,
      uploadedAt: entry?.uploadedAt ? String(entry.uploadedAt) : null,
      uploadedByUserId: entry?.uploadedByUserId ? String(entry.uploadedByUserId) : null,
      fileKey: entry?.fileKey ? String(entry.fileKey) : null,
      fileName: entry?.fileName ? String(entry.fileName) : null,
      mimeType: entry?.mimeType ? String(entry.mimeType) : null,
      fileSizeBytes:
        typeof entry?.fileSizeBytes === "number" && Number.isFinite(entry.fileSizeBytes)
          ? entry.fileSizeBytes
          : null,
    };
  });
}

export function computeApplicationDocumentStatus(
  docs: StoredAdmissionDocument[]
): AdmissionApplicationDocumentStatus {
  if (!Array.isArray(docs) || docs.length === 0) {
    return "PENDING";
  }
  const hasRejected = docs.some((d) => d.isSubmitted && d.verificationStatus === "REJECTED");
  if (hasRejected) {
    return "REJECTED";
  }
  const verifiedCount = docs.filter((d) => d.isSubmitted && d.verificationStatus === "VERIFIED").length;
  if (verifiedCount === docs.length) {
    return "VERIFIED";
  }
  if (verifiedCount > 0) {
    return "PARTIALLY_VERIFIED";
  }
  return "PENDING";
}

export function toClientAdmissionDocument(
  doc: StoredAdmissionDocument,
  applicationId: string
): DocumentSubmissionStatus {
  const hasFile = Boolean(doc.fileKey);
  const encodedAppId = encodeURIComponent(applicationId);
  const encodedDocId = encodeURIComponent(doc.id);
  return {
    id: doc.id,
    documentName: doc.documentName,
    isSubmitted: doc.isSubmitted,
    verificationStatus: doc.verificationStatus,
    rejectionReason: doc.rejectionReason ?? undefined,
    verifiedByUserId: doc.verifiedByUserId ?? undefined,
    verifiedByName: doc.verifiedByName ?? undefined,
    verifiedAt: doc.verifiedAt ?? undefined,
    uploadedAt: doc.uploadedAt ?? undefined,
    fileName: doc.fileName ?? undefined,
    mimeType: doc.mimeType ?? undefined,
    fileSizeBytes: doc.fileSizeBytes ?? undefined,
    hasFile,
    previewUrl: hasFile
      ? `/api/admin/admissions/documents?applicationId=${encodedAppId}&docId=${encodedDocId}&mode=preview`
      : undefined,
    downloadUrl: hasFile
      ? `/api/admin/admissions/documents?applicationId=${encodedAppId}&docId=${encodedDocId}&mode=download`
      : undefined,
  };
}

export function toClientAdmissionDocumentList(
  docs: StoredAdmissionDocument[],
  applicationId: string
): DocumentSubmissionStatus[] {
  return docs.map((doc) => toClientAdmissionDocument(doc, applicationId));
}

async function resolveActorDisplayName(actorUserId?: string | null): Promise<string | null> {
  if (!actorUserId || actorUserId === "admin") return "Institution Admin";
  try {
    const user = await db.user.findUnique({
      where: { id: actorUserId },
      select: { fullName: true, name: true, email: true },
    });
    if (!user) return null;
    const fullName = String(user.fullName || user.name || "").trim();
    return fullName || user.email || null;
  } catch {
    return null;
  }
}

export async function assertAdmissionApplicationAccess(
  institutionId: string,
  applicationId: string,
  activeDivisionId?: string
) {
  if (!applicationId || !applicationId.trim()) {
    throw createDocumentServiceError("Application id is required.", 400);
  }
  const hasDeptColumn = await hasAdmissionApplicationDepartmentColumn().catch(() => false);
  const app = hasDeptColumn
    ? await db.admissionApplication.findFirst({
        where: { id: applicationId, institutionId },
        select: {
          id: true,
          institutionId: true,
          applicationNumber: true,
          fullName: true,
          documentStatus: true,
          courseId: true,
          departmentId: true,
          course: { select: { divisionId: true } },
          department: { select: { divisionId: true } },
        },
      })
    : await db.admissionApplication.findFirst({
        where: { id: applicationId, institutionId },
        select: {
          id: true,
          institutionId: true,
          applicationNumber: true,
          fullName: true,
          documentStatus: true,
          courseId: true,
          course: { select: { divisionId: true } },
        },
      });

  if (!app) {
    throw createDocumentServiceError("Admission application not found or access denied.", 404);
  }

  if (activeDivisionId) {
    const appDivisionId = (app as any).course?.divisionId || (app as any).department?.divisionId || null;
    if (appDivisionId && appDivisionId !== activeDivisionId) {
      throw createDocumentServiceError(
        "Admission application belongs to another division.",
        403
      );
    }
  }

  return app;
}

export async function getStoredAdmissionDocumentsMap(
  institutionId: string
): Promise<Map<string, StoredAdmissionDocument[]>> {
  const prefix = `admission_documents:${institutionId}:`;
  const rows = await db.platformSetting
    .findMany({
      where: {
        key: { startsWith: prefix },
      },
      select: { key: true, value: true },
    })
    .catch(() => []);

  const map = new Map<string, StoredAdmissionDocument[]>();
  for (const row of rows) {
    const appId = row.key.slice(prefix.length);
    if (!appId || row.value == null) continue;
    try {
      const parsed = typeof row.value === "string" ? JSON.parse(row.value) : row.value;
      map.set(appId, normalizeStoredDocumentList(parsed));
    } catch {
      // Ignore corrupt payload safely
    }
  }

  // Older schemas stored document metadata on admission_applications. Keep
  // that fallback only when the column is actually present; current schemas
  // use PlatformSetting and should not issue invalid-column SQL.
  const legacyColumns = await getLegacyAdmissionApplicationColumns();
  if (legacyColumns.has("documentsJson")) {
    try {
      const legacyRows = await db.$queryRaw<Array<{ id: string; documentsJson: unknown }>>`
        SELECT id, "documentsJson"
        FROM public.admission_applications
        WHERE "institutionId" = ${institutionId}
      `;
      for (const row of legacyRows) {
        if (!row.id || row.documentsJson == null || map.has(row.id)) continue;
        try {
          const parsed =
            typeof row.documentsJson === "string"
              ? JSON.parse(row.documentsJson)
              : row.documentsJson;
          map.set(row.id, normalizeStoredDocumentList(parsed));
        } catch {
          // Ignore corrupt legacy payloads without affecting canonical settings.
        }
      }
    } catch {
      // Legacy reads are best-effort; PlatformSetting remains canonical.
    }
  }

  return map;
}

export async function getStoredApplicationDocuments(
  institutionId: string,
  applicationId: string,
  txClient: any = db
): Promise<StoredAdmissionDocument[]> {
  const setting = await txClient.platformSetting
    .findUnique({
      where: { key: buildAdmissionDocsSettingKey(institutionId, applicationId) },
      select: { value: true },
    })
    .catch(() => null);

  if (setting?.value != null) {
    try {
      const parsed = typeof setting.value === "string" ? JSON.parse(setting.value) : setting.value;
      return normalizeStoredDocumentList(parsed);
    } catch {
      // Fall back below
    }
  }

  // Fallback to legacy optional documentsJson only when the physical column
  // exists. This preserves old payloads without querying a missing column.
  const legacyColumns = await getLegacyAdmissionApplicationColumns(txClient);
  if (legacyColumns.has("documentsJson")) {
    try {
      const rawRows = await txClient.$queryRaw<any[]>`
        SELECT "documentsJson" FROM public.admission_applications
        WHERE id = ${applicationId} AND "institutionId" = ${institutionId}
        LIMIT 1
      `;
      const rawJson = rawRows?.[0]?.documentsJson;
      if (rawJson) {
        const parsed = typeof rawJson === "string" ? JSON.parse(rawJson) : rawJson;
        return normalizeStoredDocumentList(parsed);
      }
    } catch {
      // Ignore malformed or inaccessible legacy payloads.
    }
  }

  return normalizeStoredDocumentList(null);
}

async function persistDocumentsTransactional(
  tx: any,
  institutionId: string,
  applicationId: string,
  docs: StoredAdmissionDocument[],
  documentStatus: AdmissionApplicationDocumentStatus
) {
  await tx.platformSetting.upsert({
    where: { key: buildAdmissionDocsSettingKey(institutionId, applicationId) },
    create: {
      key: buildAdmissionDocsSettingKey(institutionId, applicationId),
      value: docs,
      description: `Admission application document checklist and verification status for ${applicationId}`,
    },
    update: {
      value: docs,
    },
  });

  await tx.admissionApplication.updateMany({
    where: { id: applicationId, institutionId },
    data: { documentStatus },
  });
}

async function bestEffortSyncLegacyDocumentsColumns(
  institutionId: string,
  applicationId: string,
  docs: StoredAdmissionDocument[],
  actorUserId?: string,
  remarks?: string
) {
  const clientSafeJson = JSON.stringify(toClientAdmissionDocumentList(docs, applicationId));
  try {
    const columns = await getLegacyAdmissionApplicationColumns();

    if (columns.has("documentsJson")) {
      await db.$executeRaw`
        UPDATE public.admission_applications
        SET "documentsJson" = ${clientSafeJson}
        WHERE id = ${applicationId} AND "institutionId" = ${institutionId}
      `;
    }
    if (columns.has("reviewedByUserId")) {
      await db.$executeRaw`
        UPDATE public.admission_applications
        SET "reviewedByUserId" = ${actorUserId || null}
        WHERE id = ${applicationId} AND "institutionId" = ${institutionId}
      `;
    }
    if (columns.has("reviewedAt")) {
      await db.$executeRaw`
        UPDATE public.admission_applications
        SET "reviewedAt" = NOW()
        WHERE id = ${applicationId} AND "institutionId" = ${institutionId}
      `;
    }
    if (remarks !== undefined && columns.has("remarks")) {
      await db.$executeRaw`
        UPDATE public.admission_applications
        SET remarks = ${remarks}
        WHERE id = ${applicationId} AND "institutionId" = ${institutionId}
      `;
    }
  } catch {
    // Legacy metadata is best-effort. PlatformSetting and Prisma documentStatus
    // are canonical and have already been saved transactionally.
  }
}

export async function recordAdmissionDocAuditLog(
  tx: any,
  params: {
    institutionId: string;
    userId: string;
    action: string;
    entityId: string;
    newValuesJson: string;
  }
) {
  try {
    await tx.auditLog.create({
      data: {
        institutionId: params.institutionId,
        userId: params.userId,
        action: params.action,
        entityType: "ADMISSION_APPLICATION",
        entityId: params.entityId,
        newValuesJson: params.newValuesJson,
      },
    });
  } catch (err) {
    console.warn("[admission-documents] auditLog create failed:", (err as Error)?.message);
  }
}

export async function syncApplicationChecklistFromSubmission(
  institutionId: string,
  applicationId: string,
  submittedDocsInput: unknown,
  opts?: { preserveExistingVerification?: boolean }
) {
  const existing = await getStoredApplicationDocuments(institutionId, applicationId);
  const existingById = new Map(existing.map((d) => [d.id, d]));
  const existingByName = new Map(existing.map((d) => [d.documentName.toLowerCase(), d]));

  const rawList = Array.isArray(submittedDocsInput) && submittedDocsInput.length > 0
    ? submittedDocsInput
    : existing;

  const merged: StoredAdmissionDocument[] = rawList.map((entry: any, idx: number) => {
    const documentName = String(entry?.documentName || STANDARD_ADMISSION_DOCUMENT_NAMES[idx] || `Document ${idx + 1}`).trim();
    const candidateId = String(entry?.id || "").trim() || slugifyAdmissionDocumentId(documentName, idx);
    const prev = existingById.get(candidateId) || existingByName.get(documentName.toLowerCase());
    const hasExistingFile = Boolean(prev?.fileKey);
    const isSubmitted = Boolean(entry?.isSubmitted || hasExistingFile);
    const preserve = opts?.preserveExistingVerification !== false && prev && prev.isSubmitted && isSubmitted;

    return {
      id: prev?.id || candidateId,
      documentName,
      isSubmitted,
      verificationStatus: preserve ? prev.verificationStatus : "PENDING",
      rejectionReason: preserve ? prev.rejectionReason : null,
      verifiedByUserId: preserve ? prev.verifiedByUserId : null,
      verifiedByName: preserve ? prev.verifiedByName : null,
      verifiedAt: preserve ? prev.verifiedAt : null,
      uploadedAt: prev?.uploadedAt ?? null,
      uploadedByUserId: prev?.uploadedByUserId ?? null,
      fileKey: prev?.fileKey ?? null,
      fileName: prev?.fileName ?? null,
      mimeType: prev?.mimeType ?? null,
      fileSizeBytes: prev?.fileSizeBytes ?? null,
    };
  });

  const documentStatus = computeApplicationDocumentStatus(merged);
  await db.$transaction(async (tx) => {
    await persistDocumentsTransactional(tx, institutionId, applicationId, merged, documentStatus);
  });
  await bestEffortSyncLegacyDocumentsColumns(institutionId, applicationId, merged);

  return {
    documentStatus,
    documents: toClientAdmissionDocumentList(merged, applicationId),
  };
}

export async function getAdmissionDocumentsDetails(params: {
  institutionId: string;
  applicationId: string;
  activeDivisionId?: string;
}) {
  const app = await assertAdmissionApplicationAccess(
    params.institutionId,
    params.applicationId,
    params.activeDivisionId
  );
  const docs = await getStoredApplicationDocuments(params.institutionId, params.applicationId);
  const documentStatus = computeApplicationDocumentStatus(docs);
  return {
    applicationId: app.id,
    applicationNumber: app.applicationNumber,
    applicantFullName: app.fullName,
    documentStatus,
    documents: toClientAdmissionDocumentList(docs, app.id),
  };
}

export async function uploadAdmissionDocumentFile(params: {
  institutionId: string;
  applicationId: string;
  docId?: string;
  documentName?: string;
  fileName: string;
  contentType?: string;
  buffer: Buffer;
  actorUserId: string;
  activeDivisionId?: string;
}) {
  const app = await assertAdmissionApplicationAccess(
    params.institutionId,
    params.applicationId,
    params.activeDivisionId
  );

  if (!params.buffer || params.buffer.byteLength === 0) {
    throw createDocumentServiceError("Uploaded file is empty.", 400);
  }
  if (params.buffer.byteLength > MAX_ADMISSION_DOC_FILE_BYTES) {
    throw createDocumentServiceError("Document file size must be 15 MB or smaller.", 400);
  }

  const ext = path.extname(params.fileName || "").toLowerCase();
  if (!ALLOWED_ADMISSION_DOC_EXTENSIONS.has(ext)) {
    throw createDocumentServiceError(
      "Unsupported file type. Allowed formats: PDF, PNG, JPG, JPEG, WEBP, DOC, DOCX, TXT.",
      400
    );
  }

  const safeContentType =
    params.contentType && params.contentType !== "application/octet-stream"
      ? params.contentType
      : getContentTypeForFilename(params.fileName);

  const stored = await storePortalFile({
    buffer: params.buffer,
    filename: params.fileName,
    contentType: safeContentType,
    institutionId: params.institutionId,
    folder: "documents",
  });

  const nowIso = new Date().toISOString();
  const result = await db.$transaction(async (tx) => {
    const docs = await getStoredApplicationDocuments(params.institutionId, params.applicationId, tx);
    const targetById = params.docId ? docs.findIndex((d) => d.id === params.docId) : -1;
    const targetByName =
      targetById === -1 && params.documentName
        ? docs.findIndex(
            (d) => d.documentName.toLowerCase() === params.documentName!.trim().toLowerCase()
          )
        : -1;
    const idx = targetById !== -1 ? targetById : targetByName;

    const cleanDocName =
      idx !== -1
        ? docs[idx].documentName
        : String(params.documentName || params.fileName || "Uploaded Document").trim();

    const updatedDoc: StoredAdmissionDocument = {
      id:
        idx !== -1
          ? docs[idx].id
          : params.docId?.trim() || slugifyAdmissionDocumentId(cleanDocName, docs.length),
      documentName: cleanDocName,
      isSubmitted: true,
      verificationStatus: "PENDING",
      rejectionReason: null,
      verifiedByUserId: null,
      verifiedByName: null,
      verifiedAt: null,
      uploadedAt: nowIso,
      uploadedByUserId: params.actorUserId,
      fileKey: stored.filePath,
      fileName: path.basename(params.fileName),
      mimeType: safeContentType,
      fileSizeBytes: params.buffer.byteLength,
    };

    const nextDocs = [...docs];
    if (idx !== -1) {
      nextDocs[idx] = updatedDoc;
    } else {
      nextDocs.push(updatedDoc);
    }

    const documentStatus = computeApplicationDocumentStatus(nextDocs);
    await persistDocumentsTransactional(tx, params.institutionId, app.id, nextDocs, documentStatus);
    await recordAdmissionDocAuditLog(tx, {
      institutionId: params.institutionId,
      userId: params.actorUserId,
      action: "ADMISSION_DOCUMENT_UPLOADED",
      entityId: app.id,
      newValuesJson: JSON.stringify({
        docId: updatedDoc.id,
        documentName: updatedDoc.documentName,
        fileName: updatedDoc.fileName,
        fileSizeBytes: updatedDoc.fileSizeBytes,
      }),
    });

    return { nextDocs, updatedDoc, documentStatus };
  });

  await bestEffortSyncLegacyDocumentsColumns(
    params.institutionId,
    app.id,
    result.nextDocs,
    params.actorUserId
  );

  return {
    applicationId: app.id,
    documentStatus: result.documentStatus,
    document: toClientAdmissionDocument(result.updatedDoc, app.id),
    documents: toClientAdmissionDocumentList(result.nextDocs, app.id),
  };
}

export async function readAdmissionDocumentFile(params: {
  institutionId: string;
  applicationId: string;
  docId: string;
  activeDivisionId?: string;
}) {
  await assertAdmissionApplicationAccess(
    params.institutionId,
    params.applicationId,
    params.activeDivisionId
  );
  const docs = await getStoredApplicationDocuments(params.institutionId, params.applicationId);
  const doc = docs.find((d) => d.id === params.docId);
  if (!doc) {
    throw createDocumentServiceError("Document record not found.", 404);
  }
  if (!doc.fileKey) {
    throw createDocumentServiceError("No file has been uploaded for this document yet.", 404);
  }

  const downloadName = (doc.fileName || `${doc.id}.bin`).replace(/["\r\n]/g, "");
  const mimeType = doc.mimeType || getContentTypeForFilename(downloadName);

  // Try local filesystem storage first when path looks relative to LOCAL_UPLOAD_ROOT
  if (!doc.fileKey.startsWith("http://") && !doc.fileKey.startsWith("https://")) {
    const resolvedPath = path.resolve(LOCAL_UPLOAD_ROOT, doc.fileKey);
    if (!resolvedPath.startsWith(LOCAL_UPLOAD_ROOT + path.sep)) {
      throw createDocumentServiceError("Invalid document storage key.", 400);
    }
    const localBytes = await fs.readFile(resolvedPath).catch(() => null);
    if (localBytes) {
      return { buffer: localBytes, fileName: downloadName, mimeType };
    }
  }

  // Fallback to authenticated Supabase Storage download if stored in Supabase
  try {
    const { data, error } = await supabaseStorage.storage
      .from(COURSE_MATERIALS_BUCKET)
      .download(doc.fileKey);
    if (!error && data) {
      const arrayBuf = await data.arrayBuffer();
      return { buffer: Buffer.from(arrayBuf), fileName: downloadName, mimeType };
    }
  } catch {
    // Fall through to 404
  }

  throw createDocumentServiceError("Stored document file could not be located.", 404);
}

export async function verifySingleAdmissionDocument(params: {
  institutionId: string;
  applicationId: string;
  docId: string;
  status: "VERIFIED" | "REJECTED";
  rejectionReason?: string;
  actorUserId: string;
  actorUserName?: string;
  activeDivisionId?: string;
}) {
  const app = await assertAdmissionApplicationAccess(
    params.institutionId,
    params.applicationId,
    params.activeDivisionId
  );

  const statusUpper = String(params.status || "").toUpperCase();
  if (statusUpper !== "VERIFIED" && statusUpper !== "REJECTED") {
    throw createDocumentServiceError("Verification status must be VERIFIED or REJECTED.", 400);
  }
  const trimmedReason = String(params.rejectionReason || "").trim();
  if (statusUpper === "REJECTED" && !trimmedReason) {
    throw createDocumentServiceError(
      "A rejection reason is required when rejecting a document.",
      400
    );
  }

  const actorName =
    params.actorUserName?.trim() ||
    (await resolveActorDisplayName(params.actorUserId)) ||
    "Institution Admin";
  const nowIso = new Date().toISOString();

  const result = await db.$transaction(async (tx) => {
    const docs = await getStoredApplicationDocuments(params.institutionId, app.id, tx);
    const idx = docs.findIndex((d) => d.id === params.docId);
    if (idx === -1) {
      throw createDocumentServiceError("Document record not found.", 404);
    }
    const target = docs[idx];
    if (!target.isSubmitted) {
      throw createDocumentServiceError(
        `Document "${target.documentName}" has not been submitted yet and cannot be ${statusUpper === "VERIFIED" ? "verified" : "rejected"}.`,
        400
      );
    }

    const updatedDoc: StoredAdmissionDocument = {
      ...target,
      verificationStatus: statusUpper,
      rejectionReason: statusUpper === "REJECTED" ? trimmedReason : null,
      verifiedByUserId: params.actorUserId,
      verifiedByName: actorName,
      verifiedAt: nowIso,
    };

    const nextDocs = [...docs];
    nextDocs[idx] = updatedDoc;
    const documentStatus = computeApplicationDocumentStatus(nextDocs);

    await persistDocumentsTransactional(tx, params.institutionId, app.id, nextDocs, documentStatus);
    await recordAdmissionDocAuditLog(tx, {
      institutionId: params.institutionId,
      userId: params.actorUserId,
      action: statusUpper === "VERIFIED" ? "ADMISSION_DOCUMENT_VERIFIED" : "ADMISSION_DOCUMENT_REJECTED",
      entityId: app.id,
      newValuesJson: JSON.stringify({
        docId: updatedDoc.id,
        documentName: updatedDoc.documentName,
        verificationStatus: statusUpper,
        rejectionReason: updatedDoc.rejectionReason,
        verifiedByName: actorName,
        documentStatus,
      }),
    });

    return { nextDocs, updatedDoc, documentStatus };
  });

  await bestEffortSyncLegacyDocumentsColumns(
    params.institutionId,
    app.id,
    result.nextDocs,
    params.actorUserId
  );

  return {
    applicationId: app.id,
    applicationNumber: app.applicationNumber,
    applicantFullName: app.fullName,
    documentStatus: result.documentStatus,
    document: toClientAdmissionDocument(result.updatedDoc, app.id),
    documents: toClientAdmissionDocumentList(result.nextDocs, app.id),
  };
}

export async function markAllAdmissionDocumentsVerified(params: {
  institutionId: string;
  applicationId: string;
  actorUserId: string;
  actorUserName?: string;
  remarks?: string;
  activeDivisionId?: string;
}) {
  const app = await assertAdmissionApplicationAccess(
    params.institutionId,
    params.applicationId,
    params.activeDivisionId
  );

  const actorName =
    params.actorUserName?.trim() ||
    (await resolveActorDisplayName(params.actorUserId)) ||
    "Institution Admin";
  const nowIso = new Date().toISOString();

  const txResult = await db.$transaction(async (tx) => {
    const docs = await getStoredApplicationDocuments(params.institutionId, app.id, tx);
    const eligibleDocs = docs.filter((d) => d.isSubmitted);
    const missingDocs = docs.filter((d) => !d.isSubmitted);

    if (eligibleDocs.length === 0) {
      throw createDocumentServiceError(
        "No submitted documents are eligible for verification. Missing documents cannot be marked verified.",
        400
      );
    }

    const docsNeedingVerification = eligibleDocs.filter(
      (d) => d.verificationStatus !== "VERIFIED"
    );

    const documentStatus = computeApplicationDocumentStatus(
      docs.map((d) =>
        d.isSubmitted
          ? { ...d, verificationStatus: "VERIFIED" }
          : d
      )
    );

    if (docsNeedingVerification.length === 0) {
      // Idempotent no-op: keep original timestamps and do not duplicate audit logs
      return {
        idempotent: true,
        verifiedCount: 0,
        skippedMissingCount: missingDocs.length,
        documentStatus: computeApplicationDocumentStatus(docs),
        nextDocs: docs,
      };
    }

    const nextDocs = docs.map((doc) => {
      if (!doc.isSubmitted) {
        // Strict rule: missing/unsubmitted documents NEVER get marked submitted or verified
        return {
          ...doc,
          isSubmitted: false,
          verificationStatus: "PENDING" as const,
          rejectionReason: null,
          verifiedByUserId: null,
          verifiedByName: null,
          verifiedAt: null,
        };
      }
      if (doc.verificationStatus === "VERIFIED") {
        // Preserve already-verified metadata/timestamp
        return doc;
      }
      return {
        ...doc,
        verificationStatus: "VERIFIED" as const,
        rejectionReason: null,
        verifiedByUserId: params.actorUserId,
        verifiedByName: actorName,
        verifiedAt: nowIso,
      };
    });

    await persistDocumentsTransactional(tx, params.institutionId, app.id, nextDocs, documentStatus);
    await recordAdmissionDocAuditLog(tx, {
      institutionId: params.institutionId,
      userId: params.actorUserId,
      action: "ADMISSION_DOCS_VERIFIED",
      entityId: app.id,
      newValuesJson: JSON.stringify({
        documentStatus,
        verifiedCount: docsNeedingVerification.length,
        totalSubmittedCount: eligibleDocs.length,
        skippedMissingCount: missingDocs.length,
        verifiedByName: actorName,
        remarks: params.remarks || null,
      }),
    });

    return {
      idempotent: false,
      verifiedCount: docsNeedingVerification.length,
      skippedMissingCount: missingDocs.length,
      documentStatus,
      nextDocs,
    };
  });

  if (!txResult.idempotent) {
    await bestEffortSyncLegacyDocumentsColumns(
      params.institutionId,
      app.id,
      txResult.nextDocs,
      params.actorUserId,
      params.remarks
    );
  }

  return {
    id: app.id,
    applicationId: app.id,
    applicationNumber: app.applicationNumber,
    applicantFullName: app.fullName,
    idempotent: txResult.idempotent,
    verifiedCount: txResult.verifiedCount,
    skippedMissingCount: txResult.skippedMissingCount,
    documentStatus: txResult.documentStatus,
    documents: toClientAdmissionDocumentList(txResult.nextDocs, app.id),
    remarks: params.remarks,
  };
}

export async function verifyAdmissionDocumentsBatch(params: {
  institutionId: string;
  applicationId: string;
  documents: any[];
  remarks?: string;
  actorUserId?: string;
  actorUserName?: string;
}) {
  const actorUserId = params.actorUserId || "admin";
  await assertAdmissionApplicationAccess(params.institutionId, params.applicationId);

  const actorName =
    params.actorUserName?.trim() ||
    (await resolveActorDisplayName(actorUserId)) ||
    "Institution Admin";
  const nowIso = new Date().toISOString();

  // If caller passed an empty checklist (e.g. direct Mark All Verified), delegate safely
  if (!Array.isArray(params.documents) || params.documents.length === 0) {
    return markAllAdmissionDocumentsVerified({
      institutionId: params.institutionId,
      applicationId: params.applicationId,
      actorUserId,
      actorUserName: actorName,
      remarks: params.remarks,
    });
  }

  const txResult = await db.$transaction(async (tx) => {
    const existing = await getStoredApplicationDocuments(
      params.institutionId,
      params.applicationId,
      tx
    );
    const existingById = new Map(existing.map((d) => [d.id, d]));
    const existingByName = new Map(existing.map((d) => [d.documentName.toLowerCase(), d]));

    let changedCount = 0;
    const nextDocs: StoredAdmissionDocument[] = params.documents.map((entry: any, idx: number) => {
      const documentName = String(
        entry?.documentName || STANDARD_ADMISSION_DOCUMENT_NAMES[idx] || `Document ${idx + 1}`
      ).trim();
      const candidateId =
        String(entry?.id || "").trim() || slugifyAdmissionDocumentId(documentName, idx);
      const prev =
        existingById.get(candidateId) || existingByName.get(documentName.toLowerCase());

      // Strict check: a document cannot be transitioned from missing to verified without actual submission
      const wasSubmittedOnServer = Boolean(prev?.isSubmitted);
      const requestedSubmitted = entry?.isSubmitted !== undefined ? Boolean(entry.isSubmitted) : wasSubmittedOnServer;
      const requestedStatus = String(entry?.verificationStatus || "").toUpperCase();

      if (!requestedSubmitted && (requestedStatus === "VERIFIED" || requestedStatus === "REJECTED")) {
        throw createDocumentServiceError(
          `Document "${documentName}" is not submitted and cannot be marked ${requestedStatus}.`,
          400
        );
      }

      if (requestedStatus === "REJECTED" && !String(entry?.rejectionReason || "").trim()) {
        throw createDocumentServiceError(
          `Rejection reason is required for "${documentName}".`,
          400
        );
      }

      const isSubmitted = requestedSubmitted;
      const nextStatus: AdmissionDocumentVerificationStatus = !isSubmitted
        ? "PENDING"
        : requestedStatus === "VERIFIED" || requestedStatus === "REJECTED"
          ? requestedStatus
          : prev?.verificationStatus || "PENDING";

      if (
        !prev ||
        prev.verificationStatus !== nextStatus ||
        prev.isSubmitted !== isSubmitted ||
        (prev.rejectionReason || null) !==
          (nextStatus === "REJECTED" ? String(entry?.rejectionReason || "").trim() || null : null)
      ) {
        changedCount++;
      }

      const alreadySameVerified =
        prev &&
        prev.verificationStatus === "VERIFIED" &&
        nextStatus === "VERIFIED" &&
        prev.verifiedAt;

      return {
        id: prev?.id || candidateId,
        documentName,
        isSubmitted,
        verificationStatus: nextStatus,
        rejectionReason:
          nextStatus === "REJECTED" ? String(entry?.rejectionReason || "").trim() || null : null,
        verifiedByUserId:
          nextStatus === "VERIFIED" || nextStatus === "REJECTED"
            ? alreadySameVerified
              ? prev.verifiedByUserId
              : actorUserId
            : null,
        verifiedByName:
          nextStatus === "VERIFIED" || nextStatus === "REJECTED"
            ? alreadySameVerified
              ? prev.verifiedByName
              : actorName
            : null,
        verifiedAt:
          nextStatus === "VERIFIED" || nextStatus === "REJECTED"
            ? alreadySameVerified
              ? prev.verifiedAt
              : nowIso
            : null,
        uploadedAt: prev?.uploadedAt ?? null,
        uploadedByUserId: prev?.uploadedByUserId ?? null,
        fileKey: prev?.fileKey ?? null,
        fileName: prev?.fileName ?? null,
        mimeType: prev?.mimeType ?? null,
        fileSizeBytes: prev?.fileSizeBytes ?? null,
      };
    });

    const documentStatus = computeApplicationDocumentStatus(nextDocs);
    await persistDocumentsTransactional(tx, params.institutionId, params.applicationId, nextDocs, documentStatus);

    if (changedCount > 0) {
      await recordAdmissionDocAuditLog(tx, {
        institutionId: params.institutionId,
        userId: actorUserId,
        action: "ADMISSION_DOCS_VERIFIED",
        entityId: params.applicationId,
        newValuesJson: JSON.stringify({
          documentStatus,
          count: nextDocs.length,
          remarks: params.remarks || null,
        }),
      });
    }

    return { nextDocs, documentStatus, idempotent: changedCount === 0 };
  });

  if (!txResult.idempotent) {
    await bestEffortSyncLegacyDocumentsColumns(
      params.institutionId,
      params.applicationId,
      txResult.nextDocs,
      actorUserId,
      params.remarks
    );
  }

  return {
    id: params.applicationId,
    documentStatus: txResult.documentStatus,
    idempotent: txResult.idempotent,
    documents: toClientAdmissionDocumentList(txResult.nextDocs, params.applicationId),
    remarks: params.remarks,
  };
}
