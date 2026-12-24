"use client";

import { getDivisionTeacherFormConfig } from "@/lib/staff/division-teacher-config";

export type DivisionTeacherProfileFields = {
  qualification?: string;
  specialization?: string;
  experienceYears?: string;
  courseIds?: string;
  classIds?: string;
  sectionIds?: string;
  subjectIds?: string;
  classTeacherSectionId?: string;
  stream?: string;
  montessoriQualification?: string;
  montessoriLevel?: string;
  ageGroupSpecialization?: string;
  classroomSectionId?: string;
};

export function TeacherDivisionProfileFields({
  divisionType,
  value,
  onChange,
}: {
  divisionType: "COLLEGE" | "SCHOOL" | "HIGHER_SECONDARY" | "MONTESSORI";
  value: DivisionTeacherProfileFields;
  onChange: (next: DivisionTeacherProfileFields) => void;
}) {
  const config = getDivisionTeacherFormConfig(divisionType);
  const set = (patch: Partial<DivisionTeacherProfileFields>) => onChange({ ...value, ...patch });

  return (
    <div className="space-y-3">
      {true && (
        <input
          className="w-full border rounded px-3 py-2"
          placeholder={config.qualificationPlaceholder}
          value={value.qualification || ""}
          onChange={(e) => set({ qualification: e.target.value })}
        />
      )}
      {config.showSpecializationField && (
        <input
          className="w-full border rounded px-3 py-2"
          placeholder={config.specializationPlaceholder}
          value={value.specialization || ""}
          onChange={(e) => set({ specialization: e.target.value })}
        />
      )}
      {config.showStreamField && (
        <input
          className="w-full border rounded px-3 py-2"
          placeholder="Stream"
          value={value.stream || ""}
          onChange={(e) => set({ stream: e.target.value })}
        />
      )}
      {config.showMontessoriFields && (
        <>
          <input
            className="w-full border rounded px-3 py-2"
            placeholder="Montessori qualification"
            value={value.montessoriQualification || ""}
            onChange={(e) => set({ montessoriQualification: e.target.value })}
          />
          <input
            className="w-full border rounded px-3 py-2"
            placeholder="Montessori level"
            value={value.montessoriLevel || ""}
            onChange={(e) => set({ montessoriLevel: e.target.value })}
          />
          <input
            className="w-full border rounded px-3 py-2"
            placeholder="Age group specialization"
            value={value.ageGroupSpecialization || ""}
            onChange={(e) => set({ ageGroupSpecialization: e.target.value })}
          />
        </>
      )}
    </div>
  );
}
