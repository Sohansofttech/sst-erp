import { NextRequest, NextResponse } from "next/server";
import { resolveAdminContext, requireActiveSubscription, handleAdminApiError } from "@/lib/security/admin-auth";
import { PERMISSIONS } from "@/lib/security/rbac";
import {
  getTransportVehicleDocuments,
  createTransportVehicleDocument,
} from "@/lib/services/transport.service";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";
import { requireInstitutionFeatureAccess } from "@/lib/super-admin/feature-access";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const { institutionId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.TRANSPORT_READ,
    });
    await requireReadReq(req, institutionId);
    await requireInstitutionFeatureAccess(institutionId, "TRANSPORT");
    const documents = await getTransportVehicleDocuments(institutionId, id);
    return NextResponse.json({ success: true, data: documents });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const { institutionId } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.TRANSPORT_WRITE,
    });
    await requireWriteReq(req, institutionId);
    await requireInstitutionFeatureAccess(institutionId, "TRANSPORT");
    const body = await req.json();
    const document = await createTransportVehicleDocument(institutionId, id, {
      documentType: body.documentType,
      title: body.title,
      fileName: body.fileName,
      fileUrl: body.fileUrl,
      fileSize: body.fileSize ? Number(body.fileSize) : undefined,
      expiryDate: body.expiryDate,
    });
    return NextResponse.json({ success: true, data: document, message: "Document added." });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
