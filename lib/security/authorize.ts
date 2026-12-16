import { SessionUser } from "@/types";
import { ForbiddenError } from "../auth/session";
import db from "../db";
import { assertTenant } from "./tenant";
import { requireRead } from "./support-access";

/**
 * Enforce mandatory password change before allowing students to access portal APIs
 * while signed in with an unacknowledged administrator-issued temporary password.
 */
export function assertStudentPasswordChanged(session: SessionUser): void {
  if ((session.role || "").toUpperCase() === "STUDENT" && session.mustChangePassword === true) {
    throw new ForbiddenError(
      "Password change required: Please update your temporary password before accessing the Student Portal."
    );
  }
}

/**
 * Validates whether the authenticated user is authorized to view or mutate a specific student's record.
 * - If STUDENT: targetStudentId MUST match session.studentId and temporary password must be updated
 * - If PARENT: targetStudentId MUST be linked via an active, verified GuardianLink for this parent within the same institution
 * - If ADMIN / TEACHER: Allowed within the same institution
 */
export async function authorizeStudentOrParentAccess(
  session: SessionUser,
  targetStudentId: string
): Promise<{ studentId: string; isParent: boolean }> {
  assertStudentPasswordChanged(session);

  if (!targetStudentId) {
    throw new ForbiddenError("Target student ID is required.");
  }

  // Verify student exists and belongs to the same institution
  const student = await db.student.findUnique({
    where: { id: targetStudentId },
    select: { id: true, institutionId: true },
  });

  if (!student) {
    throw new ForbiddenError("Student record not found or inaccessible.");
  }

  assertTenant(session, student.institutionId);

  // SAF-007: A Super Admin accessing institution-specific student data is performing
  // support troubleshooting and must hold an approved READ_SUPPORT_CONTEXT session
  // for that institution. Normal tenant users are unaffected (handled below).
  if ((session.role || "").toUpperCase() === "SUPER_ADMIN") {
    await requireRead({
      userRole: session.role,
      userId: session.userId,
      institutionId: student.institutionId,
    });
    return { studentId: targetStudentId, isParent: false };
  }

  // Student role check
  if (session.role === "STUDENT") {
    if (session.studentId !== targetStudentId) {
      throw new ForbiddenError("IDOR protection: Students are not permitted to access another student's data.");
    }
    return { studentId: targetStudentId, isParent: false };
  }

  // Parent / Guardian role check
  const roleUpper = (session.role || "").toUpperCase();
  if (roleUpper === "PARENT" || roleUpper === "GUARDIAN") {
    let guardianAccountId = session.guardianId;
    if (!guardianAccountId && session.userId) {
      const gAccount = await db.guardianAccount.findUnique({
        where: { userId: session.userId },
        select: { id: true },
      });
      if (gAccount) {
        guardianAccountId = gAccount.id;
      }
    }

    if (!guardianAccountId) {
      throw new ForbiddenError("Parent session has no associated guardian account.");
    }

    const link = await db.guardianLink.findFirst({
      where: {
        guardianAccountId: guardianAccountId,
        studentId: targetStudentId,
        institutionId: session.institutionId,
        isVerified: true,
        canAccessPortal: true,
      },
    });

    if (!link) {
      throw new ForbiddenError("Security violation: You are not authorized to monitor this student.");
    }

    return { studentId: targetStudentId, isParent: true };
  }

  // Admin / Teacher within same institution
  if (["ADMIN", "SUPER_ADMIN", "TEACHER", "INSTITUTION_ADMIN"].includes((session.role || "").toUpperCase())) {
    return { studentId: targetStudentId, isParent: false };
  }

  throw new ForbiddenError("Unauthorized role for student data access.");
}
