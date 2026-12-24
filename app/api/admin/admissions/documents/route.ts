import { NextRequest, NextResponse } from "next/server";
import {
  handleAdminApiError,
  requireActiveSubscription,
  resolveAdminContext,
} from "@/lib/security/admin-auth";
import { resolveDivisionContext } from "@/lib/security/division-context";
import { PERMISSIONS } from "@/lib/security/rbac";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";
import {
  getAdmissionDocumentsDetails,
  markAllAdmissionDocumentsVerified,
  readAdmissionDocumentFile,
  uploadAdmissionDocumentFile,
  verifyAdmissionDocumentsBatch,
  verifySingleAdmissionDocument,
} from "@/lib/services/admission-documents.service";

async function resolveOptionalActiveDivisionId(req: NextRequest): Promise<string | undefined> {
  try {
    const divCtx = await resolveDivisionContext(req, undefined, {
      allowUnscoped: true,
      allowInstitutionWideDepartmental: true,
    });
    return divCtx?.activeDivisionId || undefined;
  } catch {
    return undefined;
  }
}

export async function GET(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.ADMISSIONS_READ,
    });
    await requireReadReq(req, institutionId);
    const activeDivisionId = await resolveOptionalActiveDivisionId(req);

    const applicationId = req.nextUrl.searchParams.get("applicationId")?.trim() || "";
    const docId = req.nextUrl.searchParams.get("docId")?.trim() || "";
    const mode = req.nextUrl.searchParams.get("mode")?.trim().toLowerCase() || "";

    if (!applicationId) {
      return NextResponse.json(
        { success: false, error: "applicationId query parameter is required." },
        { status: 400 }
      );
    }

    if (mode === "preview" || mode === "download") {
      if (!docId) {
        return NextResponse.json(
          { success: false, error: "docId query parameter is required for file access." },
          { status: 400 }
        );
      }

      const file = await readAdmissionDocumentFile({
        institutionId,
        applicationId,
        docId,
        activeDivisionId,
      });

      const disposition = mode === "download" ? "attachment" : "inline";
      return new NextResponse(new Uint8Array(file.buffer), {
        status: 200,
        headers: {
          "Content-Type": file.mimeType,
          "Content-Disposition": `${disposition}; filename="${file.fileName}"`,
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "private, no-store",
        },
      });
    }

    const details = await getAdmissionDocumentsDetails({
      institutionId,
      applicationId,
      activeDivisionId,
    });

    return NextResponse.json({
      success: true,
      data: details,
    });
  } catch (err: any) {
    return handleAdminApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { institutionId, userId } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.ADMISSIONS_WRITE,
    });
    await requireWriteReq(req, institutionId);
    const activeDivisionId = await resolveOptionalActiveDivisionId(req);

    const formData = await req.formData();
    const applicationId = String(formData.get("applicationId") || "").trim();
    const docId = String(formData.get("docId") || "").trim() || undefined;
    const documentName = String(formData.get("documentName") || "").trim() || undefined;
    const fileEntry = formData.get("file");

    if (!applicationId) {
      return NextResponse.json(
        { success: false, error: "applicationId is required." },
        { status: 400 }
      );
    }
    if (!fileEntry || typeof fileEntry === "string" || typeof (fileEntry as any).arrayBuffer !== "function") {
      return NextResponse.json(
        { success: false, error: "A document file is required." },
        { status: 400 }
      );
    }

    const fileObj = fileEntry as File;
    const arrayBuffer = await fileObj.arrayBuffer();
    const result = await uploadAdmissionDocumentFile({
      institutionId,
      applicationId,
      docId,
      documentName,
      fileName: fileObj.name || "document.pdf",
      contentType: fileObj.type || undefined,
      buffer: Buffer.from(arrayBuffer),
      actorUserId: userId || "admin",
      activeDivisionId,
    });

    return NextResponse.json(
      {
        success: true,
        message: `Uploaded ${result.document.fileName || result.document.documentName}.`,
        data: result,
      },
      { status: 201 }
    );
  } catch (err: any) {
    return handleAdminApiError(err);
  }
}

async function handleVerifyJson(req: NextRequest) {
  try {
    const { institutionId, userId, actorDisplayName } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.ADMISSIONS_WRITE,
    });
    await requireWriteReq(req, institutionId);
    const activeDivisionId = await resolveOptionalActiveDivisionId(req);

    const body = await req.json();
    const applicationId = String(body.applicationId || body.id || "").trim();
    const action = String(body.action || "").trim().toUpperCase();

    if (!applicationId) {
      return NextResponse.json(
        { success: false, error: "applicationId is required." },
        { status: 400 }
      );
    }

    if (action === "VERIFY_DOCUMENT") {
      const docId = String(body.docId || "").trim();
      if (!docId) {
        return NextResponse.json(
          { success: false, error: "docId is required for individual document verification." },
          { status: 400 }
        );
      }
      const result = await verifySingleAdmissionDocument({
        institutionId,
        applicationId,
        docId,
        status: String(body.status || "").toUpperCase() as "VERIFIED" | "REJECTED",
        rejectionReason: typeof body.rejectionReason === "string" ? body.rejectionReason : undefined,
        actorUserId: userId || "admin",
        actorUserName: actorDisplayName || undefined,
        activeDivisionId,
      });

      const statusLabel = result.document.verificationStatus === "VERIFIED" ? "verified" : "rejected";
      return NextResponse.json({
        success: true,
        message: `"${result.document.documentName}" marked as ${statusLabel} (${result.documentStatus}).`,
        data: result,
      });
    }

    if (action === "MARK_ALL_VERIFIED") {
      const result = await markAllAdmissionDocumentsVerified({
        institutionId,
        applicationId,
        actorUserId: userId || "admin",
        actorUserName: actorDisplayName || undefined,
        remarks: typeof body.remarks === "string" ? body.remarks : undefined,
        activeDivisionId,
      });

      const message = result.idempotent
        ? `All submitted documents for ${result.applicationNumber} are already verified (${result.documentStatus}).`
        : result.skippedMissingCount > 0
          ? `Verified ${result.verifiedCount} submitted document(s) for ${result.applicationNumber}. ${result.skippedMissingCount} missing document(s) were left unverified.`
          : `Verified ${result.verifiedCount} submitted document(s) for ${result.applicationNumber} (Status: ${result.documentStatus}).`;

      return NextResponse.json({
        success: true,
        message,
        data: result,
      });
    }

    if (action === "VERIFY_DOCUMENTS") {
      const result = await verifyAdmissionDocumentsBatch({
        institutionId,
        applicationId,
        documents: Array.isArray(body.documents) ? body.documents : [],
        remarks: typeof body.remarks === "string" ? body.remarks : undefined,
        actorUserId: userId || "admin",
        actorUserName: actorDisplayName || undefined,
      });

      return NextResponse.json({
        success: true,
        message: `Document verification updated (${result.documentStatus}).`,
        data: result,
      });
    }

    return NextResponse.json(
      { success: false, error: "Unsupported document verification action." },
      { status: 400 }
    );
  } catch (err: any) {
    return handleAdminApiError(err);
  }
}

export async function PUT(req: NextRequest) {
  return handleVerifyJson(req);
}

export async function PATCH(req: NextRequest) {
  return handleVerifyJson(req);
}
