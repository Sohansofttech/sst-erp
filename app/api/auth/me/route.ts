import { NextRequest, NextResponse } from "next/server";
import { getSession, getAuthErrorStatus } from "@/lib/auth/session";
import db from "@/lib/db";
import { AUTH_COOKIE_NAME, SUPPORT_ACCESS_COOKIE_NAME } from "@/lib/auth/jwt";
import { BILLING_SESSION_COOKIE_NAME } from "@/lib/auth/billing-session";
import { getSecureCookieOptions } from "@/lib/auth/cookies";
import { TEACHER_AUTH_COOKIE } from "@/lib/auth/teacher-session";
import { isTemporaryPasswordActive } from "@/lib/services/credential-management.service";
import { resolveInstitutionBranding } from "@/lib/services/institution-branding.service";
import {
  filterPermissionsForInstitutionType,
  getRoleLandingRoute,
  isAdminPortalRole,
  isFullAdminRole,
  isRoleAllowedForInstitutionType,
} from "@/lib/security/rbac";
import { getInstitutionTypeById } from "@/lib/security/school-gate";
import { resolveUserPermissionsFromDb } from "@/lib/security/rbac-server";

export async function GET(req: NextRequest) {
  try {
    const session = await getSession(req);
    if (!session) {
      return NextResponse.json(
        { success: false, error: "Not authenticated" },
        { status: 401 }
      );
    }

    if (session.supportSessionId && session.supportInstitutionId) {
      const institutionDetails = session.institution || null;
      const safeSession: any = {
        ...session,
        role: "ADMIN",
        name: session.fullName,
        fullName: session.fullName,
        institution: institutionDetails,
        institutionName: institutionDetails?.name || session.institutionName,
        institutionCode: institutionDetails?.code || session.institutionCode || null,
        institutionSlug: institutionDetails?.slug || session.institutionSlug || null,
        supportSessionId: session.supportSessionId,
        supportInstitutionId: session.supportInstitutionId,
      };
      delete safeSession.passwordSig;
      return NextResponse.json({
        success: true,
        data: {
          session: safeSession,
          institution: institutionDetails,
        },
      }, {
        headers: {
          "Cache-Control": "private, no-cache, no-store, must-revalidate",
        },
      });
    }

    let additionalInfo: any = {};
    let portalBranding: Awaited<ReturnType<typeof resolveInstitutionBranding>> | null = null;

    // Verify account active status and load role/institution data concurrently
    const isUuid = (val?: string | null): boolean =>
      Boolean(val && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val));

    const [userRecord, mustChangePwd, studentProfile, guardianProfile, instRecord, brandingRecord] =
      await Promise.all([
        session.userId
          ? db.user.findUnique({
              where: { id: session.userId },
              select: { id: true, isActive: true, status: true, role: true, institutionId: true, avatarUrl: true },
            })
          : Promise.resolve(null),
        session.userId ? isTemporaryPasswordActive(session.userId) : Promise.resolve(false),
        session.role === "STUDENT" && session.studentId
          ? db.student.findUnique({
              where: { id: session.studentId },
              include: {
                enrollments: {
                  where: { status: "ACTIVE" },
                  include: { course: true, academicYear: true },
                },
              },
            })
          : Promise.resolve(null),
        session.role === "PARENT" && session.guardianId
          ? db.guardianAccount.findUnique({
              where: { id: session.guardianId },
              include: {
                guardianLinks: {
                  where: { isVerified: true, canAccessPortal: true },
                  include: {
                    student: {
                      include: {
                        enrollments: {
                          where: { status: "ACTIVE" },
                          include: { course: true },
                        },
                      },
                    },
                  },
                },
              },
            })
          : Promise.resolve(null),
        session.institutionId
          ? db.institution
              .findUnique({
                where: { id: session.institutionId },
                select: {
                  id: true,
                  name: true,
                  type: true,
                  code: true,
                  slug: true,
                  address: true,
                  phone: true,
                  email: true,
                  website: true,
                  city: true,
                  state: true,
                  country: true,
                  logoUrl: true,
                },
              })
              .catch(() => null)
          : Promise.resolve(null),
        session.institutionId && isUuid(session.institutionId)
          ? db.institutionBranding
              .findUnique({
                where: { institutionId: session.institutionId },
                select: {
                  displayName: true,
                  logoUrl: true,
                  primaryColor: true,
                  secondaryColor: true,
                },
              })
              .catch(() => null)
          : Promise.resolve(null),
      ]);

    if (session.userId) {
      if (!userRecord || !userRecord.isActive || userRecord.status !== "ACTIVE") {
        return NextResponse.json(
          { success: false, error: "Account has been deactivated or locked." },
          { status: 401 }
        );
      }

      if (userRecord.role) {
        session.role = userRecord.role.toUpperCase() as any;
      }
      if (isAdminPortalRole(session.role) || session.role === "SECURITY_GUARD" || session.role === "SECURITY_SUPERVISOR") {
        const effectiveInstId = userRecord.institutionId || session.institutionId;
        const resolvedInstType =
          instRecord?.type ?? (effectiveInstId ? await getInstitutionTypeById(effectiveInstId) : null);
        if (!isRoleAllowedForInstitutionType(session.role, resolvedInstType)) {
          return NextResponse.json(
            { success: false, error: "Forbidden: This role is only available for School / Montessori institutions." },
            { status: 403 }
          );
        }
        const rbac = await resolveUserPermissionsFromDb(
          userRecord.id,
          effectiveInstId,
          session.role
        );
        session.assignedRoles = rbac.assignedRoles;
        session.permissions = isFullAdminRole(session.role)
          ? rbac.permissions
          : filterPermissionsForInstitutionType(rbac.permissions, resolvedInstType);
        additionalInfo.landingRoute = getRoleLandingRoute(session.role, resolvedInstType);
      }

      session.mustChangePassword = mustChangePwd;
    }

    if (studentProfile) {
      additionalInfo.student = studentProfile;
    } else if (guardianProfile) {
      additionalInfo.guardian = guardianProfile;
    }

    // Retrieve live institution details from DB so any updates made by Admin/Super Admin immediately reflect in the portal
    const targetInstitutionId = session.institutionId || additionalInfo.student?.institutionId;
    let institutionDetails: any = null;
    if (targetInstitutionId) {
      try {
        let inst: any =
          targetInstitutionId === session.institutionId
            ? instRecord
            : await db.institution.findUnique({
                where: { id: targetInstitutionId },
                select: {
                  id: true,
                  name: true,
                  type: true,
                  code: true,
                  slug: true,
                  address: true,
                  phone: true,
                  email: true,
                  website: true,
                  city: true,
                  state: true,
                  country: true,
                },
              });
        if (!inst) {
          try {
            const platInst = await db.platformInstitution.findUnique({
              where: { id: targetInstitutionId },
              select: {
                id: true,
                name: true,
                type: true,
                code: true,
                slug: true,
                address: true,
                phone: true,
                email: true,
                website: true,
                city: true,
                state: true,
                country: true,
                postalCode: true,
              },
            });
            if (platInst) inst = platInst;
          } catch {}
        }
        if (inst) {
          let logoUrl: string | null =
            inst.id === session.institutionId ? (brandingRecord?.logoUrl ?? null) : null;

          if (!logoUrl && inst.id !== session.institutionId && isUuid(inst.id)) {
            try {
              const branding = await db.institutionBranding.findUnique({
                where: { institutionId: inst.id },
                select: { logoUrl: true },
              });
              if (branding?.logoUrl) logoUrl = branding.logoUrl;
            } catch {}
          }

          institutionDetails = {
            id: inst.id,
            name: inst.name,
            type: inst.type || null,
            code: inst.code || null,
            slug: inst.slug || null,
            logo: logoUrl,
            address: inst.address || null,
            phone: inst.phone || null,
            email: inst.email || null,
            website: inst.website || null,
            city: inst.city || null,
            state: inst.state || null,
            country: inst.country || null,
            postalCode: inst.postalCode || null,
          };
          session.institutionName = inst.name;
          session.institutionCode = inst.code || null;
          session.institutionSlug = inst.slug || null;
          session.institution = institutionDetails;
        }
      } catch (err) {
        console.warn("Live institution details fetch error:", err);
      }
    }

    const portalRole = (session.role || "").toUpperCase();
    const verifiedInstitutionId = userRecord?.institutionId || targetInstitutionId;
    if (
      (portalRole === "STUDENT" ||
        portalRole === "PARENT" ||
        portalRole === "GUARDIAN" ||
        portalRole === "SECURITY_GUARD" ||
        portalRole === "SECURITY_SUPERVISOR") &&
      verifiedInstitutionId
    ) {
      portalBranding = await resolveInstitutionBranding(
        verifiedInstitutionId,
        institutionDetails?.name || session.institutionName,
        verifiedInstitutionId === session.institutionId
          ? { institution: instRecord, branding: brandingRecord }
          : undefined
      );
      institutionDetails = {
        ...institutionDetails,
        id: portalBranding.institutionId,
        name: portalBranding.displayName,
        code: portalBranding.code || institutionDetails?.code || null,
        slug: portalBranding.slug || institutionDetails?.slug || null,
        logo: portalBranding.logoUrl,
        logoUrl: portalBranding.logoUrl,
        primaryColor: portalBranding.primaryColor,
        secondaryColor: portalBranding.secondaryColor,
        themeConfig: portalBranding.themeConfig,
      };
      session.institutionId = portalBranding.institutionId;
      session.institutionName = portalBranding.displayName;
      session.institutionCode = portalBranding.code || session.institutionCode || null;
      session.institutionSlug = portalBranding.slug || session.institutionSlug || null;
      session.institution = institutionDetails;
    }

    // Strip internal security signatures from client session output
    const safeSession: any = {
      ...session,
      name: session.fullName,
      fullName: session.fullName,
      avatarUrl: (userRecord as { avatarUrl?: string | null } | null)?.avatarUrl || null,
      institution: institutionDetails,
      institutionName: institutionDetails?.name || session.institutionName,
      institutionCode: institutionDetails?.code || session.institutionCode || null,
      institutionSlug: institutionDetails?.slug || session.institutionSlug || null,
    };
    delete safeSession.passwordSig;

    return NextResponse.json({
      success: true,
      data: {
        session: safeSession,
        institution: institutionDetails,
        ...(portalBranding ? {
          branding: {
            institutionId: portalBranding.institutionId,
            displayName: portalBranding.displayName,
            code: portalBranding.code,
            logoUrl: portalBranding.logoUrl,
            primaryColor: portalBranding.primaryColor,
            secondaryColor: portalBranding.secondaryColor,
            themeConfig: portalBranding.themeConfig,
          },
        } : {}),
        ...additionalInfo,
      },
    }, {
      headers: {
        "Cache-Control": "private, no-cache, no-store, must-revalidate",
      },
    });
  } catch (err: any) {
    const authStatus = getAuthErrorStatus(err);
    return NextResponse.json(
      { success: false, error: err.message || "Failed to get session" },
      { status: authStatus ?? 500 }
    );
  }
}

export async function POST() {
  const response = NextResponse.json({
    success: true,
    message: "Logged out successfully",
  });

  const expiredOpts = getSecureCookieOptions(undefined, { expires: new Date(0) });

  response.cookies.set({
    name: AUTH_COOKIE_NAME,
    value: "",
    ...expiredOpts,
  });

  response.cookies.set({
    name: "sst_session",
    value: "",
    ...expiredOpts,
  });

  response.cookies.set({
    name: TEACHER_AUTH_COOKIE,
    value: "",
    ...expiredOpts,
  });

  response.cookies.set({
    name: SUPPORT_ACCESS_COOKIE_NAME,
    value: "",
    ...expiredOpts,
  });

  response.cookies.set({
    name: BILLING_SESSION_COOKIE_NAME,
    value: "",
    ...expiredOpts,
  });

  return response;
}
