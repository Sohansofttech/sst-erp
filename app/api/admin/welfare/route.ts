import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  resolveAdminContext,
  requireActiveSubscription,
  handleAdminApiError,
} from "@/lib/security/admin-auth";
import { PERMISSIONS } from "@/lib/security/rbac";
import { requireSchoolInstitution } from "@/lib/security/school-gate";
import { resolveDivisionContext } from "@/lib/security/division-context";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";
import {
  listWelfareOverview,
  createHealthIncident,
  createDisciplineRecord,
  updateWelfareRecord,
} from "@/lib/services/welfare.service";

const createWelfareSchema = z.discriminatedUnion("recordKind", [
  z.object({
    recordKind: z.literal("HEALTH"),
    studentId: z.string().trim().min(1, "Student is required"),
    divisionId: z.string().uuid().optional().nullable(),
    category: z.string().trim().min(2).max(50).optional(),
    severity: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]).optional(),
    incidentDate: z.string().optional(),
    summary: z.string().trim().min(3, "Summary is required").max(2000),
    actionTaken: z.string().trim().max(2000).optional().nullable(),
    confidentialNotes: z.string().trim().max(4000).optional().nullable(),
    isConfidential: z.boolean().optional(),
    sharedWithParent: z.boolean().optional(),
    parentVisibleSummary: z.string().trim().max(1000).optional().nullable(),
    followUpRequired: z.boolean().optional(),
    followUpDate: z.string().optional().nullable(),
    status: z.enum(["OPEN", "MONITORING", "RESOLVED"]).optional(),
  }),
  z.object({
    recordKind: z.literal("DISCIPLINE"),
    studentId: z.string().trim().min(1, "Student is required"),
    divisionId: z.string().uuid().optional().nullable(),
    recordType: z.string().trim().min(2).max(50).optional(),
    severity: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]).optional(),
    incidentDate: z.string().optional(),
    title: z.string().trim().min(2, "Title is required").max(200),
    summary: z.string().trim().min(3, "Summary is required").max(2000),
    actionTaken: z.string().trim().max(2000).optional().nullable(),
    counsellingNotes: z.string().trim().max(4000).optional().nullable(),
    confidentialNotes: z.string().trim().max(4000).optional().nullable(),
    isConfidential: z.boolean().optional(),
    sharedWithParent: z.boolean().optional(),
    parentVisibleSummary: z.string().trim().max(1000).optional().nullable(),
    followUpRequired: z.boolean().optional(),
    followUpDate: z.string().optional().nullable(),
    status: z.enum(["OPEN", "COUNSELLING_ACTIVE", "RESOLVED", "ESCALATED"]).optional(),
  }),
]);

const updateWelfareSchema = z.object({
  kind: z.enum(["HEALTH", "DISCIPLINE"]),
  id: z.string().uuid("Valid record ID required"),
  status: z.string().trim().min(2).max(40).optional(),
  actionTaken: z.string().trim().max(2000).optional().nullable(),
  confidentialNotes: z.string().trim().max(4000).optional().nullable(),
  counsellingNotes: z.string().trim().max(4000).optional().nullable(),
  sharedWithParent: z.boolean().optional(),
  parentVisibleSummary: z.string().trim().max(1000).optional().nullable(),
  followUpRequired: z.boolean().optional(),
  followUpDate: z.string().optional().nullable(),
});

function handleWelfareError(error: any) {
  if (error instanceof z.ZodError) {
    return NextResponse.json(
      { success: false, error: error.issues[0]?.message || "Invalid welfare payload" },
      { status: 400 }
    );
  }
  if (
    error?.digest?.startsWith("NEXT_") ||
    error?.statusCode ||
    error?.status ||
    error?.name === "UnauthorizedError" ||
    error?.name === "ForbiddenError" ||
    error?.name === "SubscriptionExpiredError"
  ) {
    return handleAdminApiError(error);
  }
  return NextResponse.json(
    { success: false, error: error?.message || "Student welfare operation failed" },
    { status: 400 }
  );
}

