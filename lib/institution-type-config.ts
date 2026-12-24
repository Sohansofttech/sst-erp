/**
 * Single source of truth for institution-type behaviour.
 * The type itself is stored on the Institution record (set by Super Admin) and is only ever
 * read from the database on the server; the browser never decides which template applies.
 */
export type InstitutionTypeKey = "COLLEGE" | "SCHOOL" | "ACADEMY";

export const institutionTypeKeys: readonly InstitutionTypeKey[] = ["COLLEGE", "SCHOOL", "ACADEMY"];

export const institutionTypeLabels: Record<InstitutionTypeKey, string> = {
  COLLEGE: "College",
  SCHOOL: "School / Montessori",
  ACADEMY: "Academy",
};

export const schoolCategories = ["School", "Montessori", "School / Montessori"] as const;

/** Maps any stored value (DB enum or legacy profile label) to a supported template. OTHER and legacy college labels use the College template. */
export function normalizeInstitutionType(value?: string | null): InstitutionTypeKey {
  const normalized = (value ?? "").trim().toUpperCase();
  if (
    normalized === "SCHOOL" ||
    normalized === "SCHOOL / MONTESSORI" ||
    normalized === "K-12 SCHOOL" ||
    normalized === "K12" ||
    normalized === "MONTESSORI"
  ) {
    return "SCHOOL";
  }
  if (normalized === "ACADEMY") return "ACADEMY";
  return "COLLEGE";
}

/** Returns true strictly when the resolved/stored institution type is School / Montessori. */
export function isSchoolInstitution(value?: string | InstitutionTypeKey | null): boolean {
  if (value === null || value === undefined) return false;
  return normalizeInstitutionType(value) === "SCHOOL";
}

/** Human label for lists and details; keeps legacy OTHER records visible as such. */
export function describeInstitutionType(value?: string | null): string {
  if ((value ?? "").trim().toUpperCase() === "OTHER") return "Other (College template)";
  return institutionTypeLabels[normalizeInstitutionType(value)];
}

export type PortalFeature =
  | "departments"
  | "internalAssessment"
  | "promotions"
  | "hostel"
  | "library"
  | "inventory"
  | "welfare";

/**
 * Modules gated by institution type.
 * - College keeps legacy college modules and excludes School-only ERP modules.
 * - School enables School ERP modules and excludes college-only departments/IA.
 * - Academy excludes college-only modules, hostel/promotions, and School-only ERP modules.
 * "Programs & Courses" is intentionally kept for every type because Class.courseId is required.
 */
const disabledFeatures: Record<InstitutionTypeKey, readonly PortalFeature[]> = {
  COLLEGE: ["library", "inventory", "welfare"],
  SCHOOL: ["departments", "internalAssessment"],
  ACADEMY: ["departments", "internalAssessment", "promotions", "hostel", "library", "inventory", "welfare"],
};

const featurePaths: Record<PortalFeature, readonly string[]> = {
  departments: ["/admin/academics/departments"],
  internalAssessment: ["/admin/ia"],
  promotions: ["/admin/promotions"],
  hostel: ["/admin/hostel"],
  library: ["/admin/library"],
  inventory: ["/admin/inventory"],
  welfare: ["/admin/welfare"],
};

export const SCHOOL_ONLY_STUDENT_PATHS = [
  "/student/library",
  "/student/certificates",
] as const;

export const SCHOOL_ONLY_PARENT_PATHS = [
  "/parent/homework",
  "/parent/study-materials",
  "/parent/examinations",
  "/parent/notices",
] as const;

export const SCHOOL_ONLY_TEACHER_SUBPATHS = [
  "/library",
  "/welfare",
] as const;

export function isSchoolOnlyPortalPath(pathname: string): boolean {
  const cleanPath = (pathname || "").split("?")[0].split("#")[0];
  if (
    SCHOOL_ONLY_STUDENT_PATHS.some((prefix) => pathMatches(cleanPath, prefix)) ||
    SCHOOL_ONLY_PARENT_PATHS.some((prefix) => pathMatches(cleanPath, prefix))
  ) {
    return true;
  }
  const teacherMatch = cleanPath.match(/^\/campus\/[^/]+\/teacher(\/.*)?$/);
  if (teacherMatch) {
    const sub = teacherMatch[1] || "";
    return SCHOOL_ONLY_TEACHER_SUBPATHS.some((prefix) => pathMatches(sub, prefix));
  }
  return false;
}

export function isPortalPathAllowedForInstitution(
  kind: InstitutionTypeKey | string | null | undefined,
  pathname: string,
): boolean {
  if (!isSchoolOnlyPortalPath(pathname)) return true;
  return isSchoolInstitution(kind);
}

