import db from "../db";

export interface SaveDocumentMetadataParams {
  studentId: string;
  institutionId?: string;
  documentType: string;
  title: string;
  fileUrl: string;
  fileSize?: number;
}

/**
 * Shared Document Upload & Storage Service
 */
export async function saveStudentDocument(params: SaveDocumentMetadataParams) {
  if (params.institutionId) {
    const student = await db.student.findFirst({
      where: { id: params.studentId, institutionId: params.institutionId },
      select: { id: true },
    });
    if (!student) {
      throw new Error("Cross-tenant access denied: Student does not belong to the institution.");
    }
  }
  return await db.studentDocument.create({
    data: {
      studentId: params.studentId,
      documentType: params.documentType,
      title: params.title,
      fileUrl: params.fileUrl,
      fileSize: params.fileSize,
    },
  });
}

export async function getStudentDocuments(studentId: string, institutionId?: string) {
  if (institutionId) {
    const student = await db.student.findFirst({
      where: { id: studentId, institutionId },
      select: { id: true },
    });
    if (!student) return [];
  }
  return await db.studentDocument.findMany({
    where: { studentId },
    orderBy: { uploadedAt: "desc" },
  });
}
