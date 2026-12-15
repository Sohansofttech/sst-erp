import type { DayOfWeek } from "@prisma/client";

export interface ClearTimetableDayInput {
  institutionId: string;
  divisionId?: string;
  classId: string;
  sectionId: string;
  dayOfWeek: DayOfWeek;
  academicYearId: string;
  academicTermId: string | null;
}

export interface ClearTimetableDayWhere {
  institutionId: string;
  sectionId: string;
  dayOfWeek: DayOfWeek;
  academicYearId: string;
  academicTermId: string | null;
  sectionRel: {
    is: {
      id: string;
      classId: string;
      institutionId: string;
    };
  };
}

export interface ClearTimetableDayRepository {
  findClass(input: {
    institutionId: string;
    divisionId?: string;
    classId: string;
  }): Promise<{ id: string } | null>;
  findSection(input: {
    institutionId: string;
    classId: string;
    sectionId: string;
  }): Promise<{ id: string } | null>;
  deleteSlots(where: ClearTimetableDayWhere): Promise<{ count: number }>;
}

export async function clearTimetableDay(
  repository: ClearTimetableDayRepository,
  input: ClearTimetableDayInput
): Promise<
  | { success: true; deletedCount: number }
  | { success: false; status: 404; error: string }
> {
  const classRecord = await repository.findClass({
    institutionId: input.institutionId,
    divisionId: input.divisionId,
    classId: input.classId,
  });
  if (!classRecord) {
    return { success: false, status: 404, error: "Class not found in this institution or division." };
  }

  const section = await repository.findSection({
    institutionId: input.institutionId,
    classId: classRecord.id,
    sectionId: input.sectionId,
  });
  if (!section) {
    return { success: false, status: 404, error: "Section not found for this class." };
  }

  const result = await repository.deleteSlots({
    institutionId: input.institutionId,
    sectionId: section.id,
    dayOfWeek: input.dayOfWeek,
    academicYearId: input.academicYearId,
    academicTermId: input.academicTermId,
    sectionRel: {
      is: {
        id: section.id,
        classId: classRecord.id,
        institutionId: input.institutionId,
      },
    },
  });
  return { success: true, deletedCount: result.count };
}