export async function GET(req: NextRequest) {
  try {
    const adminCtx = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.WELFARE_READ,
    });
    await requireSchoolInstitution(adminCtx.institutionId, "Student Welfare");
    const divCtx = await resolveDivisionContext(req, undefined, {
      allowUnscoped: true,
      requiredPermission: PERMISSIONS.WELFARE_READ,
    });

    await requireReadReq(req, adminCtx.institutionId);

    const studentId = req.nextUrl.searchParams.get("studentId")?.trim() || null;
    const status = req.nextUrl.searchParams.get("status")?.trim() || null;

    const data = await listWelfareOverview({
      institutionId: adminCtx.institutionId,
      divisionId: divCtx.activeDivisionId || null,
      studentId,
      status,
      viewer: {
        userId: adminCtx.userId || "admin",
        role: adminCtx.userRole,
        permissions: adminCtx.permissions,
      },
    });

    return NextResponse.json({ success: true, data });
  } catch (error) {
    return handleWelfareError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const adminCtx = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.WELFARE_WRITE,
    });
    await requireSchoolInstitution(adminCtx.institutionId, "Student Welfare");
    await requireWriteReq(req, adminCtx.institutionId);

    const body = await req.json().catch(() => ({}));
    const parsed = createWelfareSchema.parse(body);

    const record =
      parsed.recordKind === "HEALTH"
        ? await createHealthIncident({
            institutionId: adminCtx.institutionId,
            studentId: parsed.studentId,
            divisionId: parsed.divisionId,
            category: parsed.category,
            severity: parsed.severity,
            incidentDate: parsed.incidentDate,
            summary: parsed.summary,
            actionTaken: parsed.actionTaken,
            confidentialNotes: parsed.confidentialNotes,
            isConfidential: parsed.isConfidential,
            sharedWithParent: parsed.sharedWithParent,
            parentVisibleSummary: parsed.parentVisibleSummary,
            followUpRequired: parsed.followUpRequired,
            followUpDate: parsed.followUpDate,
            status: parsed.status,
            actor: {
              userId: adminCtx.userId || "admin",
              role: adminCtx.userRole,
              fullName: adminCtx.actorDisplayName,
              permissions: adminCtx.permissions,
            },
          })
        : await createDisciplineRecord({
            institutionId: adminCtx.institutionId,
            studentId: parsed.studentId,
            divisionId: parsed.divisionId,
            recordType: parsed.recordType,
            severity: parsed.severity,
            incidentDate: parsed.incidentDate,
            title: parsed.title,
            summary: parsed.summary,
            actionTaken: parsed.actionTaken,
            counsellingNotes: parsed.counsellingNotes,
            confidentialNotes: parsed.confidentialNotes,
            isConfidential: parsed.isConfidential,
            sharedWithParent: parsed.sharedWithParent,
            parentVisibleSummary: parsed.parentVisibleSummary,
            followUpRequired: parsed.followUpRequired,
            followUpDate: parsed.followUpDate,
            status: parsed.status,
            actor: {
              userId: adminCtx.userId || "admin",
              role: adminCtx.userRole,
              fullName: adminCtx.actorDisplayName,
              permissions: adminCtx.permissions,
            },
          });

    return NextResponse.json({ success: true, data: record }, { status: 201 });
  } catch (error) {
    return handleWelfareError(error);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const adminCtx = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.WELFARE_WRITE,
    });
    await requireSchoolInstitution(adminCtx.institutionId, "Student Welfare");
    await requireWriteReq(req, adminCtx.institutionId);

    const body = await req.json().catch(() => ({}));
    const parsed = updateWelfareSchema.parse(body);

    const updated = await updateWelfareRecord({
      institutionId: adminCtx.institutionId,
      kind: parsed.kind,
      id: parsed.id,
      status: parsed.status,
      actionTaken: parsed.actionTaken,
      confidentialNotes: parsed.confidentialNotes,
      counsellingNotes: parsed.counsellingNotes,
      sharedWithParent: parsed.sharedWithParent,
      parentVisibleSummary: parsed.parentVisibleSummary,
      followUpRequired: parsed.followUpRequired,
      followUpDate: parsed.followUpDate,
      actor: {
        userId: adminCtx.userId || "admin",
        role: adminCtx.userRole,
        permissions: adminCtx.permissions,
      },
    });

    return NextResponse.json({ success: true, data: updated });
  } catch (error) {
    return handleWelfareError(error);
  }
}
