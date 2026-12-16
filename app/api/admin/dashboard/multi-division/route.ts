import { NextRequest, NextResponse } from "next/server";
import { resolveDivisionContext } from "@/lib/security/division-context";
import { handleAdminApiError } from "@/lib/security/admin-auth";
import db from "@/lib/db";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";


export async function GET(req: NextRequest) {
  try {
    const context = await resolveDivisionContext(req, undefined, {
      allowUnscoped: true,
      allowedRoles: ["SUPER_ADMIN", "ADMIN", "INSTITUTION_ADMIN", "PRINCIPAL", "VICE_PRINCIPAL"],
    });
    await requireReadReq(req, context.institutionId);
    const institutionId = context.institutionId;

    // Filter divisions to only those permitted for the user
    const divisionWhere: Record<string, any> = {
      institutionId,
    };

    if (!context.isInstitutionWideAdmin) {
      divisionWhere.id = { in: context.permittedDivisionIds };
    }

    const divisions = await db.institutionDivision.findMany({
      where: divisionWhere,
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        code: true,
        slug: true,
        type: true,
        status: true,
        logoUrl: true,
        academicSettings: true,
      },
    });

    // Aggregate all divisions in a fixed number of grouped queries (4 total)
    // instead of 4 queries per division. Tenant filter is always applied.
    const divisionIds = divisions.map((d) => d.id);
    const [studentGroups, classGroups, staffGroups, feeGroups] = await Promise.all([
      db.student.groupBy({
        by: ["currentDivisionId"],
        where: { institutionId, currentDivisionId: { in: divisionIds }, status: "ACTIVE" },
        _count: { _all: true },
      }),
      db.class.groupBy({
        by: ["divisionId"],
        where: { institutionId, divisionId: { in: divisionIds }, isActive: true },
        _count: { _all: true },
      }),
      db.staffDivisionAssignment.groupBy({
        by: ["divisionId"],
        where: { institutionId, divisionId: { in: divisionIds }, status: "ACTIVE" },
        _count: { _all: true },
      }),
      db.feeInvoice.groupBy({
        by: ["divisionId"],
        where: { institutionId, divisionId: { in: divisionIds } },
        _sum: { paidAmount: true },
      }),
    ]);

    const studentMap = new Map<string, number>();
    for (const g of studentGroups) {
      if (g.currentDivisionId) studentMap.set(g.currentDivisionId, g._count._all);
    }
    const classMap = new Map<string, number>();
    for (const g of classGroups) {
      if (g.divisionId) classMap.set(g.divisionId, g._count._all);
    }
    const staffMap = new Map<string, number>();
    for (const g of staffGroups) {
      if (g.divisionId) staffMap.set(g.divisionId, g._count._all);
    }
    const feeMap = new Map<string, number>();
    for (const g of feeGroups) {
      if (g.divisionId) feeMap.set(g.divisionId, g._sum.paidAmount ? Number(g._sum.paidAmount) : 0);
    }

    const divisionSummaries = divisions.map((division) => ({
      id: division.id,
      name: division.name,
      code: division.code,
      slug: division.slug,
      type: division.type,
      status: division.status,
      logoUrl: division.logoUrl,
      academicSettings: division.academicSettings,
      studentCount: studentMap.get(division.id) ?? 0,
      classCount: classMap.get(division.id) ?? 0,
      staffCount: staffMap.get(division.id) ?? 0,
      feesCollected: feeMap.get(division.id) ?? 0,
    }));

    // Compute institution-level aggregates across permitted divisions
    const totals = {
      totalDivisions: divisionSummaries.length,
      totalActiveStudents: divisionSummaries.reduce((acc, d) => acc + d.studentCount, 0),
      totalClasses: divisionSummaries.reduce((acc, d) => acc + d.classCount, 0),
      totalStaff: divisionSummaries.reduce((acc, d) => acc + d.staffCount, 0),
      totalFeesCollected: divisionSummaries.reduce((acc, d) => acc + d.feesCollected, 0),
    };

    return NextResponse.json({
      success: true,
      data: {
        institutionId,
        isInstitutionWide: context.isInstitutionWideAdmin,
        activeDivisionId: context.activeDivisionId || null,
        totals,
        divisions: divisionSummaries,
      },
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
