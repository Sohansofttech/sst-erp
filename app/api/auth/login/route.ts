import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import bcrypt from "bcryptjs";
import db from "@/lib/db";
import {
  signToken,
  AUTH_COOKIE_NAME,
  SUPPORT_ACCESS_COOKIE_NAME,
  computePasswordSignature,
  verifyOtpLoginProof,
  verifyGoogleLoginProof,
} from "@/lib/auth/jwt";
import { BILLING_SESSION_COOKIE_NAME } from "@/lib/auth/billing-session";
import { isDefaultOrTemporaryPassword, checkPwnedPassword } from "@/lib/auth/password-security";
import { SessionUser } from "@/types";
import { syncInstitutionToAppDb } from "@/lib/services/institution-sync.service";
import { isTemporaryPasswordActive } from "@/lib/services/credential-management.service";
import { assertInstitutionAdminMembership } from "@/lib/security/institution-admin";
import { ForbiddenError } from "@/lib/auth/session";
import { emailsMatch, normalizeEmail } from "@/lib/auth/email";
import {
  signTeacherSession,
  hashSessionToken,
  createDbSessionRecord,
  TEACHER_AUTH_COOKIE,
  type TeacherSessionPayload,
} from "@/lib/auth/teacher-session";
import {
  findDeterministicAccount,
  type TeacherRole,
} from "@/lib/auth/roles";
import { isKnownPortalRole, portalRoleAllows } from "@/lib/auth/portal-roles";
import { resolveTeacherAssignmentsFromDb } from "@/lib/security/tenant-context";
import { isInstitutionOperational } from "@/lib/services/institution-lifecycle";
import {
  filterPermissionsForInstitutionType,
  getRoleLandingRoute,
  isAdminPortalRole,
  isFullAdminRole,
  isRoleAllowedForInstitutionType,
} from "@/lib/security/rbac";
import { getInstitutionTypeById } from "@/lib/security/school-gate";
import { isSchoolInstitution } from "@/lib/institution-type-config";
import { resolveUserPermissionsFromDb } from "@/lib/security/rbac-server";
import { getRequestHostname, isMainErpHostname } from "@/lib/tenant-hostname";
import { resolveInstitutionDomain } from "@/lib/institution-domain";
import {
  checkLoginRateLimit,
  recordFailedLogin,
  recordSuccessfulLogin,
} from "@/lib/security/login-rate-limiter";
import {
  getAdminMfaRecord,
  signMfaChallengeToken,
  MFA_CHALLENGE_COOKIE,
} from "@/lib/security/totp-mfa";
import { getClientIp } from "@/lib/security/client-ip";
import { LoginSchema } from "@/lib/validation/auth.schema";
import { getSecureCookieOptions } from "@/lib/auth/cookies";
import { apiErrorResponse, isInternalDatabaseError } from "@/lib/api/response";
import { registerSecuritySession } from "@/lib/security/session-registry";
import { recordSecurityAuthEvent } from "@/lib/security/security-centre.service";

