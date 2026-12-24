import type { StudentItem, StudentStatus } from "@/types/institution";

export function mapDbStudentToItem(s: any): StudentItem {
  const nameParts = (s.fullName || "").trim().split(" ");
  const firstName = nameParts[0] || "Student";
  const lastName = nameParts.slice(1).join(" ") || "";
  const hasUser = !!s.user;
  const hasPassword = !!s.user?.passwordHash && s.user.passwordHash !== "UNPROVISIONED";
  const isActive = !!s.user?.isActive && s.user?.status === "ACTIVE";
  const portalStatus: "ACTIVE" | "PENDING_SETUP" | "DISABLED" | "NOT_CREATED" = !hasUser
    ? "NOT_CREATED"
    : !hasPassword
    ? "PENDING_SETUP"
    : isActive
    ? "ACTIVE"
    : "DISABLED";

  return {
    id: s.id,
    studentId: s.rollNumber || s.admissionNumber || s.id,
    admissionNumber: s.admissionNumber || s.rollNumber || `ADM-${s.id.slice(0, 8)}`,
    rollNumber: s.rollNumber || `ROLL-${s.id.slice(0, 8)}`,
    firstName,
    lastName,
    fullName: s.fullName || `${firstName} ${lastName}`.trim(),
    dob: s.dateOfBirth ? String(s.dateOfBirth).split("T")[0] : "2006-01-01",
    gender: s.gender === "FEMALE" ? "Female" : s.gender === "OTHER" ? "Other" : "Male",
    bloodGroup: s.bloodGroup || "O+",
    category: s.category || "General",
    email: s.email || s.user?.email || "",
    institutionalEmail: s.email || s.user?.email || "",
    phone: s.phone || "",
    emergencyPhone: s.emergencyPhone || "",
    addressLine: s.addressLine || "",
    city: s.city || "",
    state: s.state || "",
    postalCode: s.postalCode || "",
    academicYearId: s.currentAcademicYearId || s.academicYearId || "",
    academicYearName: s.currentAcademicYear?.name || s.academicYearName || "Current",
    divisionId: s.currentDivisionId || s.divisionId || s.currentCourse?.divisionId || undefined,
    departmentId: s.currentDepartmentId || s.departmentId || s.currentCourse?.departmentId || "",
    departmentName: s.currentDepartment?.name || s.departmentName || s.currentCourse?.department || "General",
    courseId: s.currentCourseId || s.courseId || "",
    courseName: s.currentCourse?.name || s.courseName || "Course",
    classId: s.currentClassId || s.classId || "",
    className: s.currentClass?.name || s.className || "Class",
    sectionId: s.currentSectionId || s.sectionId || "",
    sectionName: s.currentSectionRel?.name || s.currentSection || s.sectionName || "",
    currentSemester: typeof s.currentSemester === "number" ? s.currentSemester : undefined,
    batch: s.batch || "2026-2030",
    admissionDate: s.admissionDate ? String(s.admissionDate).split("T")[0] : (s.createdAt ? String(s.createdAt).split("T")[0] : "2026-01-01"),
    status: (s.isArchived ? "Archived" : s.status === "ACTIVE" ? "Active" : s.status === "INACTIVE" ? "Inactive" : s.status === "SUSPENDED" ? "Suspended" : s.status === "ALUMNI" ? "Alumni" : "Active") as StudentStatus,
    guardianIds: Array.isArray(s.guardianLinks) ? s.guardianLinks.map((g: any) => g.guardianAccountId || g.guardianId) : [],
    enrollmentHistory: [],
    portalUserId: s.user?.id || s.userId,
    portalStatus,
    portalAccess: portalStatus === "ACTIVE",
    portalEmail: s.user?.email || s.email,
  };
}
