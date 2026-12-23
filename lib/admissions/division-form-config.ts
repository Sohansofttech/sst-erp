export type AdmissionDivisionType =
  | "MONTESSORI"
  | "SCHOOL"
  | "HIGHER_SECONDARY"
  | "COLLEGE";

export const DEFAULT_HIGHER_SECONDARY_STREAMS = ["Science", "Commerce", "Arts"] as const;

export const MONTESSORI_AGE_GROUPS = [
  "Toddler Community (1.5 - 3 yrs)",
  "Primary / Casa (3 - 6 yrs)",
  "Pre-Primary Bridging (5 - 6 yrs)",
] as const;

export function resolveAdmissionDivisionType(
  divisionType?: string | null,
  institutionKind?: string | null
): AdmissionDivisionType {
  const normalized = String(divisionType || "").trim().toUpperCase();
  if (
    normalized === "MONTESSORI" ||
    normalized === "SCHOOL" ||
    normalized === "HIGHER_SECONDARY" ||
    normalized === "COLLEGE"
  ) {
    return normalized;
  }
  return String(institutionKind || "").trim().toUpperCase() === "SCHOOL" ? "SCHOOL" : "COLLEGE";
}

export function getDivisionDefaultDocumentNames(
  divisionType: AdmissionDivisionType
): readonly string[] {
  switch (divisionType) {
    case "SCHOOL":
      return [
        "Birth Certificate",
        "Previous School Progress Report",
        "Transfer Certificate (TC)",
        "Aadhaar Card / ID Proof",
      ];
    case "HIGHER_SECONDARY":
      return [
        "10th Grade Marksheet",
        "School Leaving / Transfer Certificate",
        "Character / Conduct Certificate",
        "Aadhaar Card / ID Proof",
      ];
    case "MONTESSORI":
      return [
        "Birth Certificate",
        "Immunization / Health Record",
        "Passport Size Photographs",
        "Parent ID Proof (Aadhaar / PAN)",
      ];
    case "COLLEGE":
    default:
      return [
        "10th Grade Marksheet",
        "12th Grade Marksheet",
        "Transfer Certificate (TC)",
        "Aadhaar Card / ID Proof",
      ];
  }
}

export interface DivisionAdmissionFormLabels {
  modalCreateTitle: string;
  modalEditTitlePrefix: string;
  academicSectionTitle: string;
  priorSectionTitle: string;
  priorSchoolLabel: string;
  priorBoardLabel: string;
  priorScoreLabel: string;
  programColumnHeader: string;
  priorColumnHeader: string;
  showDepartmentField: boolean;
  showDegreeProgramField: boolean;
  showClassAppliedField: boolean;
  showStreamField: boolean;
  showMontessoriFields: boolean;
  showExamScoreFields: boolean;
}

export function getDivisionAdmissionFormLabels(
  divisionType: AdmissionDivisionType
): DivisionAdmissionFormLabels {
  switch (divisionType) {
    case "SCHOOL":
      return {
        modalCreateTitle: "New School Admission Application",
        modalEditTitlePrefix: "Edit School Application",
        academicSectionTitle: "3. Class / Grade & Academic Session",
        priorSectionTitle: "4. Previous School & Academic Details",
        priorSchoolLabel: "Previous School Name",
        priorBoardLabel: "Board / Curriculum",
        priorScoreLabel: "Previous Marks / Grade (%)",
        programColumnHeader: "Class / Grade",
        priorColumnHeader: "Prev. Score",
        showDepartmentField: false,
        showDegreeProgramField: false,
        showClassAppliedField: true,
        showStreamField: false,
        showMontessoriFields: false,
        showExamScoreFields: true,
      };
    case "HIGHER_SECONDARY":
      return {
        modalCreateTitle: "New Higher Secondary Admission Application",
        modalEditTitlePrefix: "Edit Higher Secondary Application",
        academicSectionTitle: "3. Class 11/12 & Academic Stream",
        priorSectionTitle: "4. Class 10 / Previous Academic Details",
        priorSchoolLabel: "Previous High School",
        priorBoardLabel: "Class 10 Board / Exam",
        priorScoreLabel: "Class 10 Percentage / CGPA *",
        programColumnHeader: "Class & Stream",
        priorColumnHeader: "Class 10 Score",
        showDepartmentField: false,
        showDegreeProgramField: false,
        showClassAppliedField: true,
        showStreamField: true,
        showMontessoriFields: false,
        showExamScoreFields: true,
      };
    case "MONTESSORI":
      return {
        modalCreateTitle: "New Montessori Admission Application",
        modalEditTitlePrefix: "Edit Montessori Application",
        academicSectionTitle: "3. Montessori Level / Casa Selection",
        priorSectionTitle: "4. Child Readiness & Care Information",
        priorSchoolLabel: "Previous Playschool / Daycare (if any)",
        priorBoardLabel: "Language Spoken at Home",
        priorScoreLabel: "Readiness Notes",
        programColumnHeader: "Montessori Level",
        priorColumnHeader: "Child Age",
        showDepartmentField: false,
        showDegreeProgramField: false,
        showClassAppliedField: false,
        showStreamField: false,
        showMontessoriFields: true,
        showExamScoreFields: false,
      };
    case "COLLEGE":
    default:
      return {
        modalCreateTitle: "New College Admission Application",
        modalEditTitlePrefix: "Edit College Application",
        academicSectionTitle: "3. Desired Degree Program & Academic Department",
        priorSectionTitle: "4. College Qualifying Academic Details",
        priorSchoolLabel: "Previous School / Junior College",
        priorBoardLabel: "Board / Qualifying Examination",
        priorScoreLabel: "Percentage or CGPA *",
        programColumnHeader: "Degree Program",
        priorColumnHeader: "Prior Score",
        showDepartmentField: true,
        showDegreeProgramField: true,
        showClassAppliedField: false,
        showStreamField: false,
        showMontessoriFields: false,
        showExamScoreFields: true,
      };
  }
}

export function calculateChildAgeLabel(dobStr?: string | null): string {
  if (!dobStr) return "";
  const dob = new Date(dobStr);
  if (Number.isNaN(dob.getTime())) return "";
  const now = new Date();
  let years = now.getFullYear() - dob.getFullYear();
  let months = now.getMonth() - dob.getMonth();
  if (now.getDate() < dob.getDate()) {
    months -= 1;
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }
  if (years < 0) return "";
  return `${years} yr${years === 1 ? "" : "s"} ${months} mo${months === 1 ? "" : "s"}`;
}