export async function POST(req: NextRequest) {
  try {
    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      return NextResponse.json(
        { success: false, error: "Invalid JSON request body." },
        { status: 400 }
      );
    }

    const validationResult = LoginSchema.safeParse(rawBody);
    if (!validationResult.success) {
      const firstError = validationResult.error.issues[0]?.message || "Validation failed.";
      return NextResponse.json(
        {
          success: false,
          error: firstError,
          details: validationResult.error.issues,
        },
        { status: 400 }
      );
    }

    const {
      email: requestEmail,
      password,
      loginType,
      institutionCode: requestedInstitutionCode,
      portalRole: requestedPortalRole,
      otpProof,
      googleProof,
    } = validationResult.data;
    let institutionCode: unknown = requestedInstitutionCode;
    let email = requestEmail || "";
    let verifiedOtpProof: Awaited<ReturnType<typeof verifyOtpLoginProof>> = null;
    let verifiedGoogleProof: Awaited<ReturnType<typeof verifyGoogleLoginProof>> = null;

    if (loginType === "GOOGLE") {
      if (typeof googleProof !== "string") {
        return NextResponse.json({ success: false, error: "Verified Google login is required." }, { status: 401 });
      }
      verifiedGoogleProof = await verifyGoogleLoginProof(googleProof);
      if (!verifiedGoogleProof) {
        return NextResponse.json({ success: false, error: "Google login proof is invalid or expired." }, { status: 401 });
      }
      email = verifiedGoogleProof.email;
    } else if (loginType === "OTP") {
      if (typeof otpProof !== "string") {
        return NextResponse.json({ success: false, error: "Verified OTP login is required." }, { status: 401 });
      }
      verifiedOtpProof = await verifyOtpLoginProof(otpProof);
      if (!verifiedOtpProof) {
        return NextResponse.json({ success: false, error: "OTP login proof is invalid or expired." }, { status: 401 });
      }
      email = verifiedOtpProof.email;
    }

    const clientIp = getClientIp(req);
    const userAgent = req.headers.get("user-agent");

    const rateLimit = await checkLoginRateLimit({ ip: clientIp, identifier: email });
    if (!rateLimit.allowed) {
      const isDbDown = rateLimit.reason === "DATABASE_UNAVAILABLE";
      const retryAfter = rateLimit.retryAfterSeconds ?? (isDbDown ? 60 : 900);
      if (!isDbDown) {
        await recordSecurityAuthEvent({
          action: "AUTH_LOGIN_LOCKED",
          success: false,
          email,
          ipAddress: clientIp,
          userAgent,
          portal: typeof requestedPortalRole === "string" ? requestedPortalRole : null,
          reason: rateLimit.reason === "IP" ? "IP_RATE_LIMIT_LOCKOUT" : "ACCOUNT_LOCKOUT",
        });
      }
      return NextResponse.json(
        {
          success: false,
          error: isDbDown
            ? "Authentication service temporarily unavailable. Rate limit check failed."
            : "Too many failed login attempts. Please wait before trying again.",
          retryAfterSeconds: retryAfter,
        },
        {
          status: isDbDown ? 503 : 429,
          headers: { "Retry-After": String(retryAfter) },
        }
      );
    }

    const accountLookupEmail =
      verifiedGoogleProof?.role === "SUPER_ADMIN"
        ? normalizeEmail(verifiedGoogleProof.email)
        : email.trim();

    const hostname = getRequestHostname(req.headers);
    if (hostname && !isMainErpHostname(hostname)) {
      const tenant = await resolveInstitutionDomain(hostname);
      if (tenant.status !== "ACTIVE") {
        return NextResponse.json(
          { success: false, error: "This institution domain is not active." },
          { status: 403 }
        );
      }

      if (typeof institutionCode === "string" && institutionCode.trim()) {
        const requestedCode = institutionCode.trim();
        const matchesPinnedInstitution =
          (tenant.institutionCode &&
            requestedCode.toLowerCase() === tenant.institutionCode.toLowerCase()) ||
          requestedCode.toLowerCase() === tenant.institutionSlug.toLowerCase();
        if (!matchesPinnedInstitution) {
          return NextResponse.json(
            { success: false, error: "The supplied institution does not match this portal domain." },
            { status: 403 }
          );
        }
      }

      // The hostname is resolved and verified by the server. It becomes the
      // authoritative institution code for this login request.
      institutionCode = tenant.institutionCode || tenant.institutionSlug;
    }

    // Find institution if code provided, or search by email domain / lookup
    let institutionId: string | undefined;
    let resolvedInstitutionName = "";
    const trimmedCode = typeof institutionCode === "string" ? institutionCode.trim() : "";
    if (trimmedCode) {
      const matches = await db.institution.findMany({
        where: {
          OR: [
            { code: { equals: trimmedCode, mode: "insensitive" } },
            { slug: { equals: trimmedCode, mode: "insensitive" } },
          ],
        },
        take: 2,
      });
      if (matches.length > 1) {
        return NextResponse.json(
          { success: false, error: "This College Code is ambiguous. Contact your platform administrator." },
          { status: 409 }
        );
      }
      let inst: any = matches[0] || null;

      if (!inst) {
        // Fallback: check table "Institution" (PlatformInstitution)
        try {
          const rawInst: any = await db.$queryRaw`
            SELECT id, name, code, slug, type, status, email
            FROM "Institution"
            WHERE LOWER(code) = LOWER(${trimmedCode})
               OR LOWER(slug) = LOWER(${trimmedCode})
            LIMIT 2
          `;
          if (rawInst && rawInst.length > 1) {
            return NextResponse.json(
              { success: false, error: "This College Code is ambiguous. Contact your platform administrator." },
              { status: 409 }
            );
          }
          if (rawInst && rawInst.length === 1) {
            inst = rawInst[0];
            await syncInstitutionToAppDb(rawInst[0].id);
          }
        } catch (e) {
          console.warn("PlatformInstitution lookup in login fallback:", e);
        }
      }

      if (!inst) {
        return NextResponse.json(
          { success: false, error: "Invalid College Code / Institution Code or institution not found." },
          { status: 400 }
        );
      }
      institutionId = inst.id;
      resolvedInstitutionName = inst.name || "";
    }

    // Lookup user using safe select to ensure compatibility with PostgreSQL users table
    const user = await db.user.findFirst({
      where: {
        email: { equals: accountLookupEmail, mode: "insensitive" },
        ...(institutionId ? { institutionId } : {}),
      },
      select: {
        id: true,
        email: true,
        fullName: true,
        phone: true,
        passwordHash: true,
        role: true,
        platformRole: true,
        isActive: true,
        status: true,
        lastLoginAt: true,
        institutionId: true,
        institution: {
          select: {
            id: true,
            name: true,
            type: true,
            slug: true,
            code: true,
            status: true,
            isActive: true,
            address: true,
            phone: true,
            email: true,
            website: true,
            city: true,
            state: true,
            country: true,
          },
        },
      },
    });


    if (!user || !user.isActive || user.status !== "ACTIVE") {
      await recordFailedLogin({ ip: clientIp, identifier: email });
      await recordSecurityAuthEvent({
        action: "AUTH_LOGIN_FAILED",
        success: false,
        userId: user?.id ?? null,
        email,
        institutionId: user?.institutionId ?? null,
        ipAddress: clientIp,
        userAgent,
        portal: typeof requestedPortalRole === "string" ? requestedPortalRole : null,
        reason: !user ? "ACCOUNT_NOT_FOUND" : "ACCOUNT_INACTIVE",
      });
      return NextResponse.json(
        { success: false, error: "Invalid email or password." },
        { status: 401 }
      );
    }
    if (
      user.institutionId &&
      (user.role || (user.platformRole === "SUPER_ADMIN" ? "SUPER_ADMIN" : "")).toUpperCase() !== "SUPER_ADMIN" &&
      user.platformRole !== "SUPER_ADMIN" &&
      !(await isInstitutionOperational(user.institutionId))
    ) {
      return NextResponse.json(
        { success: false, error: "This institution is not currently operational." },
        { status: 403 }
      );
    }
    if (
      user &&
      verifiedGoogleProof?.role === "SUPER_ADMIN" &&
      !emailsMatch(user.email, verifiedGoogleProof.email)
    ) {
      return NextResponse.json(
        { success: false, error: "This Google account is not authorized for the Super Admin portal." },
        { status: 403 }
      );
    }
    if (verifiedOtpProof) {
      const storedMobile = (user.phone || "").replace(/\D/g, "").replace(/^91(?=\d{10}$)/, "");
      const actualRole = (user.role || (user.platformRole === "SUPER_ADMIN" ? "SUPER_ADMIN" : "")).toUpperCase();
      const roleMatches = portalRoleAllows(verifiedOtpProof.role, actualRole);
      if (
        user.id !== verifiedOtpProof.userId ||
        storedMobile !== verifiedOtpProof.mobile ||
        !roleMatches
      ) {
        return NextResponse.json(
          { success: false, error: "OTP verification no longer matches an active account." },
          { status: 401 }
        );
      }
    }
    if (verifiedGoogleProof) {
      const actualRole = (user.role || (user.platformRole === "SUPER_ADMIN" ? "SUPER_ADMIN" : "")).toUpperCase();
      if (!portalRoleAllows(verifiedGoogleProof.role, actualRole)) {
        return NextResponse.json(
          { success: false, error: "This Google account does not belong to the selected portal." },
          { status: 403 }
        );
      }
      if (
        user.institution &&
        (
          user.institution.status === "ARCHIVED" ||
          user.institution.status === "SUSPENDED" ||
          (!user.institution.isActive &&
            user.institution.status !== "ACTIVE" &&
            user.institution.status !== "PENDING")
        )
      ) {
        return NextResponse.json(
          { success: false, error: "This institution is not currently operational." },
          { status: 403 }
        );
      }
    }

    if (user.institutionId) {
      try {
        const archivedKey = user.role === "TEACHER" 
          ? `archived_staff:${user.institutionId}` 
          : (user.role === "PARENT" || user.role === "GUARDIAN")
          ? `archived_guardians:${user.institutionId}` 
          : `archived_students:${user.institutionId}`;
        const archivedSetting = await db.platformSetting.findUnique({ where: { key: archivedKey } }).catch(() => null);
        if (archivedSetting?.value && Array.isArray(archivedSetting.value)) {
          const isArchived = (archivedSetting.value as any[]).some((a: any) => a.id === user.id || a.userId === user.id);
          if (isArchived) {
            return NextResponse.json(
              { success: false, error: "Account has been archived. Access denied." },
              { status: 403 }
            );
          }
        }
      } catch {}
    }

    // Check password if standard login
    if (loginType !== "OTP" && loginType !== "GOOGLE") {
      if (!password) {
        return NextResponse.json(
          { success: false, error: "Password is required." },
          { status: 400 }
        );
      }
      const isPwValid = user.passwordHash ? await bcrypt.compare(password, user.passwordHash) : false;
      if (!isPwValid) {
        await recordFailedLogin({ ip: clientIp, identifier: email });
        await recordSecurityAuthEvent({
          action: "AUTH_LOGIN_FAILED",
          success: false,
          userId: user.id,
          email: user.email,
          role: user.role || user.platformRole || null,
          institutionId: user.institutionId ?? null,
          institutionName: user.institution?.name ?? null,
          ipAddress: clientIp,
          userAgent,
          portal: typeof requestedPortalRole === "string" ? requestedPortalRole : null,
          reason: "INVALID_PASSWORD",
        });
        return NextResponse.json(
          { success: false, error: "Invalid email or password." },
          { status: 401 }
        );
      }
    }

    await recordSuccessfulLogin({ identifier: email });

    // Normalize and verify role from trusted database record
    const requestedRole =
      typeof requestedPortalRole === "string"
        ? requestedPortalRole.trim().toUpperCase()
        : verifiedOtpProof?.role || verifiedGoogleProof?.role;
    const userRole = (
      requestedRole === "SUPER_ADMIN" && user.platformRole === "SUPER_ADMIN"
        ? "SUPER_ADMIN"
        : user.role || (user.platformRole === "SUPER_ADMIN" ? "SUPER_ADMIN" : "")
    ).toUpperCase();
    if (
      requestedPortalRole !== undefined &&
      !isKnownPortalRole(requestedPortalRole)
    ) {
      return NextResponse.json({ success: false, error: "Select a valid portal." }, { status: 400 });
    }
    if (requestedRole && !portalRoleAllows(requestedRole, userRole)) {
      return NextResponse.json(
        { success: false, error: "This account does not have access to the selected portal." },
        { status: 403 }
      );
    }
    let redirectUrl = "";

    const isInstitutionalPortalUser = isAdminPortalRole(userRole) && userRole !== "SUPER_ADMIN";

    if (isInstitutionalPortalUser) {
      const isLegacyInstitution =
        user.institutionId === "inst_apex" ||
        user.institutionId?.startsWith("inst_") ||
        user.id === "user_apex_admin";

      if (!isLegacyInstitution && !trimmedCode && !verifiedGoogleProof) {
        return NextResponse.json(
          { success: false, error: "College Code is required for this institution. Please enter your College Code." },
          { status: 400 }
        );
      }

      if (trimmedCode && institutionId && user.institutionId !== institutionId) {
        return NextResponse.json(
          { success: false, error: "Access denied: Account does not belong to this institution." },
          { status: 403 }
        );
      }

      let currentInst: any = user.institution;
      if (!currentInst && user.institutionId) {
        await syncInstitutionToAppDb(user.institutionId);
        currentInst = await db.institution.findUnique({
          where: { id: user.institutionId },
          select: { id: true, name: true, type: true, slug: true, code: true, status: true, isActive: true },
        });
      }

      if (!user.institutionId || !currentInst) {
        return NextResponse.json({ success: false, error: "Administrator institution association is missing." }, { status: 403 });
      }

      if (!isRoleAllowedForInstitutionType(userRole, currentInst.type)) {
        return NextResponse.json(
          { success: false, error: "Access denied: This role is only available for School / Montessori institutions." },
          { status: 403 }
        );
      }

      if (
        currentInst.status === "ARCHIVED" ||
        currentInst.status === "SUSPENDED" ||
        (!currentInst.isActive && currentInst.status !== "ACTIVE" && currentInst.status !== "PENDING")
      ) {
        return NextResponse.json({ success: false, error: "This institution is not currently operational." }, { status: 403 });
      }
    }

    // Validate active administrator membership for ADMIN / INSTITUTION_ADMIN role
    if ((userRole === "ADMIN" || userRole === "INSTITUTION_ADMIN") && user.institutionId) {
      try {
        await assertInstitutionAdminMembership(
          { email: user.email, userInstitutionId: user.institutionId },
          institutionId || user.institutionId,
        );
      } catch (error) {
        if (error instanceof ForbiddenError) {
          return NextResponse.json({ success: false, error: error.message }, { status: 403 });
        }
        throw error;
      }
    }
    let studentId: string | undefined;
    let guardianId: string | undefined;
    let activeChildId: string | undefined;
    let teacherToken: string | undefined;

    if (userRole === "STUDENT") {
      redirectUrl = "/student/dashboard";
      let studentRecord: any = null;
      try {
        studentRecord = await db.student.findFirst({
          where: {
            userId: user.id,
            ...(user.institutionId ? { institutionId: user.institutionId } : {}),
          },
          select: { id: true, institutionId: true },
        });
      } catch (err) {
        console.warn("Student lookup error:", err);
      }

      if (studentRecord) {
        studentId = studentRecord.id;
        if (!user.institutionId) {
          institutionId = studentRecord.institutionId;
          if (!(await isInstitutionOperational(studentRecord.institutionId))) {
            return NextResponse.json(
              { success: false, error: "This institution is not currently operational." },
              { status: 403 }
            );
          }
        }
      } else {
        return NextResponse.json(
          { success: false, error: "Student account is not linked to an active student profile." },
          { status: 403 }
        );
      }
    } else if (userRole === "PARENT" || userRole === "GUARDIAN") {
      redirectUrl = "/parent/dashboard";
      try {
        const guardians = await db.$queryRaw<any[]>`
          SELECT id FROM guardian_accounts WHERE "userId" = ${user.id} LIMIT 1
        `;
        if (guardians.length > 0) {
          guardianId = guardians[0].id;
          const links = await db.$queryRaw<any[]>`
            SELECT "studentId" FROM guardian_links
            WHERE "guardianAccountId" = ${guardianId} AND "institutionId"::text = ${user.institutionId} AND "isVerified" = true AND "canAccessPortal" = true
            LIMIT 1
          `;
          if (links.length > 0) {
            activeChildId = links[0].studentId;
          }
        }
      } catch (err) {
        console.warn("Raw guardian lookup error:", err);
      }
    } else if (userRole === "TEACHER") {
      let instSlug = (user.institution?.slug || user.institution?.code || "").toLowerCase();
      const resolvedInstId = user.institutionId || user.institution?.id;
      if (!resolvedInstId) {
        return NextResponse.json(
          { success: false, error: "Institution configuration error: User account is not assigned to an institution." },
          { status: 400 }
        );
      }
      if (!instSlug && resolvedInstId) {
        try {
          const insts: any[] = await db.$queryRaw`
            SELECT slug, code FROM institutions WHERE id = ${resolvedInstId} LIMIT 1
          `;
          if (insts.length > 0) {
            instSlug = (insts[0].slug || insts[0].code || "").toLowerCase();
          }
        } catch {}
      }
      if (!instSlug) {
        return NextResponse.json(
          { success: false, error: "Institution configuration error: Missing institution slug or code." },
          { status: 400 }
        );
      }
      redirectUrl = `/campus/${instSlug}/teacher`;

      // Resolve teacher record from DB
      let teacherRecord: any = null;
      try {
        const teachers: any[] = await db.$queryRaw`
          SELECT id, "employeeId", department, designation
          FROM teachers
          WHERE "userId" = ${user.id} AND "institutionId"::text = ${resolvedInstId}
          LIMIT 1
        `;
        teacherRecord = teachers[0] || null;
      } catch (err) {
        console.warn("[Login] Teacher lookup error:", err);
      }

      // Dynamically resolve roles from database assignments and test account config
      const dbAssignments = await resolveTeacherAssignmentsFromDb(
        teacherRecord?.id || user.id,
        user.id,
        resolvedInstId,
        teacherRecord?.department,
        teacherRecord?.designation
      );
      const testAccount = findDeterministicAccount(user.email) || findDeterministicAccount(user.id);
      const availableRoles: TeacherRole[] = testAccount?.roles || dbAssignments.roles;
      const activeRole: TeacherRole = testAccount?.defaultRole || (availableRoles[0] || "teacher");
      const homeroomClass = testAccount?.homeroomClass || dbAssignments.homeroomClass;

      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
      const teacherPayload: TeacherSessionPayload = {
        userId: user.id,
        teacherId: teacherRecord?.id || `teacher_${user.id}`,
        institutionId: resolvedInstId,
        institutionSlug: instSlug,
        email: user.email,
        fullName: user.fullName || "Faculty Member",
        employeeId: teacherRecord?.employeeId || testAccount?.employeeId || "VNPS-TCH-001",
        designation: teacherRecord?.designation || testAccount?.designation || "Faculty",
        department: teacherRecord?.department || testAccount?.department || "Mathematics",
        homeroomClass,
        activeRole,
        availableRoles,
        issuedAt: Date.now(),
        expiresAt: expiresAt.getTime(),
        lastActivity: Date.now(),
      };

      teacherToken = await signTeacherSession(teacherPayload);
      const tokenHash = hashSessionToken(teacherToken);

      // Store in PostgreSQL teacher_portal_sessions table
      try {
        await createDbSessionRecord({
          tokenHash,
          userId: user.id,
          institutionId: resolvedInstId,
          activeRole,
          expiresAt,
        });
      } catch (err) {
        console.error("[Login] Failed to record teacher portal session in DB:", err);
      }
    } else if (isAdminPortalRole(userRole)) {
      const instType =
        user.institution?.type ??
        (user.institutionId ? await getInstitutionTypeById(user.institutionId) : null);
      if (!isRoleAllowedForInstitutionType(userRole, instType)) {
        return NextResponse.json(
          { success: false, error: "Access denied: This role is only available for School / Montessori institutions." },
          { status: 403 }
        );
      }
      redirectUrl = getRoleLandingRoute(userRole, instType);
    } else if (userRole === "SECURITY_GUARD" || userRole === "SECURITY_SUPERVISOR") {
      redirectUrl = "/security/dashboard";
    } else {
      return NextResponse.json(
        { success: false, error: "Access denied: Account role is unrecognized or unsupported." },
        { status: 403 }
      );
    }

    const targetInstId = user.institutionId || institutionId;
    let fullInst: any = user.institution;
    if (!fullInst && targetInstId) {
      fullInst = await db.institution.findUnique({
        where: { id: targetInstId },
        select: {
          id: true,
          name: true,
          type: true,
          slug: true,
          code: true,
          status: true,
          isActive: true,
          address: true,
          phone: true,
          email: true,
          website: true,
          city: true,
          state: true,
          country: true,
        },
      });
      if (!fullInst) {
        try {
          const platInst = await db.platformInstitution.findUnique({
            where: { id: targetInstId },
            select: {
              id: true,
              name: true,
              type: true,
              slug: true,
              code: true,
              status: true,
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
          if (platInst) {
            fullInst = { ...platInst, isActive: platInst.status === "ACTIVE" };
          }
        } catch {}
      }
    }

    let logoUrl: string | null = null;
    const isUuid = (val?: string | null): boolean =>
      Boolean(val && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val));

    if (fullInst?.id && isUuid(fullInst.id)) {
      try {
        const branding = await db.institutionBranding.findUnique({
          where: { institutionId: fullInst.id },
          select: { logoUrl: true },
        });
        if (branding?.logoUrl) logoUrl = branding.logoUrl;
      } catch {}
    }

    const institutionDetails = fullInst ? {
      id: fullInst.id,
      name: fullInst.name,
      type: fullInst.type || null,
      code: fullInst.code || null,
      slug: fullInst.slug || null,
      logo: logoUrl,
      address: fullInst.address || null,
      phone: fullInst.phone || null,
      email: fullInst.email || null,
      website: fullInst.website || null,
      city: fullInst.city || null,
      state: fullInst.state || null,
      country: fullInst.country || null,
      postalCode: fullInst.postalCode || null,
    } : undefined;

    const institutionName = fullInst?.name || resolvedInstitutionName || "";

    let mustChangePassword = await isTemporaryPasswordActive(user.id);
    if (!mustChangePassword && password && isDefaultOrTemporaryPassword(password)) {
      mustChangePassword = true;
    }
    const passwordSig = computePasswordSignature(user.passwordHash || "");

    const rbacResolved = (isAdminPortalRole(userRole) || userRole === "SECURITY_GUARD" || userRole === "SECURITY_SUPERVISOR")
      ? await resolveUserPermissionsFromDb(user.id, user.institutionId, userRole)
      : { assignedRoles: [userRole], permissions: [] as string[] };
    const assignedRoles = rbacResolved.assignedRoles;
    const permissions = isFullAdminRole(userRole)
      ? rbacResolved.permissions
      : filterPermissionsForInstitutionType(rbacResolved.permissions, fullInst?.type);
    if (
      isAdminPortalRole(userRole) &&
      userRole !== "SUPER_ADMIN" &&
      !isSchoolInstitution(fullInst?.type) &&
      redirectUrl === "/admin/library"
    ) {
      redirectUrl = "/admin";
    }

    const sessionId = crypto.randomUUID();
    const sessionUser: SessionUser = {
      userId: user.id,
      email: user.email,
      fullName: user.fullName || "",
      name: user.fullName || "",
      role: (userRole as any) || "STUDENT",
      institutionId: fullInst?.id || user.institutionId || institutionId || "",
      institutionName,
      institutionCode: fullInst?.code || null,
      institutionSlug: fullInst?.slug || null,
      institution: institutionDetails,
      studentId,
      guardianId,
      activeChildId,
      permissions,
      assignedRoles,
      mustChangePassword,
      passwordSig,
      jti: sessionId,
    };

    // For SUPER_ADMIN role: Check if MFA is required
    if (userRole === "SUPER_ADMIN") {
      try {
        const mfaRecord = await getAdminMfaRecord(user.id);
        if (mfaRecord && mfaRecord.isEnrolled) {
          const challengeToken = await signMfaChallengeToken({ userId: user.id, email: user.email });
          const mfaRes = NextResponse.json({
            success: true,
            mfaRequired: true,
            message: "Two-factor authentication code required.",
            redirectTo: "/super-admin/mfa/verify",
          });
          mfaRes.cookies.set({
            name: MFA_CHALLENGE_COOKIE,
            value: challengeToken,
            ...getSecureCookieOptions(req, { maxAge: 300 }),
          });
          return mfaRes;
        }
      } catch (mfaErr) {
        console.error("[Login] Database failure checking Super Admin MFA status (failing closed):", mfaErr);
        return NextResponse.json(
          {
            success: false,
            error: "Authentication service temporarily unavailable. Super Admin security verification could not be completed.",
          },
          { status: 503 }
        );
      }
    }

    const token = await signToken(sessionUser);

    await registerSecuritySession({
      sessionId,
      userId: user.id,
      email: user.email,
      fullName: user.fullName || null,
      role: userRole || "STUDENT",
      institutionId: fullInst?.id || user.institutionId || institutionId || null,
      institutionName: institutionName || null,
      ipAddress: clientIp,
      userAgent,
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    });

    await recordSecurityAuthEvent({
      action: userRole === "SUPER_ADMIN" ? "SUPER_ADMIN_LOGIN" : "AUTH_LOGIN_SUCCESS",
      success: true,
      userId: user.id,
      email: user.email,
      role: userRole || "STUDENT",
      institutionId: fullInst?.id || user.institutionId || institutionId || null,
      institutionName: institutionName || null,
      ipAddress: clientIp,
      userAgent,
      sessionId,
      portal: typeof requestedPortalRole === "string" ? requestedPortalRole : userRole,
    });

    // Update last login timestamp without corrupting audit history
    try {
      await db.$executeRaw`
        UPDATE users SET "lastLoginAt" = NOW() WHERE id = ${user.id}
      `;
    } catch {
      // Non-critical background update
    }

    // Strip internal security signatures from client response
    const safeUser = {
      ...sessionUser,
      name: user.fullName || "",
      fullName: user.fullName || "",
      institution: institutionDetails,
    };
    delete safeUser.passwordSig;
    delete safeUser.jti;
    delete (safeUser as any).passwordSignature;

    const response = NextResponse.json({
      success: true,
      message: "Authentication successful.",
      data: {
        user: safeUser,
        token,
        redirectUrl,
        mustChangePassword,
      },
    });

    const sessionCookieOpts = getSecureCookieOptions(req, { maxAge: 60 * 60 * 24 });

    response.cookies.set({
      name: AUTH_COOKIE_NAME,
      value: token,
      ...sessionCookieOpts,
    });

    response.cookies.set({
      name: "sst_session",
      value: token,
      ...sessionCookieOpts,
    });

    // A normal login must never inherit a Super Admin support context, stale billing session, or division cookie.
    response.cookies.set({
      name: SUPPORT_ACCESS_COOKIE_NAME,
      value: "",
      ...getSecureCookieOptions(req, { expires: new Date(0) }),
    });
    response.cookies.set({
      name: BILLING_SESSION_COOKIE_NAME,
      value: "",
      ...getSecureCookieOptions(req, { expires: new Date(0) }),
    });
    response.cookies.set({ name: "sst_active_division", value: "", path: "/", maxAge: 0 });
    response.cookies.set({ name: "erp_active_division", value: "", path: "/", maxAge: 0 });

    if (teacherToken) {
      response.cookies.set({
        name: TEACHER_AUTH_COOKIE,
        value: teacherToken,
        ...sessionCookieOpts,
      });
    } else {
      response.cookies.set({
        name: TEACHER_AUTH_COOKIE,
        value: "",
        ...getSecureCookieOptions(req, { expires: new Date(0) }),
      });
    }

    return response;
  } catch (error: any) {
    console.error("Login error:", error);
    if (isInternalDatabaseError(error)) {
      return NextResponse.json(
        {
          success: false,
          error: "Authentication service could not connect to the database. Verify your database configuration and try again.",
        },
        { status: 503 }
      );
    }
    return apiErrorResponse(error, "Authentication failed due to an unexpected error.", 500);
  }
}
