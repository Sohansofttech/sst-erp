export type TeacherDivisionType =
  | "COLLEGE"
  | "SCHOOL"
  | "HIGHER_SECONDARY"
  | "MONTESSORI";

export const DEFAULT_HSEC_TEACHER_STREAMS = ["Science", "Commerce", "Arts"] as const;

export const MONTESSORI_LEVEL_OPTIONS = [
  "Toddler Community",
  "Casa 1 (Primary)",
  "Casa 2 (Intermediate)",
  "Pre-Primary Bridging",
] as const;

export const MONTESSORI_AGE_GROUP_SPECIALIZATIONS = [
  "1.5 - 3 Years (Toddler Community)",
  "3 - 6 Years (Primary / Casa)",
  "5 - 6 Years (Pre-Primary Bridging)",
] as const;

export const DESIGNATION_PRESETS: Record<TeacherDivisionType, readonly string[]> = {
  COLLEGE: [
    "Professor & HOD",
    "Professor",
    "Associate Professor",
    "Assistant Professor",
    "Visiting Faculty",
    "Lab Instructor",
  ],
  SCHOOL: [
    "Primary Teacher (PRT)",
    "Trained Graduate Teacher (TGT)",
    "Assistant Teacher",
    "Subject Coordinator",
    "Sports / Activity Teacher",
  ],
  HIGHER_SECONDARY: [
    "Post Graduate Teacher (PGT)",
    "Senior Lecturer",
    "Junior Lecturer",
    "Stream Coordinator",
    "Practical Lab Faculty",
  ],
  MONTESSORI: [
    "Montessori Directress",
    "Montessori Guide",
    "Casa Lead Facilitator",
    "Early Years Co-Educator",
    "Montessori Coordinator",
  ],
};

export interface DivisionTeacherFormConfig {
  divisionType: TeacherDivisionType;
  badgeLabel: string;
  createModalTitle: string;
  editModalTitle: string;
  idFieldLabel: string;
  idPlaceholder: string;
  defaultDesignation: string;
  academicSectionTitle: string;
  qualificationPlaceholder: string;
  specializationPlaceholder: string;
  showDepartmentField: boolean;
  showSpecializationField: boolean;
  showExperienceField: boolean;
  showCoursesHandledField: boolean;
  showClassesSectionsFields: boolean;
  showSubjectsField: boolean;
  showClassTeacherField: boolean;
  showStreamField: boolean;
  showMontessoriFields: boolean;
}

export function resolveTeacherDivisionType(
  divisionType?: string | null,
  institutionKind?: string | null
): TeacherDivisionType {
  const normalized = String(divisionType || "").trim().toUpperCase();
  if (
    normalized === "COLLEGE" ||
    normalized === "SCHOOL" ||
    normalized === "HIGHER_SECONDARY" ||
    normalized === "MONTESSORI"
  ) {
    return normalized;
  }
  return String(institutionKind || "").trim().toUpperCase() === "SCHOOL" ? "SCHOOL" : "COLLEGE";
}

