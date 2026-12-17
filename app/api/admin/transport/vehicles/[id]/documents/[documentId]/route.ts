import { NextRequest, NextResponse } from "next/server";
import { resolveAdminContext, requireActiveSubscription, handleAdminApiError } from "@/lib/security/admin-auth";
import { PERMISSIONS } from "@/lib/security/rbac";
import {
  updateTransportVehicleDocument,
  deleteTransportVehicleDocument,
} from "@/lib/services/transport.service";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";
import { requireInstitutionFeatureAccess } from "@/lib/super-admin/feature-access";

async function dbVehicleDocument(documentId: string) {
  const { db } = await import("@/lib/db");
  return db.transportVehicleDocument.findFirst({
    where: { id: documentId },
    include: { vehicle: true },
  });
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; documentId: string }> }
) {
  try {
    const { documentId } = await params;
    const { institutionId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.TRANSPORT_READ,
    });
    await requireReadReq(req, institutionId);
    await requireInstitutionFeatureAccess(institutionId, "TRANSPORT");
    const document = await dbVehicleDocument(documentId);
    if (!document || document.vehicle.institutionId !== institutionId) {
      return NextResponse.json({ success: false, error: "Document not found." }, { status: 404 });
    }
    return NextResponse.json({ success: true, data: document });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; documentId: string }> }
) {
  try {
    const { documentId } = await params;
    const { institutionId } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.TRANSPORT_WRITE,
    });
    await requireWriteReq(req, institutionId);
    await requireInstitutionFeatureAccess(institutionId, "TRANSPORT");
    const body = await req.json();
    const document = await updateTransportVehicleDocument(institutionId, documentId, {
      title: body.title,
      fileUrl: body.fileUrl,
      expiryDate: body.expiryDate !== undefined ? body.expiryDate : null,
    });
    return NextResponse.json({ success: true, data: document, message: "Document updated." });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; documentId: string }> }
) {
  try {
    const { documentId } = await params;
    const { institutionId } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.TRANSPORT_WRITE,
    });
    await requireWriteReq(req, institutionId);
    await requireInstitutionFeatureAccess(institutionId, "TRANSPORT");
    await deleteTransportVehicleDocument(institutionId, documentId);
    return NextResponse.json({ success: true, message: "Document deleted." });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