/** An unresolved type (still loading or failed to load) enables none of the gated modules. */
export function isFeatureEnabled(kind: InstitutionTypeKey | null, feature: PortalFeature): boolean {
  return kind !== null && !disabledFeatures[kind].includes(feature);
}

function pathMatches(pathname: string, prefix: string) {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

export function isGatedAdminPath(pathname: string): boolean {
  return Object.values(featurePaths).some((prefixes) => prefixes.some((prefix) => pathMatches(pathname, prefix)));
}

export function isAdminPathAllowed(kind: InstitutionTypeKey | null, pathname: string): boolean {
  return (Object.keys(featurePaths) as PortalFeature[]).every(
    (feature) => !featurePaths[feature].some((prefix) => pathMatches(pathname, prefix)) || isFeatureEnabled(kind, feature),
  );
}

export interface InstitutionTerminology {
  learner: string;
  learners: string;
  staff: string;
  staffNav: string;
  programsNav: string;
  classesNav: string;
  group: string;
  groupPlural: string;
  dashboardTitle: string;
}

const terminology: Record<InstitutionTypeKey, InstitutionTerminology> = {
  COLLEGE: { learner: "Student", learners: "Students", staff: "Faculty", staffNav: "Faculty & Staff", programsNav: "Programs & Courses", classesNav: "Classes & Sections", group: "class", groupPlural: "classes", dashboardTitle: "College Dashboard" },
  SCHOOL: { learner: "Student", learners: "Students", staff: "Teachers", staffNav: "Teachers & Staff", programsNav: "Grades & Programs", classesNav: "Classes & Sections", group: "class", groupPlural: "classes", dashboardTitle: "School / Montessori Dashboard" },
  ACADEMY: { learner: "Learner", learners: "Learners", staff: "Trainers", staffNav: "Trainers & Staff", programsNav: "Courses & Programs", classesNav: "Batches & Sections", group: "batch", groupPlural: "batches", dashboardTitle: "Academy Dashboard" },
};

const neutralTerminology: InstitutionTerminology = {
  learner: "Student", learners: "Students", staff: "Staff", staffNav: "Staff", programsNav: "Programs & Courses", classesNav: "Classes & Sections", group: "class", groupPlural: "classes", dashboardTitle: "Institutional Dashboard",
};

export function getTerminology(kind: InstitutionTypeKey | null): InstitutionTerminology {
  return kind ? terminology[kind] : neutralTerminology;
}

/** A plan with no institution types applies to every type. */
export function isPlanCompatible(planTypes: readonly string[] | null | undefined, institutionType: string | null | undefined): boolean {
  if (!planTypes || planTypes.length === 0) return true;
  return planTypes.includes(normalizeInstitutionType(institutionType));
}

/** Prisma-compatible filter for plans an institution of this type may use. */
export function planCompatibilityWhere(institutionType: string | null | undefined) {
  const kind = normalizeInstitutionType(institutionType);
  return { OR: [{ institutionTypes: { isEmpty: true } }, { institutionTypes: { has: kind } }] };
}

/**
 * Merges a cached/browser-supplied profile over the database profile, then re-applies the
 * database values for the listed keys so a stale cache can never override the stored type.
 */
export function applyDatabaseAuthority<T extends object>(
  databaseProfile: T,
  cached: Partial<T> | undefined,
  authoritativeKeys: ReadonlyArray<keyof T>,
): T {
  const merged: T = { ...databaseProfile, ...(cached ?? {}) };
  for (const key of authoritativeKeys) merged[key] = databaseProfile[key];
  return merged;
}

export type AuthoritativeDivisionType =
  | "MONTESSORI"
  | "SCHOOL"
  | "HIGHER_SECONDARY"
  | "COLLEGE"
  | "ACADEMY";

export const ALLOWED_DIVISION_TYPES_BY_INSTITUTION: Record<
  InstitutionTypeKey,
  readonly AuthoritativeDivisionType[]
> = {
  COLLEGE: ["COLLEGE"],
  SCHOOL: ["SCHOOL", "HIGHER_SECONDARY", "MONTESSORI"],
  ACADEMY: ["ACADEMY"],
};

export const DIVISION_TYPE_LABELS: Record<AuthoritativeDivisionType, string> = {
  MONTESSORI: "Montessori (Early Childhood)",
  SCHOOL: "School (K-10)",
  HIGHER_SECONDARY: "Higher Secondary (+1/+2)",
  COLLEGE: "College (Higher Education)",
  ACADEMY: "Academy (Vocational / Training)",
};

const VALID_DIVISION_TYPES = new Set<string>([
  "MONTESSORI",
  "SCHOOL",
  "HIGHER_SECONDARY",
  "COLLEGE",
  "ACADEMY",
]);

export function normalizeDivisionTypeKey(
  value?: string | null
): AuthoritativeDivisionType | null {
  const normalized = (value ?? "").trim().toUpperCase();
  if (!normalized || !VALID_DIVISION_TYPES.has(normalized)) return null;
  return normalized as AuthoritativeDivisionType;
}

export function getAllowedDivisionTypesForInstitution(
  institutionType?: string | null
): readonly AuthoritativeDivisionType[] {
  const kind = normalizeInstitutionType(institutionType);
  return ALLOWED_DIVISION_TYPES_BY_INSTITUTION[kind];
}

export function getDefaultDivisionTypeForInstitution(
  institutionType?: string | null,
  category?: string | null
): AuthoritativeDivisionType {
  const kind = normalizeInstitutionType(institutionType);
  if (kind === "SCHOOL") {
    const cleanCategory = (category ?? "").trim().toLowerCase();
    if (cleanCategory === "montessori") return "MONTESSORI";
    if (cleanCategory === "higher secondary" || cleanCategory === "puc") return "HIGHER_SECONDARY";
    return "SCHOOL";
  }
  if (kind === "ACADEMY") return "ACADEMY";
  return "COLLEGE";
}

export function isDivisionTypeAllowedForInstitution(
  institutionType?: string | null,
  divisionType?: string | null
): boolean {
  const normalizedDiv = normalizeDivisionTypeKey(divisionType);
  if (!normalizedDiv) return false;
  return getAllowedDivisionTypesForInstitution(institutionType).includes(normalizedDiv);
}

export function validateInstitutionDivisionCombination(
  institutionType?: string | null,
  divisionType?: string | null,
  category?: string | null
): {
  valid: boolean;
  institutionKind: InstitutionTypeKey;
  divisionType: AuthoritativeDivisionType;
  error?: string;
} {
  const institutionKind = normalizeInstitutionType(institutionType);
  const rawProvided = typeof divisionType === "string" ? divisionType.trim() : "";
  const resolvedDivision = rawProvided
    ? normalizeDivisionTypeKey(rawProvided)
    : getDefaultDivisionTypeForInstitution(institutionKind, category);

  if (!resolvedDivision) {
    return {
      valid: false,
      institutionKind,
      divisionType: getDefaultDivisionTypeForInstitution(institutionKind, category),
      error: `Unsupported educational division "${rawProvided}". Allowed values: ${Object.keys(DIVISION_TYPE_LABELS).join(", ")}.`,
    };
  }

  const allowed = ALLOWED_DIVISION_TYPES_BY_INSTITUTION[institutionKind];
  if (!allowed.includes(resolvedDivision)) {
    const allowedText = allowed.map((d) => `${DIVISION_TYPE_LABELS[d]} (${d})`).join(", ");
    return {
      valid: false,
      institutionKind,
      divisionType: resolvedDivision,
      error: `Educational division "${DIVISION_TYPE_LABELS[resolvedDivision]}" is not supported for ${institutionTypeLabels[institutionKind]} institutions. Allowed divisions: ${allowedText}.`,
    };
  }

  return {
    valid: true,
    institutionKind,
    divisionType: resolvedDivision,
  };
}

export function resolvePortalKindFromConfig(
  institutionType?: string | null,
  divisionType?: string | null
): InstitutionTypeKey {
  const normalizedDiv = normalizeDivisionTypeKey(divisionType);
  if (
    normalizedDiv === "SCHOOL" ||
    normalizedDiv === "HIGHER_SECONDARY" ||
    normalizedDiv === "MONTESSORI"
  ) {
    return "SCHOOL";
  }
  if (normalizedDiv === "COLLEGE") return "COLLEGE";
  if (normalizedDiv === "ACADEMY") return "ACADEMY";
  return normalizeInstitutionType(institutionType);
}

export interface AcademicNavItem {
  href: string;
  label: string;
  iconName: "Calendar" | "Building" | "BookOpen" | "Layers" | "BookMarked";
}

export function getVisibleAcademicNavItems(
  divType: string,
  institutionKind?: string | null
): AcademicNavItem[] {
  const effectiveType =
    divType === "ALL" ? (institutionKind || "COLLEGE").toUpperCase() : divType;

  const items: AcademicNavItem[] = [
    { href: "/admin/academics/academic-years", label: "Academic Years", iconName: "Calendar" },
  ];

  if (effectiveType === "COLLEGE" || effectiveType === "ACADEMY") {
    items.push({ href: "/admin/academics/departments", label: "Department & Sections", iconName: "Building" });
  }

  if (effectiveType === "COLLEGE") {
    items.push({ href: "/admin/academics/courses", label: "Programs & Courses", iconName: "BookOpen" });
  }

  items.push({ href: "/admin/academics/classes", label: "Classes & Sections", iconName: "Layers" });

  if (effectiveType !== "MONTESSORI") {
    items.push({ href: "/admin/academics/subjects", label: "Subject Master", iconName: "BookMarked" });
  }

  return items;
}