export function getDivisionTeacherFormConfig(
  divisionType: TeacherDivisionType
): DivisionTeacherFormConfig {
  switch (divisionType) {
    case "SCHOOL":
      return {
        divisionType: "SCHOOL",
        badgeLabel: "School",
        createModalTitle: "Add School Teacher Profile",
        editModalTitle: "Edit School Teacher Profile",
        idFieldLabel: "Teacher ID",
        idPlaceholder: "e.g. TCH-SCH-101",
        defaultDesignation: "Primary Teacher (PRT)",
        academicSectionTitle: "2. School Teaching Assignments & Class Teacher Role",
        qualificationPlaceholder: "e.g. B.Ed., M.A. (English) / D.El.Ed.",
        specializationPlaceholder: "e.g. Primary Literacy & Numeracy",
        showDepartmentField: false,
        showSpecializationField: false,
        showExperienceField: false,
        showCoursesHandledField: false,
        showClassesSectionsFields: true,
        showSubjectsField: true,
        showClassTeacherField: true,
        showStreamField: false,
        showMontessoriFields: false,
      };
    case "HIGHER_SECONDARY":
      return {
        divisionType: "HIGHER_SECONDARY",
        badgeLabel: "Higher Secondary",
        createModalTitle: "Add Higher Secondary Teacher Profile",
        editModalTitle: "Edit Higher Secondary Teacher Profile",
        idFieldLabel: "Teacher ID",
        idPlaceholder: "e.g. TCH-HS-101",
        defaultDesignation: "Senior Lecturer",
        academicSectionTitle: "2. Higher Secondary (+1 / +2) Stream & Subject Allocation",
        qualificationPlaceholder: "e.g. M.Sc. Physics, B.Ed.",
        specializationPlaceholder: "e.g. Mechanics & Electromagnetism (Class 11-12)",
        showDepartmentField: false,
        showSpecializationField: true,
        showExperienceField: false,
        showCoursesHandledField: false,
        showClassesSectionsFields: true,
        showSubjectsField: true,
        showClassTeacherField: false,
        showStreamField: true,
        showMontessoriFields: false,
      };
    case "MONTESSORI":
      return {
        divisionType: "MONTESSORI",
        badgeLabel: "Montessori",
        createModalTitle: "Add Montessori Guide Profile",
        editModalTitle: "Edit Montessori Guide Profile",
        idFieldLabel: "Teacher ID",
        idPlaceholder: "e.g. MON-101",
        defaultDesignation: "Montessori Directress",
        academicSectionTitle: "2. Montessori Certification, Casa & Classroom Assignment",
        qualificationPlaceholder: "e.g. AMI Diploma (3-6), ECCE Certified",
        specializationPlaceholder: "e.g. Sensorial & Practical Life Activities",
        showDepartmentField: false,
        showSpecializationField: false,
        showExperienceField: false,
        showCoursesHandledField: false,
        showClassesSectionsFields: false,
        showSubjectsField: false,
        showClassTeacherField: false,
        showStreamField: false,
        showMontessoriFields: true,
      };
    case "COLLEGE":
    default:
      return {
        divisionType: "COLLEGE",
        badgeLabel: "College",
        createModalTitle: "Add College Faculty Profile",
        editModalTitle: "Edit College Faculty Profile",
        idFieldLabel: "Faculty ID",
        idPlaceholder: "e.g. FAC-CSE-101",
        defaultDesignation: "Assistant Professor",
        academicSectionTitle: "2. Academic Department, Qualification & Courses Handled",
        qualificationPlaceholder: "e.g. Ph.D. in Computer Science, M.Tech",
        specializationPlaceholder: "e.g. Machine Learning & Distributed Systems",
        showDepartmentField: true,
        showSpecializationField: true,
        showExperienceField: true,
        showCoursesHandledField: true,
        showClassesSectionsFields: false,
        showSubjectsField: true,
        showClassTeacherField: false,
        showStreamField: false,
        showMontessoriFields: false,
      };
  }
}

export function isDefaultTeacherDesignation(value: string): boolean {
  const normalized = value.trim().toLowerCase();
  if (!normalized) return true;
  return Object.values(DESIGNATION_PRESETS).some((list) =>
    list.some((item) => item.toLowerCase() === normalized)
  );
}

export function getDivisionDefaultDepartmentLabel(
  divisionType: TeacherDivisionType,
  options?: { stream?: string | null; montessoriLevel?: string | null }
): string {
  switch (divisionType) {
    case "SCHOOL":
      return "School Academics";
    case "HIGHER_SECONDARY":
      return options?.stream?.trim()
        ? `Higher Secondary (${options.stream.trim()})`
        : "Higher Secondary";
    case "MONTESSORI":
      return options?.montessoriLevel?.trim()
        ? `Montessori (${options.montessoriLevel.trim()})`
        : "Montessori Early Years";
    case "COLLEGE":
    default:
      return "General Academics";
  }
}
